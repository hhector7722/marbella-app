-- Every funding box posts its net OUT. Change affects denominations, not a
-- separate IN (or zero-value OUT) on a box whose contribution it exhausts.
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

        -- Net the change in the same OUT and retain the signed denomination delta.
        IF v_change > 0 AND v_box = p_change_box_id THEN
            IF v_amount <= v_change THEN
                RAISE EXCEPTION 'El cambio debe volver a una caja que haya aportado más que el importe del cambio';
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
            INSERT INTO public.treasury_log
                (box_id, type, amount, breakdown, notes, user_id, created_at)
            VALUES (v_box, 'OUT', v_amount, v_breakdown, v_note, v_user, p_purchase_at);
        END IF;
    END LOOP;

    IF v_change > 0 AND NOT v_change_applied THEN
        RAISE EXCEPTION 'El cambio debe volver a una caja que haya aportado dinero';
    END IF;
END;
$function$;
