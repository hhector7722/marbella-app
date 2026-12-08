-- Publish either the complete set of PDF rows (with courts and categories),
-- or leave the previous version untouched. Only trusted server actions use it.
create function public.replace_pavilion_pdf_occupations(
  p_date date,
  p_rows jsonb,
  p_sheet_id uuid default null,
  p_content_hash text default null,
  p_preserve_existing boolean default false
) returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  item jsonb;
  label text;
  label_key text;
  activity_key uuid;
  occ_key uuid;
  sheet_key uuid;
  current_hash text;
  court_keys uuid[];
  cat_keys uuid[];
  pdf_start time;
  pdf_end time;
  form_start time;
  form_end time;
  headcount integer;
  report public.activity_reports%rowtype;
  imported_activities uuid[] := '{}';
  retained_occurrences uuid[] := '{}';
  created_count integer := 0;
  row_count integer := 0;
  venue_count integer := 0;
  existing_record public.activity_occurrences%rowtype;
begin
  if p_date is null or p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'Fecha u ocupaciones del PDF no válidas';
  end if;
  if jsonb_array_length(p_rows) not between 1 and 120 then
    raise exception 'No hay ocupaciones válidas o el PDF supera las 120 filas';
  end if;

  -- Serialize the short publication step, including shared activity names.
  perform pg_catalog.pg_advisory_xact_lock(647221, 1);
  select s.id, s.content_hash into sheet_key, current_hash
    from public.pavilion_activity_sheets s
    where s.activity_date = p_date
    for update;
  if (p_sheet_id is not null and sheet_key is distinct from p_sheet_id)
      or (p_content_hash is not null and current_hash is distinct from p_content_hash) then
    raise exception 'El original cambió durante la importación';
  end if;
  if p_preserve_existing and exists (
    select 1 from public.activity_occurrences
    where activity_date = p_date and source_type = 'pdf'
  ) then
    raise exception 'Ya existen ocupaciones para el día; requiere revisión';
  end if;

  -- Resolve names in one stable order across concurrent imports. An equivalent
  -- active record wins over an inactive casing variant; prefer a real name
  -- to an alias at equal priority, then prefer an exact casing.
  for item in
    select value from jsonb_array_elements(p_rows)
    order by lower(btrim(value->>'activity')), value->>'start_time', value->>'end_time'
  loop
    label := btrim(item->>'activity');
    label_key := lower(regexp_replace(label, '[[:space:]]+', ' ', 'g'));
    pdf_start := (item->>'start_time')::time;
    pdf_end := (item->>'end_time')::time;
    if label is null or label = '' or length(label) > 250 or
        pdf_start is null or pdf_end is null or pdf_start >= pdf_end then
      raise exception 'Nombre u horario no válido para %', label;
    end if;

    select a.id into activity_key
    from public.activities a
    where lower(regexp_replace(btrim(a.name), '[[:space:]]+', ' ', 'g')) = label_key
       or lower(regexp_replace(btrim(a.external_name), '[[:space:]]+', ' ', 'g')) = label_key
    order by (a.active is true) desc,
             (a.name = label) desc,
             (lower(regexp_replace(btrim(a.name), '[[:space:]]+', ' ', 'g')) = label_key) desc,
             coalesce(a.external_name = label, false) desc,
             a.created_at nulls last, a.id
    limit 1;

    if activity_key is null then
      insert into public.activities (name, external_name, active, color)
      values (label, label, true, nullif(item->>'color', ''))
      on conflict (name) do nothing returning id into activity_key;
      if activity_key is null then
        select id into strict activity_key from public.activities where name = label;
      else
        created_count := created_count + 1;
      end if;
    elsif item ? 'color' then
      update public.activities set color = nullif(item->>'color', '')
      where id = activity_key and color is distinct from nullif(item->>'color', '');
    end if;

    select array_agg(v.id) into court_keys
    from public.venues v
    where v.code in ('P1', 'P2', 'P3', 'P4')
      and v.code in (select jsonb_array_elements_text(item->'venues'));
    if coalesce(cardinality(court_keys), 0) = 0 or
       cardinality(court_keys) <> jsonb_array_length(item->'venues') then
      raise exception 'Pistas desconocidas o duplicadas para %', label;
    end if;

    select r.* into report from public.activity_reports r
    where r.activity_date = p_date and r.activity_id = activity_key;
    -- Keep the ID and any manual annotations for an unchanged reservation.
    select o.* into existing_record from public.activity_occurrences o
    where o.activity_date = p_date and o.source_type = 'pdf'
      and o.activity_id = activity_key and o.start_time = pdf_start and o.end_time = pdf_end
      and not (o.id = any(retained_occurrences))
    order by o.created_at, o.id limit 1;

    form_start := coalesce(report.form_start_time, (item->>'form_start_time')::time, existing_record.form_start_time);
    form_end := coalesce(report.form_end_time, (item->>'form_end_time')::time, existing_record.form_end_time);
    headcount := coalesce(report.total_participants, (item->>'total_participants')::integer, existing_record.total_participants);

    if existing_record.id is null then
      insert into public.activity_occurrences (
        activity_id, activity_date, start_time, end_time, source_type, source_pdf_id,
        form_start_time, form_end_time, preferred_start_time, preferred_end_time, total_participants
      ) values (
        activity_key, p_date, pdf_start, pdf_end, 'pdf', sheet_key, form_start, form_end,
        case when report.form_start_time is not null then 'form' else coalesce(item->>'preferred_start_time', 'pdf') end,
        case when report.form_end_time is not null then 'form' else coalesce(item->>'preferred_end_time', 'pdf') end,
        headcount
      ) returning id into occ_key;
    else
      occ_key := existing_record.id;
      update public.activity_occurrences
      set source_pdf_id = sheet_key, form_start_time = form_start, form_end_time = form_end,
          preferred_start_time = case when report.form_start_time is not null then 'form' else coalesce(item->>'preferred_start_time', existing_record.preferred_start_time, 'pdf') end,
          preferred_end_time = case when report.form_end_time is not null then 'form' else coalesce(item->>'preferred_end_time', existing_record.preferred_end_time, 'pdf') end,
          total_participants = headcount
      where id = occ_key;
      delete from public.occurrence_venues where occurrence_id = occ_key and not (venue_id = any(court_keys));
    end if;

    insert into public.occurrence_venues (occurrence_id, venue_id)
      select occ_key, venue_key from unnest(court_keys) venue_key
      on conflict do nothing;

    cat_keys := report.category_ids;
    if coalesce(cardinality(cat_keys), 0) = 0 and item ? 'occurrence_groups' then
      select array_agg(distinct (g->>'category_id')::uuid) into cat_keys
      from jsonb_array_elements(item->'occurrence_groups') g;
    end if;
    if coalesce(cardinality(cat_keys), 0) > 0 then
      delete from public.occurrence_groups where occurrence_id = occ_key;
      insert into public.occurrence_groups (occurrence_id, category_id, participants)
        select occ_key, cat_key, coalesce(headcount, 0) from unnest(cat_keys) cat_key;
    end if;

    retained_occurrences := array_append(retained_occurrences, occ_key);
    imported_activities := array_append(imported_activities, activity_key);
    row_count := row_count + 1;
    venue_count := venue_count + cardinality(court_keys);
  end loop;

  -- Do not silently drop manual notes if the replacement changes a reservation's identity.
  if exists (
    select 1 from public.activity_occurrences o where o.activity_date = p_date
      and o.source_type = 'pdf' and not (o.id = any(retained_occurrences))
      and nullif(btrim(o.notes), '') is not null
  ) then
    raise exception 'La reimportación descartaría una nota manual; requiere revisión';
  end if;
  delete from public.activity_occurrences
    where activity_date = p_date and source_type = 'pdf' and not (id = any(retained_occurrences));

  -- An unrelated report remains independent. If the matching PDF booking is
  -- present, its durable report data has already been copied above.
  delete from public.activity_occurrences o
    using public.activity_reports r
    where o.activity_date = p_date and o.source_type = 'report'
      and r.activity_date = p_date and r.activity_id = o.activity_id
      and r.activity_id = any(imported_activities) and nullif(btrim(o.notes), '') is null;

  for report in select r.* from public.activity_reports r
    where r.activity_date = p_date and not (r.activity_id = any(imported_activities))
    and not exists (select 1 from public.activity_occurrences o
      where o.activity_date = p_date and o.activity_id = r.activity_id and o.source_type = 'report')
  loop
    insert into public.activity_occurrences (
      activity_id, activity_date, start_time, end_time, source_type, form_start_time,
      form_end_time, preferred_start_time, preferred_end_time, total_participants
    ) values (
      report.activity_id, p_date, coalesce(report.form_start_time, time '00:00'),
      coalesce(report.form_end_time, report.form_start_time, time '00:00'), 'report',
      report.form_start_time, report.form_end_time,
      case when report.form_start_time is not null then 'form' else 'pdf' end,
      case when report.form_end_time is not null then 'form' else 'pdf' end,
      report.total_participants
    ) returning id into occ_key;
    insert into public.occurrence_groups (occurrence_id, category_id, participants)
      select occ_key, cat_key, coalesce(report.total_participants, 0)
      from unnest(report.category_ids) cat_key;
  end loop;

  return jsonb_build_object('date', p_date, 'activitiesCreated', created_count,
    'venuesCreated', 0, 'occurrencesInserted', row_count, 'occurrenceVenuesInserted', venue_count);
end;
$$;

revoke all on function public.replace_pavilion_pdf_occupations(date, jsonb, uuid, text, boolean)
  from public, anon, authenticated;
grant execute on function public.replace_pavilion_pdf_occupations(date, jsonb, uuid, text, boolean)
  to service_role;
