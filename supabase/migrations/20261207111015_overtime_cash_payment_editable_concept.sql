CREATE OR REPLACE FUNCTION public.register_overtime_cash_payment(
    p_movement_id uuid, p_week_start date, p_box_id uuid, p_payments jsonb, p_concept text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    v_actor uuid := auth.uid();
    v_worker uuid;
    v_payment jsonb;
    v_entry record;
    v_worker_name text;
    v_due numeric;
    v_paid numeric;
    v_amount numeric;
    v_total numeric := 0;
    v_stock integer;
    v_breakdown jsonb := '{}'::jsonb;
    v_allocations jsonb := '[]'::jsonb;
    v_existing jsonb;
BEGIN
    IF v_actor IS NULL OR NOT (
        coalesce(public.is_manager_or_admin(), false)
        OR coalesce(lower(auth.jwt()->>'email') = 'hhector7722@gmail.com', false)
    ) THEN
        RAISE EXCEPTION 'Sin permiso para registrar pagos de horas extra.';
    END IF;

    IF p_movement_id IS NULL OR p_week_start IS NULL
        OR extract(isodow FROM p_week_start) <> 1
        OR p_week_start + 6 >= (now() AT TIME ZONE 'Europe/Madrid')::date
        OR jsonb_typeof(p_payments) IS DISTINCT FROM 'object'
        OR p_payments = '{}'::jsonb THEN
        RAISE EXCEPTION 'Selecciona una semana cerrada y al menos un pago.';
    END IF;

    IF p_concept IS NULL OR btrim(p_concept) = '' THEN
        RAISE EXCEPTION 'Introduce un concepto para la salida.';
    END IF;

    -- Serializa confirmaciones de horas extra, incluidos reintentos de la misma salida.
    PERFORM pg_advisory_xact_lock(hashtext('overtime_cash_payment'));
    SELECT jsonb_object_agg(user_id::text, breakdown)
      INTO v_existing FROM public.overtime_cash_payments WHERE movement_id = p_movement_id;
    IF v_existing IS NOT NULL THEN
        IF v_existing = p_payments AND EXISTS (
            SELECT 1 FROM public.treasury_log t
            JOIN public.overtime_cash_payments a ON a.movement_id = t.id
            WHERE t.id = p_movement_id AND t.user_id = v_actor
              AND t.box_id = p_box_id AND a.week_start = p_week_start
        ) THEN
            RETURN p_movement_id;
        END IF;
        RAISE EXCEPTION 'Esta confirmación ya se registró. Vuelve a abrir la semana.';
    END IF;

    IF p_box_id IS NULL OR p_box_id IS DISTINCT FROM
        (SELECT box_id FROM public.get_operational_box_status()) THEN
        RAISE EXCEPTION 'La caja operativa ha cambiado. Vuelve a abrir el pago.';
    END IF;

    FOR v_worker, v_payment IN SELECT key::uuid, value FROM jsonb_each(p_payments) ORDER BY key
    LOOP
        SELECT round(w.total_cost::numeric, 2),
               coalesce(nullif(trim(concat_ws(' ', p.first_name, p.last_name)), ''), '—')
          INTO v_due, v_worker_name
          FROM public.weekly_snapshots w
          JOIN public.profiles p ON p.id = w.user_id
         WHERE w.user_id = v_worker AND w.week_start = p_week_start
           AND p.visible_in_plantilla IS TRUE
           AND w.is_paid IS NOT TRUE AND w.prefer_stock_hours_override IS NOT TRUE
         FOR UPDATE OF w;
        IF NOT FOUND OR coalesce(v_due, 0) <= 0.05 THEN
            RAISE EXCEPTION 'Un trabajador ya no tiene un importe de horas extra pendiente en esta semana.';
        END IF;

        IF jsonb_typeof(v_payment) IS DISTINCT FROM 'object' OR v_payment = '{}'::jsonb THEN
            RAISE EXCEPTION 'Añade el desglose de efectivo de cada pago.';
        END IF;
        v_amount := 0;
        FOR v_entry IN SELECT key, value FROM jsonb_each(v_payment)
        LOOP
            IF v_entry.key NOT IN ('100','50','20','10','5','2','1','0.5','0.2','0.1','0.05','0.02','0.01')
                OR jsonb_typeof(v_entry.value) <> 'number'
                OR v_entry.value::text !~ '^[1-9][0-9]{0,8}$' THEN
                RAISE EXCEPTION 'El desglose contiene una denominación o cantidad no válida.';
            END IF;
            v_amount := v_amount + v_entry.key::numeric * v_entry.value::text::integer;
            v_breakdown := jsonb_set(v_breakdown, ARRAY[v_entry.key],
                to_jsonb(coalesce((v_breakdown->>v_entry.key)::bigint, 0) + v_entry.value::text::integer));
        END LOOP;

        SELECT coalesce(sum(amount), 0) INTO v_paid
          FROM public.overtime_cash_payments WHERE user_id = v_worker AND week_start = p_week_start;
        IF v_amount > v_due - v_paid THEN
            RAISE EXCEPTION 'El pago de % supera su importe pendiente. Revisa la semana.', v_worker_name;
        END IF;

        v_total := v_total + v_amount;
        v_allocations := v_allocations || jsonb_build_array(jsonb_build_object(
            'user_id', v_worker, 'worker_name', v_worker_name, 'amount', v_amount, 'breakdown', v_payment
        ));
    END LOOP;

    FOR v_entry IN SELECT key::numeric AS denomination, value::bigint AS quantity
        FROM jsonb_each_text(v_breakdown) ORDER BY key::numeric
    LOOP
        SELECT quantity INTO v_stock FROM public.cash_box_inventory
         WHERE box_id = p_box_id AND denomination = v_entry.denomination FOR UPDATE;
        IF coalesce(v_stock, 0) < v_entry.quantity THEN
            RAISE EXCEPTION 'No hay suficientes billetes o monedas de % € en la caja.', v_entry.denomination;
        END IF;
    END LOOP;

    INSERT INTO public.treasury_log (id, box_id, type, amount, breakdown, notes, user_id)
    VALUES (p_movement_id, p_box_id, 'OUT', v_total, v_breakdown,
            btrim(p_concept), v_actor);

    INSERT INTO public.overtime_cash_payments (movement_id, user_id, worker_name, week_start, amount, breakdown)
    SELECT p_movement_id, a.user_id, a.worker_name, p_week_start, a.amount, a.breakdown
      FROM jsonb_to_recordset(v_allocations) AS a(user_id uuid, worker_name text, amount numeric, breakdown jsonb);

    RETURN p_movement_id;
END;
$$;

REVOKE ALL ON FUNCTION public.register_overtime_cash_payment(uuid, date, uuid, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_overtime_cash_payment(uuid, date, uuid, jsonb, text) TO authenticated;

-- Conserva compatibilidad con los clientes que aún no envían el concepto.
CREATE OR REPLACE FUNCTION public.register_overtime_cash_payment(
    p_movement_id uuid, p_week_start date, p_box_id uuid, p_payments jsonb
) RETURNS uuid
LANGUAGE sql SECURITY INVOKER SET search_path = ''
AS $$
    SELECT public.register_overtime_cash_payment(
        p_movement_id, p_week_start, p_box_id, p_payments,
        'M Obra - semana ' || extract(week FROM p_week_start)::integer::text
    );
$$;
REVOKE ALL ON FUNCTION public.register_overtime_cash_payment(uuid, date, uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_overtime_cash_payment(uuid, date, uuid, jsonb) TO authenticated;
