-- Preserve a recorded physical count when earlier reconciled closing entries are edited.
DO $check$ BEGIN IF pg_get_functiondef('public.fn_sync_box_inventory_v3()'::regprocedure) IS DISTINCT FROM $before$CREATE OR REPLACE FUNCTION public.fn_sync_box_inventory_v3()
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
$function$
$before$ THEN RAISE EXCEPTION 'Existing treasury trigger changed; no migration applied'; END IF; END $check$;
CREATE OR REPLACE FUNCTION public.fn_sync_box_inventory_v3()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
    b_key TEXT;
    b_val INT;
    v_later_arqueo record;
    v_valid_breakdown boolean;
    v_arqueo_sum numeric;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF OLD.type = NEW.type AND OLD.type IN ('CLOSE_ENTRY', 'OUT')
            AND OLD.box_id IS NOT NULL AND NEW.box_id = OLD.box_id AND OLD.id = NEW.id
            AND OLD.created_at IS NOT NULL AND NEW.created_at = OLD.created_at
            AND OLD.closing_id IS NOT NULL AND NEW.closing_id = OLD.closing_id
            AND EXISTS (SELECT 1 FROM public.cash_closings c WHERE c.id = OLD.closing_id AND c.tpv2_settlement_version = 1)
            AND (OLD.type = 'CLOSE_ENTRY' OR EXISTS (
                SELECT 1 FROM public.tpv2_pending_purchases p
                WHERE p.closing_id = OLD.closing_id AND p.treasury_movement_id = OLD.id
            ))
        THEN
            -- A later absolute physical count supersedes changes to the earlier accounting movement.
            FOR v_later_arqueo IN
                SELECT a.amount, a.breakdown FROM public.treasury_log a
                WHERE a.box_id = OLD.box_id AND a.type = 'ADJUSTMENT' AND a.created_at > OLD.created_at
                ORDER BY a.created_at DESC, a.id DESC FOR SHARE
            LOOP
                IF jsonb_typeof(v_later_arqueo.breakdown) = 'object'
                    AND v_later_arqueo.breakdown <> '{}'::jsonb
                THEN
                    SELECT
                        coalesce(bool_and(CASE WHEN d.key ~ '^[0-9]{1,3}([.][0-9]{1,4})?$'
                            AND d.value ~ '^[0-9]{1,8}([.]0{1,4})?$'
                            THEN d.key::numeric IN (0.01,0.02,0.05,0.1,0.2,0.5,1,2,5,10,20,50,100,200,500)
                                AND d.value::numeric = trunc(d.value::numeric)
                            ELSE false END), false),
                        coalesce(sum(CASE WHEN d.key ~ '^[0-9]{1,3}([.][0-9]{1,4})?$'
                            AND d.value ~ '^[0-9]{1,8}([.]0{1,4})?$'
                            THEN d.key::numeric*d.value::numeric ELSE 0 END), 0)
                    INTO v_valid_breakdown, v_arqueo_sum
                    FROM jsonb_each_text(v_later_arqueo.breakdown) d;
                    IF v_valid_breakdown AND v_arqueo_sum = v_later_arqueo.amount THEN
                        RETURN NEW;
                    END IF;
                END IF;
            END LOOP;
        END IF;
    END IF;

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
