alter table public.bdp_articulos add column if not exists archivado_en_bdp boolean not null default false;
comment on column public.bdp_articulos.archivado_en_bdp is 'El PLU ya no existe en el catálogo vivo de BDP. No se elimina: conserva los enlaces de recetas e históricos.';
