CREATE OR REPLACE FUNCTION public.get_overtime_cash_payment_editor(p_movement_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    v_movement public.treasury_log%ROWTYPE;
    v_week date;
    v_payments jsonb;
    v_workers jsonb;
    v_stock jsonb;
BEGIN
    IF auth.uid() IS NULL OR NOT (
        coalesce(public.is_manager_or_admin(), false)
        OR coalesce(lower(auth.jwt()->>'email') = 'hhector7722@gmail.com', false)
    ) THEN RAISE EXCEPTION 'Sin permiso para editar pagos de horas extra.'; END IF;
    SELECT * INTO v_movement FROM public.treasury_log WHERE id = p_movement_id AND type = 'OUT';
    IF NOT FOUND THEN RAISE EXCEPTION 'La salida ya no está disponible.'; END IF;
    SELECT min(week_start), jsonb_object_agg(user_id::text, breakdown)
      INTO v_week, v_payments FROM public.overtime_cash_payments WHERE movement_id = p_movement_id;
    IF v_week IS NULL THEN RAISE EXCEPTION 'La salida no corresponde a horas extra.'; END IF;

    WITH previous AS (
        SELECT user_id, worker_name, amount FROM public.overtime_cash_payments WHERE movement_id = p_movement_id
    ), others AS (
        SELECT user_id, sum(amount) AS paid FROM public.overtime_cash_payments
        WHERE week_start = v_week AND movement_id <> p_movement_id GROUP BY user_id
    ), candidates AS (
        SELECT w.user_id, coalesce(nullif(trim(concat_ws(' ', p.first_name, p.last_name)), ''), '—') AS name,
            greatest(0, round(w.total_cost::numeric, 2) - coalesce(o.paid, 0)) AS available
        FROM public.weekly_snapshots w JOIN public.profiles p ON p.id = w.user_id
        LEFT JOIN others o ON o.user_id = w.user_id
        WHERE w.week_start = v_week AND p.visible_in_plantilla IS TRUE
          AND w.is_paid IS NOT TRUE AND w.prefer_stock_hours_override IS NOT TRUE AND w.total_cost > 0.05
    )
    SELECT coalesce(jsonb_agg(jsonb_build_object('id', coalesce(c.user_id, a.user_id),
      'name', coalesce(c.name, a.worker_name),
      'maxCents', round(greatest(coalesce(c.available, 0), coalesce(a.amount, 0)) * 100)::bigint)
      ORDER BY coalesce(c.name, a.worker_name)), '[]'::jsonb)
      INTO v_workers FROM candidates c FULL JOIN previous a ON a.user_id = c.user_id
      WHERE greatest(coalesce(c.available, 0), coalesce(a.amount, 0)) > 0;

    SELECT jsonb_object_agg(d.denomination::text,
        greatest(0, coalesce(i.quantity,0) + coalesce((v_movement.breakdown->>d.denomination::text)::integer,0)))
      INTO v_stock
      FROM unnest(ARRAY[100,50,20,10,5,2,1,0.5,0.2,0.1,0.05,0.02,0.01]::numeric[]) d(denomination)
      LEFT JOIN public.cash_box_inventory i ON i.box_id = v_movement.box_id AND i.denomination = d.denomination;

    RETURN jsonb_build_object('weekStart', v_week, 'concept', coalesce(v_movement.notes,''),
      'payments', v_payments, 'workers', v_workers, 'stock', v_stock,
      'revision', jsonb_build_object('payments', v_payments, 'concept', coalesce(v_movement.notes,'')));
END;
$$;
REVOKE ALL ON FUNCTION public.get_overtime_cash_payment_editor(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_overtime_cash_payment_editor(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.edit_overtime_cash_payment(
    p_movement_id uuid, p_payments jsonb, p_concept text, p_expected jsonb
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    v_movement public.treasury_log%ROWTYPE;
    v_week date;
    v_existing jsonb;
    v_worker uuid;
    v_payment jsonb;
    v_entry record;
    v_name text;
    v_previous_name text;
    v_previous numeric;
    v_due numeric;
    v_other numeric;
    v_amount numeric;
    v_total numeric := 0;
    v_stock integer;
    v_old_count bigint;
    v_breakdown jsonb := '{}'::jsonb;
    v_allocations jsonb := '[]'::jsonb;
BEGIN
    IF auth.uid() IS NULL OR NOT (
        coalesce(public.is_manager_or_admin(), false)
        OR coalesce(lower(auth.jwt()->>'email') = 'hhector7722@gmail.com', false)
    ) THEN RAISE EXCEPTION 'Sin permiso para editar pagos de horas extra.'; END IF;
    IF p_movement_id IS NULL OR jsonb_typeof(p_payments) IS DISTINCT FROM 'object'
       OR p_concept IS NULL OR btrim(p_concept) = '' OR p_expected IS NULL THEN
        RAISE EXCEPTION 'Revisa el concepto y los pagos.';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtext('overtime_cash_payment'));
    SELECT * INTO v_movement FROM public.treasury_log WHERE id = p_movement_id AND type = 'OUT' FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'La salida ya no está disponible. Actualiza la semana.'; END IF;
    SELECT min(week_start), jsonb_object_agg(user_id::text, breakdown)
      INTO v_week, v_existing FROM public.overtime_cash_payments WHERE movement_id = p_movement_id;
    IF v_week IS NULL THEN RAISE EXCEPTION 'La salida no corresponde a horas extra.'; END IF;
    IF v_existing = p_payments AND coalesce(v_movement.notes,'') = btrim(p_concept) THEN RETURN p_movement_id; END IF;
    IF jsonb_build_object('payments', v_existing, 'concept', coalesce(v_movement.notes,'')) IS DISTINCT FROM p_expected THEN
        RAISE EXCEPTION 'La salida ha cambiado. Vuelve a abrirla antes de editar.';
    END IF;
    IF p_payments = '{}'::jsonb THEN
        DELETE FROM public.treasury_log WHERE id = p_movement_id;
        RETURN p_movement_id;
    END IF;
    FOR v_worker, v_payment IN SELECT key::uuid, value FROM jsonb_each(p_payments) ORDER BY key
    LOOP
        SELECT amount, worker_name INTO v_previous, v_previous_name
          FROM public.overtime_cash_payments WHERE movement_id = p_movement_id AND user_id = v_worker;
        SELECT round(w.total_cost::numeric,2),
            coalesce(nullif(trim(concat_ws(' ', p.first_name, p.last_name)), ''), '—')
          INTO v_due, v_name FROM public.weekly_snapshots w
          JOIN public.profiles p ON p.id = w.user_id
          WHERE w.user_id = v_worker AND w.week_start = v_week AND p.visible_in_plantilla IS TRUE
            AND w.is_paid IS NOT TRUE AND w.prefer_stock_hours_override IS NOT TRUE AND w.total_cost > 0.05
          FOR UPDATE OF w;
        SELECT coalesce(sum(amount),0) INTO v_other FROM public.overtime_cash_payments
          WHERE user_id = v_worker AND week_start = v_week AND movement_id <> p_movement_id;
        IF jsonb_typeof(v_payment) IS DISTINCT FROM 'object' OR v_payment = '{}'::jsonb THEN
            RAISE EXCEPTION 'Añade el desglose de cada pago.';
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
                to_jsonb(coalesce((v_breakdown->>v_entry.key)::bigint,0) + v_entry.value::text::integer));
        END LOOP;
        IF v_amount > greatest(coalesce(v_due,0) - v_other, coalesce(v_previous,0), 0) THEN
            RAISE EXCEPTION 'El pago de % supera su importe disponible.', coalesce(v_name,v_previous_name,'este trabajador');
        END IF;
        v_total := v_total + v_amount;
        v_allocations := v_allocations || jsonb_build_array(jsonb_build_object(
            'user_id', v_worker, 'worker_name', coalesce(v_name,v_previous_name,'—'),
            'amount', v_amount, 'breakdown', v_payment));
    END LOOP;
    FOR v_entry IN SELECT key, value::bigint AS quantity FROM jsonb_each_text(v_breakdown) ORDER BY key::numeric
    LOOP
        SELECT quantity INTO v_stock FROM public.cash_box_inventory
          WHERE box_id = v_movement.box_id AND denomination = v_entry.key::numeric FOR UPDATE;
        v_old_count := coalesce((v_movement.breakdown->>v_entry.key)::bigint,0);
        IF v_entry.quantity > coalesce(v_stock,0) + v_old_count THEN
            RAISE EXCEPTION 'No hay suficientes billetes o monedas de % € en la caja.', v_entry.key;
        END IF;
    END LOOP;
    -- El guard existente sigue protegiendo las ediciones directas. Dentro de esta
    -- transacción sustituimos el reparto y el trigger de Tesorería revierte y aplica el efectivo.
    DELETE FROM public.overtime_cash_payments WHERE movement_id = p_movement_id;
    UPDATE public.treasury_log SET amount = v_total, breakdown = v_breakdown, notes = btrim(p_concept)
      WHERE id = p_movement_id;
    INSERT INTO public.overtime_cash_payments (movement_id,user_id,worker_name,week_start,amount,breakdown)
    SELECT p_movement_id,a.user_id,a.worker_name,v_week,a.amount,a.breakdown
      FROM jsonb_to_recordset(v_allocations) AS a(user_id uuid,worker_name text,amount numeric,breakdown jsonb);
    RETURN p_movement_id;
END;
$$;
REVOKE ALL ON FUNCTION public.edit_overtime_cash_payment(uuid,jsonb,text,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.edit_overtime_cash_payment(uuid,jsonb,text,jsonb) TO authenticated;
