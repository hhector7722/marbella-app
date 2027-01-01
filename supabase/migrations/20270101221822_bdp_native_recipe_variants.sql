-- Additive, read-only catalogue of real BDP proportions, separate from legacy
-- PLU-only ordering and stock contracts. Source: TPV1 dbo.Articulos, PLU 21.
create table public.bdp_native_recipe_variants (
  articulo_id integer not null references public.bdp_articulos(id),
  native_proportion smallint not null check (native_proportion between 1 and 9),
  recipe_id uuid not null references public.recipes(id),
  native_label text not null check (length(btrim(native_label)) > 0),
  price_carta numeric(12,2) not null check (price_carta > 0),
  price_pavello numeric(12,2) not null check (price_pavello > 0),
  title_es text not null,
  title_ca text not null,
  title_en text not null,
  legacy_articulo_id integer references public.bdp_articulos(id),
  photo_url text,
  published boolean not null default false,
  verified_at timestamptz not null,
  primary key (articulo_id, native_proportion),
  unique (articulo_id, recipe_id),
  unique (legacy_articulo_id),
  check (legacy_articulo_id is null or legacy_articulo_id <> articulo_id)
);
alter table public.bdp_native_recipe_variants enable row level security;
revoke all on public.bdp_native_recipe_variants from public, anon, authenticated;
grant select (articulo_id,native_proportion,recipe_id,native_label,price_carta,title_es,title_ca,title_en,legacy_articulo_id,photo_url,published) on public.bdp_native_recipe_variants to anon, authenticated;
grant all on public.bdp_native_recipe_variants to service_role;
create policy "Read published native catalogue variants" on public.bdp_native_recipe_variants for select to anon, authenticated using (published);
-- Resolve existing identities by their confirmed names and mappings.
do $$
begin
  if (select count(*) from public.recipes where is_sellable and
      ((name='Tostadas' and sale_price=2.50 and sales_price_pavello=1.60)
       or (name='Tostadas tomate' and sale_price=2.60 and sales_price_pavello=2.00)
       or (name='Tostadas jamón' and sale_price=3.50 and sales_price_pavello=2.60))) <> 3
     or (select count(*) from public.recipes where name in ('Tostadas','Tostadas tomate','Tostadas jamón')) <> 3 then
    raise exception 'Unexpected toast recipe or price';
  end if;
  if not exists (select 1 from public.map_tpv_receta m join public.recipes r on r.id=m.recipe_id where m.articulo_id=21 and r.name='Tostadas' and m.factor_porcion=1)
    or not exists (select 1 from public.map_tpv_receta m join public.recipes r on r.id=m.recipe_id where m.articulo_id=22 and r.name='Tostadas tomate' and m.factor_porcion=1)
    or not exists (select 1 from public.bdp_articulos where id=21 and not archivado_en_bdp)
    then raise exception 'Unexpected native or legacy PLU'; end if;
end $$;
insert into public.bdp_native_recipe_variants
(articulo_id,native_proportion,recipe_id,native_label,price_carta,price_pavello,title_es,title_ca,title_en,legacy_articulo_id,photo_url,published,verified_at)
select 21,x.proportion,r.id,x.native_label,x.carta,x.pavello,x.es,x.ca,x.en,x.legacy,r.photo_url,true,now()
from (values
 (1,'Tostadas','TORRADES OLI',2.50,1.60,'Tostadas con aceite','Torrades amb oli','Toast with olive oil',null::integer),
 (2,'Tostadas tomate','TORRADES TOMÀQ',2.60,2.00,'Tostadas con tomate','Torrades amb tomàquet','Toast with tomato',22),
 (3,'Tostadas jamón','TORRADES PERNIL TOMAQ',3.50,2.60,'Tostadas con jamón y tomate','Torrades amb pernil i tomàquet','Toast with ham and tomato',null::integer)
) x(proportion,recipe_name,native_label,carta,pavello,es,ca,en,legacy)
join public.recipes r on r.name=x.recipe_name;
comment on table public.bdp_native_recipe_variants is 'Real PLU + native proportion identity; verified manual snapshot from TPV1 2027-01-01. Read-only catalogue integration, no legacy ordering/stock remapping. Never use as a fake PLU.';
notify pgrst, 'reload schema';
