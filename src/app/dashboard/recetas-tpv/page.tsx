import { createClient } from '@/utils/supabase/server'
import { createClient as createAdminClient } from '@supabase/supabase-js'
import { isMasterDashboardUser } from '@/lib/master-dashboard'
import { canEditCartaMenu } from '@/lib/carta-permissions'
import { BdpCatalogAdmin } from '@/components/staff/BdpCatalogAdmin'
import Link from 'next/link'
import type { MobileCategory } from '@/lib/staff/bdp-mobile-catalog'
import { DashboardDetailLayout } from '@/components/dashboard/DashboardDetailLayout'
import { Notice } from '@/components/ui/Notice'
import { buildProductSyncRows, visibleProductCategories, type ProductSyncEntry } from '@/lib/staff/bdp-product-matching'
import MappingClient from './MappingClient'

export default async function RecetasTpvPage({ searchParams }: {searchParams: Promise<{view?:string}>}) {
  const supabase = await createClient()
  const [{data:{user}}, params] = await Promise.all([supabase.auth.getUser(),searchParams])
  const master=!!user&&isMasterDashboardUser(user.email)
  if(master&&params.view==='comandero'){
    return <DashboardDetailLayout title="Sincronización de productos" maxWidthClass="max-w-7xl">
      <Link className="inline-flex min-h-12 items-center underline underline-offset-2" href="/dashboard/recetas-tpv">Volver a vínculos</Link>
      <BdpCatalogAdmin embedded/>
    </DashboardDetailLayout>
  }
  const {data:profile}=user?await supabase.from('profiles').select('role').eq('id',user.id).maybeSingle():{data:null}
  const canEdit=canEditCartaMenu(profile?.role)
  const url=process.env.NEXT_PUBLIC_SUPABASE_URL, key=process.env.SUPABASE_SERVICE_ROLE_KEY
  const commandQuery=master&&url&&key
    ?createAdminClient(url,key,{auth:{autoRefreshToken:false,persistSession:false}}).from('bdp_mobile_catalog').select('revision,categories').eq('id','principal').maybeSingle()
    :Promise.resolve({data:null,error:null})
  const [command, publicCarta, cartaOverrides, cartaCategories, mappingsRes, articlesRes, recipesRes, deptRes]=await Promise.all([
    commandQuery,
    supabase.from('v_public_menu_items').select('articulo_id,carta_nombre,carta_nombre_es,category_parent_name,category_child_name').limit(5000),
    canEdit?supabase.from('digital_menu_overrides').select('articulo_id,is_hidden,category_id').limit(5000):Promise.resolve({data:null,error:null}),
    canEdit?supabase.from('categories').select('id,name,parent_id').eq('scope','menu').order('sort_order'):Promise.resolve({data:null,error:null}),
    supabase.from('map_tpv_receta').select('articulo_id,recipe_id,factor_porcion').limit(5000),
    supabase.from('bdp_articulos').select('id,nombre,departamento_id,archivado_en_bdp').gt('id',0).order('nombre').limit(5000),
    supabase.from('recipes').select('id, name').eq('is_sellable', true).order('name').limit(5000),
    supabase.from('bdp_departamentos').select('id,nombre').limit(5000),
  ])

  const recipes=(recipesRes.data??[]).map(r=>({id:String(r.id),name:String(r.name??'Receta sin nombre')}))
  const recipeIds=new Set(recipes.map(r=>r.id))
  const retiredIds=new Set((articlesRes.data??[]).filter(a=>a.archivado_en_bdp).map(a=>Number(a.id)))
  const mappingDbRows=(mappingsRes.data??[]).filter(m=>!retiredIds.has(Number(m.articulo_id)))
  const extraNames=new Map<string,string>()
  const missing=[...new Set(mappingDbRows.map(r=>String(r.recipe_id)).filter(id=>!recipeIds.has(id)))]
  // Existing links can reference older recipes no longer offered for new matches.
  for(let offset=0;offset<missing.length;offset+=120){
    const {data}=await supabase.from('recipes').select('id,name').in('id',missing.slice(offset,offset+120))
    for(const entry of data??[]) if(entry.name)extraNames.set(String(entry.id),entry.name)
  }

  const carta=new Map<number,ProductSyncEntry>()
  for(const entry of publicCarta.data??[]){
    const id=Number(entry.articulo_id)
    if(Number.isSafeInteger(id)&&id>0&&!retiredIds.has(id))carta.set(id,{
      label:entry.carta_nombre_es?.trim()||entry.carta_nombre||'PLU '+id,
      detail:[entry.category_parent_name,entry.category_child_name].filter(Boolean).join(' / '),
    })
  }
  const categories=command.data&&!command.error?command.data.categories as MobileCategory[]:null
  const commandEntries=new Map<number,ProductSyncEntry>()
  const deptNames=new Map((deptRes.data??[]).map(d=>[d.id,d.nombre]))
  const articles=(articlesRes.data??[]).filter(a=>!a.archivado_en_bdp).map(a=>({
    id:Number(a.id),nombre:String(a.nombre),departamento:a.departamento_id==null?null:deptNames.get(a.departamento_id)??null,
  }))
  const articleNames=new Map(articles.map(a=>[a.id,a.nombre]))
  if(categories){
    const names=new Map(categories.map(c=>[c.id,c.name]))
    const paths=new Map<number,Set<string>>()
    for(const category of visibleProductCategories(categories)){
      const path=(category.parentId?((names.get(category.parentId)??'')+' / '):'')+category.name
      for(const id of category.products){
        if(retiredIds.has(id))continue
        const entries=paths.get(id)??new Set<string>()
        entries.add(path); paths.set(id,entries)
      }
    }
    for(const [id,sections] of paths){
      commandEntries.set(id,{label:carta.get(id)?.label??articleNames.get(id)??'PLU '+id,detail:[...sections].join(' · ')})
    }
  }
  const channelData={
    cartaIds:publicCarta.error?null:[...carta.keys()],
    cartaHiddenIds:cartaOverrides.error?null:(cartaOverrides.data??[]).filter(row=>row.is_hidden).map(row=>Number(row.articulo_id)),
    cartaPlacement:Object.fromEntries((cartaOverrides.data??[]).flatMap(row=>row.category_id?[[row.articulo_id,row.category_id]]:[])),
    cartaCategories:cartaCategories.data??[],
    command:categories&&command.data?{revision:Number(command.data.revision),categories}:null,
  }
  const unavailable={
    tpv:!!articlesRes.error,recipe:!!(recipesRes.error||mappingsRes.error),carta:!!publicCarta.error,command:!categories,
  }
  const rows=buildProductSyncRows(articles,recipes,mappingDbRows.map(m=>({
    articulo_id:Number(m.articulo_id),recipe_id:String(m.recipe_id),factor_porcion:m.factor_porcion,
    recipeName:extraNames.get(String(m.recipe_id))??null,
  })),carta,commandEntries)

  return (
    <DashboardDetailLayout title="Sincronización de productos" maxWidthClass="max-w-7xl">
      <div className="space-y-4">
        {(unavailable.tpv||unavailable.recipe||unavailable.carta||(master&&unavailable.command))&&
          <Notice instance="recetas-tpv-catalogo-error" variant="warning" title="Hay fuentes que no se han podido cargar">
            Las celdas no disponibles no se cuentan como productos sin vincular.
          </Notice>}
        <p className="text-sm text-ds-texto">Cada fila reúne los vínculos existentes de un producto. «—» indica que no consta en esa fuente. También aparecen las recetas vendibles sin PLU.</p>
        {master&&<Link className="inline-flex min-h-12 items-center text-sm underline underline-offset-2" href="/dashboard/recetas-tpv?view=comandero">Organizar las categorías del comandero</Link>}
        <MappingClient rows={rows} recipes={recipes} channelData={channelData} canEdit={canEdit&&!unavailable.tpv&&!unavailable.recipe} unavailable={unavailable}/>
      </div>
    </DashboardDetailLayout>
  )
}
