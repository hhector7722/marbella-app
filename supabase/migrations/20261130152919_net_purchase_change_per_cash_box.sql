-- Register purchase and returned change as the same net movement per cash box.
-- Preserve TPV2 closing settlement, idempotency, permissions and existing history.
CREATE OR REPLACE FUNCTION public.register_multi_source_purchase(p_request_id uuid, p_sources jsonb, p_notes text, p_purchase_at timestamp with time zone, p_change_amount numeric DEFAULT 0, p_change_box_id uuid DEFAULT NULL::uuid, p_change_breakdown jsonb DEFAULT '{}'::jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_user uuid := auth.uid();
    v_entry jsonb;
    v_source text;
    v_box uuid;
    v_type text;
    v_name text;
    v_amount numeric(12,2);
    v_breakdown jsonb;
    v_purchase_day date;
    v_change numeric(12,2) := round(coalesce(p_change_amount,0),2);
    v_change_counts jsonb := coalesce(p_change_breakdown,'{}'::jsonb);
    v_change_applied boolean := false;
    v_net_type text;
    v_seen_sources text[] := ARRAY[]::text[];
    v_note text := coalesce(nullif(btrim(p_notes), ''), 'Compra');
BEGIN
    IF v_user IS NULL THEN
        RAISE EXCEPTION 'Sesión caducada. Vuelve a iniciar sesión.';
    END IF;
    IF p_request_id IS NULL OR p_purchase_at IS NULL OR jsonb_typeof(p_sources) IS DISTINCT FROM 'array' THEN
        RAISE EXCEPTION 'Compra incompleta';
    END IF;

    INSERT INTO public.treasury_purchase_requests (id, created_by)
    VALUES (p_request_id, v_user) ON CONFLICT DO NOTHING;
    IF NOT FOUND THEN
        IF NOT EXISTS (SELECT 1 FROM public.treasury_purchase_requests
                       WHERE id = p_request_id AND created_by = v_user) THEN
            RAISE EXCEPTION 'Identificador de compra ya utilizado';
        END IF;
        RETURN;
    END IF;

    v_purchase_day := (p_purchase_at AT TIME ZONE 'Europe/Madrid')::date;
    -- Serialise against finalising a close for this very same business day.
    PERFORM pg_advisory_xact_lock(79225, v_purchase_day - DATE '2000-01-01');

    IF v_change < 0 OR jsonb_typeof(v_change_counts) IS DISTINCT FROM 'object' THEN
        RAISE EXCEPTION 'Cambio inválido';
    END IF;
    IF v_change > 0 THEN
        IF p_change_box_id IS NULL THEN RAISE EXCEPTION 'Falta la caja de destino del cambio'; END IF;
        IF EXISTS (SELECT 1 FROM jsonb_each_text(v_change_counts) WHERE value::numeric < 0 OR value::numeric <> trunc(value::numeric))
           OR round(coalesce((SELECT sum(key::numeric * value::numeric) FROM jsonb_each_text(v_change_counts)),0),2) <> v_change THEN
            RAISE EXCEPTION 'El desglose no coincide con el cambio';
        END IF;
    END IF;

    FOR v_entry IN SELECT value FROM jsonb_array_elements(p_sources)
    LOOP
        v_source := v_entry->>'sourceId';
        v_amount := round((v_entry->>'amount')::numeric, 2);
        IF v_amount IS NULL OR v_amount <= 0 THEN CONTINUE; END IF;
        IF v_source = ANY(v_seen_sources) THEN RAISE EXCEPTION 'Caja duplicada en la compra'; END IF;
        v_seen_sources := array_append(v_seen_sources, v_source);
        v_breakdown := coalesce(v_entry->'breakdown', '{}'::jsonb);
        IF jsonb_typeof(v_breakdown) <> 'object' THEN RAISE EXCEPTION 'Desglose inválido'; END IF;
        v_box := NULL;
        v_type := NULL;
        v_name := NULL;

        IF v_source IN ('tpv1','tpv2') THEN
            v_type := 'tpv';
            v_name := CASE WHEN v_source='tpv2' THEN 'TPV 2' ELSE 'TPV 1' END;
        ELSE
            BEGIN
                v_box := v_source::uuid;
            EXCEPTION WHEN invalid_text_representation THEN
                RAISE EXCEPTION 'Caja no válida';
            END;
            SELECT type, name INTO v_type, v_name FROM public.cash_boxes WHERE id = v_box;
            IF NOT FOUND THEN RAISE EXCEPTION 'Caja no encontrada'; END IF;
        END IF;

        -- The change is part of the same purchase; calculate the signed cash delta
        -- for the contributing box, just as CashDenominationForm does in Movements.
        IF v_change > 0 AND v_box = p_change_box_id THEN
            IF v_type = 'tpv' AND v_name ~* 'TPV[[:space:]]*2' AND v_amount <= v_change THEN
                RAISE EXCEPTION 'El cambio debe ser inferior al importe aportado por TPV2; selecciona otra caja de destino';
            END IF;
            v_amount := v_amount - v_change;
            v_breakdown := public.merge_cash_denominations(v_breakdown, v_change_counts, -1);
            v_change_applied := true;
        END IF;

        IF v_type = 'tpv' AND v_name ~* 'TPV[[:space:]]*2' THEN
            IF EXISTS (SELECT 1 FROM public.cash_closings WHERE closing_date = v_purchase_day) THEN
                RAISE EXCEPTION 'Esta fecha ya tiene un cierre; no se pueden registrar compras TPV2';
            END IF;
            IF abs(coalesce((SELECT sum(key::numeric * value::numeric) FROM jsonb_each_text(v_breakdown)),0) - v_amount) > 0.011 THEN
                RAISE EXCEPTION 'Debes desglosar los billetes y monedas de TPV2 (% euros)', v_amount;
            END IF;
            INSERT INTO public.tpv2_pending_purchases
                (request_id, purchase_date, occurred_at, amount, notes, source_box_id, breakdown, created_by)
            VALUES (p_request_id, v_purchase_day, p_purchase_at, v_amount, v_note, v_box, v_breakdown, v_user);
        ELSIF v_source = 'tpv1' THEN
            -- The old fallback alias has no cash box; retain historical behaviour.
            CONTINUE;
        ELSE
            IF v_amount = 0 AND v_breakdown = '{}'::jsonb THEN CONTINUE; END IF;
            v_net_type := CASE WHEN v_amount < 0 THEN 'IN' ELSE 'OUT' END;
            IF v_amount < 0 THEN
                v_breakdown := public.merge_cash_denominations('{}'::jsonb, v_breakdown, -1);
            END IF;
            INSERT INTO public.treasury_log
                (box_id, type, amount, breakdown, notes, user_id, created_at)
            VALUES (v_box, v_net_type, abs(v_amount), v_breakdown, v_note, v_user, p_purchase_at);
        END IF;
    END LOOP;

    IF v_change > 0 AND NOT v_change_applied THEN
        RAISE EXCEPTION 'El cambio debe volver a una caja que haya aportado dinero';
    END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.fn_sync_box_inventory_v3()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
    b_key TEXT;
    b_val INT;
BEGIN
    IF TG_OP IN ('UPDATE', 'DELETE') THEN
        IF OLD.type IN ('IN', 'OUT', 'CLOSE_ENTRY') THEN
            IF OLD.breakdown IS NOT NULL AND OLD.breakdown != '{}'::jsonb THEN
                FOR b_key, b_val IN SELECT * FROM jsonb_each_text(OLD.breakdown) LOOP
                    IF OLD.type IN ('IN', 'CLOSE_ENTRY') THEN
                        IF b_val < 0 THEN
                            INSERT INTO cash_box_inventory (box_id, denomination, quantity) VALUES (OLD.box_id, b_key::numeric, -b_val)
                            ON CONFLICT (box_id, denomination) DO UPDATE SET quantity = cash_box_inventory.quantity + EXCLUDED.quantity;
                        ELSE
                            UPDATE cash_box_inventory SET quantity = quantity - b_val WHERE box_id = OLD.box_id AND denomination = b_key::numeric;
                        END IF;
                    ELSE
                        IF b_val > 0 THEN
                            INSERT INTO cash_box_inventory (box_id, denomination, quantity) VALUES (OLD.box_id, b_key::numeric, b_val)
                            ON CONFLICT (box_id, denomination) DO UPDATE SET quantity = cash_box_inventory.quantity + EXCLUDED.quantity;
                        ELSE
                            UPDATE cash_box_inventory SET quantity = quantity + b_val WHERE box_id = OLD.box_id AND denomination = b_key::numeric;
                        END IF;
                    END IF;
                END LOOP;
            END IF;
            UPDATE cash_boxes SET current_balance = current_balance + (CASE WHEN OLD.type = 'OUT' THEN OLD.amount ELSE -OLD.amount END) WHERE id = OLD.box_id;
        ELSIF OLD.type = 'SWAP' THEN
            IF OLD.breakdown IS NOT NULL AND OLD.breakdown ? 'out' THEN
                FOR b_key, b_val IN SELECT * FROM jsonb_each_text(OLD.breakdown->'out') LOOP
                    INSERT INTO cash_box_inventory (box_id, denomination, quantity) VALUES (OLD.box_id, b_key::numeric, b_val::int) ON CONFLICT (box_id, denomination) DO UPDATE SET quantity = cash_box_inventory.quantity + b_val::int;
                END LOOP;
            END IF;
            IF OLD.breakdown IS NOT NULL AND OLD.breakdown ? 'in' THEN
                FOR b_key, b_val IN SELECT * FROM jsonb_each_text(OLD.breakdown->'in') LOOP
                    UPDATE cash_box_inventory SET quantity = quantity - b_val::int WHERE box_id = OLD.box_id AND denomination = b_key::numeric;
                END LOOP;
            END IF;
        ELSIF OLD.type = 'EXCHANGE' THEN
            IF OLD.breakdown IS NOT NULL AND OLD.breakdown != '{}'::jsonb AND OLD.to_box_id IS NOT NULL THEN
                FOR b_key, b_val IN SELECT * FROM jsonb_each_text(OLD.breakdown) LOOP
                    UPDATE cash_box_inventory SET quantity = quantity + b_val::int WHERE box_id = OLD.box_id AND denomination = b_key::numeric;
                    UPDATE cash_box_inventory SET quantity = quantity - b_val::int WHERE box_id = OLD.to_box_id AND denomination = b_key::numeric;
                END LOOP;
            END IF;
        END IF;
    END IF;
    IF TG_OP IN ('INSERT', 'UPDATE') THEN
        IF NEW.type IN ('IN', 'OUT', 'CLOSE_ENTRY') THEN
            IF NEW.breakdown IS NOT NULL AND NEW.breakdown != '{}'::jsonb THEN
                FOR b_key, b_val IN SELECT * FROM jsonb_each_text(NEW.breakdown) LOOP
                    IF NEW.type IN ('IN', 'CLOSE_ENTRY') THEN
                        INSERT INTO cash_box_inventory (box_id, denomination, quantity) VALUES (NEW.box_id, b_key::numeric, b_val) ON CONFLICT (box_id, denomination) DO UPDATE SET quantity = cash_box_inventory.quantity + EXCLUDED.quantity;
                    ELSIF NEW.type = 'OUT' THEN
                        IF b_val < 0 THEN
                            INSERT INTO cash_box_inventory (box_id, denomination, quantity) VALUES (NEW.box_id, b_key::numeric, -b_val)
                            ON CONFLICT (box_id, denomination) DO UPDATE SET quantity = cash_box_inventory.quantity + EXCLUDED.quantity;
                        ELSE
                            UPDATE cash_box_inventory SET quantity = quantity - b_val WHERE box_id = NEW.box_id AND denomination = b_key::numeric;
                        END IF;
                    END IF;
                END LOOP;
            END IF;
            UPDATE cash_boxes SET current_balance = current_balance + (CASE WHEN NEW.type = 'OUT' THEN -NEW.amount ELSE NEW.amount END) WHERE id = NEW.box_id;
        ELSIF NEW.type = 'SWAP' THEN
            IF NEW.breakdown IS NOT NULL AND NEW.breakdown ? 'out' THEN
                FOR b_key, b_val IN SELECT * FROM jsonb_each_text(NEW.breakdown->'out') LOOP
                    UPDATE cash_box_inventory SET quantity = quantity - b_val::int WHERE box_id = NEW.box_id AND denomination = b_key::numeric;
                END LOOP;
            END IF;
            IF NEW.breakdown IS NOT NULL AND NEW.breakdown ? 'in' THEN
                FOR b_key, b_val IN SELECT * FROM jsonb_each_text(NEW.breakdown->'in') LOOP
                    INSERT INTO cash_box_inventory (box_id, denomination, quantity) VALUES (NEW.box_id, b_key::numeric, b_val::int) ON CONFLICT (box_id, denomination) DO UPDATE SET quantity = cash_box_inventory.quantity + b_val::int;
                END LOOP;
            END IF;
        ELSIF NEW.type = 'EXCHANGE' THEN
            IF NEW.breakdown IS NOT NULL AND NEW.breakdown != '{}'::jsonb AND NEW.to_box_id IS NOT NULL THEN
                FOR b_key, b_val IN SELECT * FROM jsonb_each_text(NEW.breakdown) LOOP
                    UPDATE cash_box_inventory SET quantity = quantity - b_val::int WHERE box_id = NEW.box_id AND denomination = b_key::numeric;
                    INSERT INTO cash_box_inventory (box_id, denomination, quantity) VALUES (NEW.to_box_id, b_key::numeric, b_val::int) ON CONFLICT (box_id, denomination) DO UPDATE SET quantity = cash_box_inventory.quantity + b_val::int;
                END LOOP;
            END IF;
        ELSIF NEW.type = 'ADJUSTMENT' THEN
            IF NEW.breakdown IS NOT NULL AND NEW.breakdown != '{}'::jsonb THEN
                DELETE FROM cash_box_inventory WHERE box_id = NEW.box_id;
                FOR b_key, b_val IN SELECT * FROM jsonb_each_text(NEW.breakdown) LOOP
                    IF b_val::int > 0 THEN
                        INSERT INTO cash_box_inventory (box_id, denomination, quantity) VALUES (NEW.box_id, b_key::numeric, b_val::int);
                    END IF;
                END LOOP;
            END IF;
            UPDATE cash_boxes SET current_balance = NEW.amount WHERE id = NEW.box_id;
        END IF;
    END IF;
    RETURN COALESCE(NEW, OLD);
END;
$function$;

CREATE OR REPLACE FUNCTION public.mutate_settled_tpv2_purchase(p_purchase_id uuid, p_action text, p_notes text DEFAULT NULL::text, p_breakdown jsonb DEFAULT NULL::jsonb, p_occurred_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_actor uuid := auth.uid();
    v_purchase public.tpv2_pending_purchases%ROWTYPE;
    v_closing public.cash_closings%ROWTYPE;
    v_closing_id uuid;
    v_new_amount numeric(12,2);
    v_new_breakdown jsonb := '{}'::jsonb;
    v_new_purchase_total numeric(12,2);
    v_notes text;
    v_date timestamptz;
    v_key text;
    v_qty numeric;
    v_affected int;
BEGIN
    IF v_actor IS NULL OR NOT public.is_manager_or_admin() THEN
        RAISE EXCEPTION 'Solo un responsable puede editar o eliminar compras conciliadas';
    END IF;
    IF p_purchase_id IS NULL OR p_action NOT IN ('update','delete') THEN
        RAISE EXCEPTION 'Operación de compra inválida';
    END IF;

    SELECT closing_id INTO v_closing_id
    FROM public.tpv2_pending_purchases WHERE id=p_purchase_id;
    IF v_closing_id IS NULL THEN RAISE EXCEPTION 'No se encuentra una compra conciliada'; END IF;

    -- Consistent lock order: closing first, linked purchase second.
    SELECT * INTO v_closing FROM public.cash_closings
    WHERE id=v_closing_id FOR UPDATE;
    IF NOT FOUND OR v_closing.tpv2_settlement_version <> 1 THEN
        RAISE EXCEPTION 'El cierre no admite conciliación de compras TPV2';
    END IF;
    SELECT * INTO v_purchase FROM public.tpv2_pending_purchases
    WHERE id=p_purchase_id FOR UPDATE;
    IF NOT FOUND OR v_purchase.closing_id IS DISTINCT FROM v_closing.id OR v_purchase.treasury_movement_id IS NULL THEN
        RAISE EXCEPTION 'La compra ha cambiado; vuelve a abrir el movimiento';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM public.treasury_log
        WHERE id=v_purchase.treasury_movement_id AND closing_id=v_closing.id
        AND type='OUT' AND amount=v_purchase.amount
    ) THEN RAISE EXCEPTION 'La salida asociada al cierre ya no coincide'; END IF;

    IF p_action='update' THEN
        v_notes := btrim(coalesce(p_notes,''));
        IF v_notes = '' THEN RAISE EXCEPTION 'El concepto de compra es obligatorio'; END IF;
        IF jsonb_typeof(p_breakdown) IS DISTINCT FROM 'object' THEN
            RAISE EXCEPTION 'El desglose de billetes y monedas es obligatorio';
        END IF;
        FOR v_key, v_qty IN SELECT key,value::numeric FROM jsonb_each_text(p_breakdown)
        LOOP
            IF v_key::numeric NOT IN (0.01,0.02,0.05,0.1,0.2,0.5,1,2,5,10,20,50,100,200,500)
               OR v_qty = 0 OR v_qty <> trunc(v_qty) OR abs(v_qty) > 10000 THEN
                RAISE EXCEPTION 'Billete, moneda o cantidad inválida';
            END IF;
            v_new_amount := coalesce(v_new_amount,0) + v_key::numeric * v_qty;
            v_new_breakdown := v_new_breakdown || jsonb_build_object(v_key,v_qty);
        END LOOP;
        v_new_amount := round(coalesce(v_new_amount,0),2);
        IF v_new_amount <= 0 THEN RAISE EXCEPTION 'La compra debe tener un importe positivo'; END IF;
        v_date := coalesce(p_occurred_at,v_purchase.occurred_at);
        IF (v_date AT TIME ZONE 'Europe/Madrid')::date <> v_closing.closing_date THEN
            RAISE EXCEPTION 'La compra debe conservar la fecha del cierre';
        END IF;
        UPDATE public.tpv2_pending_purchases
        SET notes=v_notes,amount=v_new_amount,breakdown=v_new_breakdown,occurred_at=v_date
        WHERE id=p_purchase_id;
        UPDATE public.treasury_log SET amount=v_new_amount,notes=v_notes
        WHERE id=v_purchase.treasury_movement_id AND type='OUT' AND closing_id=v_closing.id;
        GET DIAGNOSTICS v_affected=ROW_COUNT;
        IF v_affected <> 1 THEN RAISE EXCEPTION 'No se ha podido actualizar el movimiento'; END IF;
        IF v_purchase.legacy_movement_id IS NOT NULL THEN
            UPDATE public.treasury_log
            SET amount=v_new_amount,breakdown=v_new_breakdown,notes=v_notes,created_at=v_date
            WHERE id=v_purchase.legacy_movement_id AND type='OUT';
            GET DIAGNOSTICS v_affected=ROW_COUNT;
            IF v_affected <> 1 THEN RAISE EXCEPTION 'No se ha podido actualizar el movimiento TPV2 original'; END IF;
        END IF;
    ELSE
        DELETE FROM public.treasury_log
        WHERE id=v_purchase.treasury_movement_id AND type='OUT' AND closing_id=v_closing.id;
        GET DIAGNOSTICS v_affected=ROW_COUNT;
        IF v_affected <> 1 THEN RAISE EXCEPTION 'No se ha podido eliminar la salida de Caja inicial'; END IF;
        IF v_purchase.legacy_movement_id IS NOT NULL THEN
            DELETE FROM public.treasury_log
            WHERE id=v_purchase.legacy_movement_id AND type='OUT';
            GET DIAGNOSTICS v_affected=ROW_COUNT;
            IF v_affected <> 1 THEN RAISE EXCEPTION 'No se ha podido eliminar el movimiento TPV2 original'; END IF;
        END IF;
        DELETE FROM public.tpv2_pending_purchases WHERE id=p_purchase_id;
    END IF;

    SELECT coalesce(sum(amount),0) INTO v_new_purchase_total
    FROM public.tpv2_pending_purchases WHERE closing_id=v_closing.id;

    -- The BEFORE UPDATE trigger merges the linked denomination breakdown with
    -- the original physical breakdown, while AFTER UPDATE updates CLOSE_ENTRY.
    UPDATE public.cash_closings
    SET cash_counted = coalesce(cash_withdrawn,0) + v_new_purchase_total,
        difference = coalesce(cash_withdrawn,0) + v_new_purchase_total - coalesce(cash_expected,0)
    WHERE id=v_closing.id;
    GET DIAGNOSTICS v_affected=ROW_COUNT;
    IF v_affected <> 1 THEN RAISE EXCEPTION 'No se ha podido conciliar el cierre'; END IF;

    INSERT INTO public.tpv2_purchase_change_audit
        (purchase_id,closing_id,action,old_purchase,new_purchase,changed_by)
    VALUES (
        p_purchase_id,v_closing.id,p_action,to_jsonb(v_purchase),
        CASE WHEN p_action='update'
        THEN (SELECT to_jsonb(p) FROM public.tpv2_pending_purchases p WHERE id=p_purchase_id)
        ELSE NULL END,
        v_actor
    );
END;
$function$;

