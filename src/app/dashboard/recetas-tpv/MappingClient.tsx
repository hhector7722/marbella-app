'use client'

import {useMemo,useState} from 'react'
import {useRouter} from 'next/navigation'
import {toast} from 'sonner'
import {Button} from '@/components/ui/button'
import {Modal} from '@/components/ui/modal'
import {SearchField} from '@/components/ui/SearchField'
import {EmptyState} from '@/components/ui/EmptyState'
import {TABLE_COMPONENT_ID} from '@/lib/design-system'
import {PRODUCT_SYNC_LABELS,PRODUCT_SYNC_SOURCES,productSyncLabel,type ProductChannelData,type ProductSyncRow} from '@/lib/staff/bdp-product-matching'
import {ProductChannels} from './ProductChannels'
import {deleteMapping,upsertMapping} from './actions'

type Source=typeof PRODUCT_SYNC_SOURCES[number]
type Recipes={id:string;name:string}[]
type Editor={key:string;source:'recipe'|'carta'|'command'}
const searchKey=(text:string)=>text.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim()

export default function MappingClient({rows,recipes,channelData,canEdit,unavailable}:{
  rows:ProductSyncRow[];recipes:Recipes;channelData:ProductChannelData;canEdit:boolean;unavailable:Record<Source,boolean>
}){
  const [query,setQuery]=useState('')
  const [coverage,setCoverage]=useState('all')
  const [editor,setEditor]=useState<Editor|null>(null)
  const completeSources=!PRODUCT_SYNC_SOURCES.some(source=>unavailable[source])
  const filter=completeSources?coverage:'all'
  const filtered=useMemo(()=>{
    const q=searchKey(query)
    return rows.filter(row=>{
      const count=PRODUCT_SYNC_SOURCES.filter(source=>!!row[source]).length
      if(filter==='single'&&count!==1||filter==='partial'&&(count<2||count===4)||filter==='full'&&count!==4)return false
      return !q||searchKey([row.plu??'',...PRODUCT_SYNC_SOURCES.flatMap(source=>[row[source]?.label??'',row[source]?.detail??''])].join(' ')).includes(q)
    })
  },[rows,query,filter])
  const selected=editor?rows.find(row=>row.key===editor.key):null
  const editingChannel=editor?.source==='carta'||editor?.source==='command'?editor.source:null
  const selectRow=(row:ProductSyncRow,source:Editor['source'])=>setEditor({key:row.key,source})
  const editable=(row:ProductSyncRow,source:Source)=>{
    if(!canEdit||source==='tpv'||unavailable[source])return false
    if(source==='recipe')return !!row.tpv||(row.plu===null&&!!row.recipe)
    return !!row.tpv&&row.plu!==null
  }
  return <section aria-label="Vínculos de productos" className="space-y-3">
    <div className="flex flex-wrap items-end gap-3">
      <div className="min-w-44 flex-1">
        <SearchField instance="sync-search" placeholder="Buscar por nombre, PLU o sección…" ariaLabel="Buscar productos" value={query} onChange={setQuery}/>
      </div>
      {completeSources&&<label className="flex items-center gap-2 text-sm text-ds-texto">Vínculos
        <select className="min-h-12 rounded-lg border border-zinc-300 bg-white px-2 text-zinc-900" value={coverage} onChange={event=>setCoverage(event.target.value)}>
          <option value="all">Todos</option>
          <option value="single">Sin vínculos</option>
          <option value="partial">Vínculo parcial</option>
          <option value="full">Las cuatro fuentes</option>
        </select>
      </label>}
    </div>
    <div className="overflow-x-auto rounded-lg border border-zinc-200 bg-white text-zinc-900">
      <table className="w-full min-w-[28rem] table-fixed text-left text-sm" data-component={TABLE_COMPONENT_ID} data-instance="product-sync-matrix">
        <thead className="border-b border-zinc-200 bg-zinc-50">
          <tr>{PRODUCT_SYNC_SOURCES.map(source=><th key={source} scope="col" className="w-1/4 p-3 font-semibold">{PRODUCT_SYNC_LABELS[source]}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-zinc-100">
          {filtered.map(row=><tr key={row.key}>
            {PRODUCT_SYNC_SOURCES.map(source=>{
              const entry=row[source]
              const missing=unavailable[source]?'No disponible':'—'
              const content=entry?<><span className="block font-medium [overflow-wrap:anywhere]">{entry.label}</span>
                {entry.detail&&<span className="block text-xs text-zinc-600 [overflow-wrap:anywhere]">{entry.detail}</span>}
                {source==='recipe'&&row.tpv&&row.factor!==1&&<span className="block text-xs text-zinc-600">Factor {row.factor.toLocaleString('es-ES')}</span>}
                </>:<span className="text-zinc-600">{missing}</span>
              return <td key={source} className="border-l border-zinc-100 p-2 align-top first:border-l-0">
                {editable(row,source)&&source!=='tpv'?<button type="button" className="block min-h-11 w-full rounded-md p-1 text-left hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-offset-2"
                  aria-label={PRODUCT_SYNC_LABELS[source]+' de '+productSyncLabel(row)+(entry?': '+entry.label:'; sin vínculo')}
                  onClick={()=>selectRow(row,source)}>{content}</button>:<div className="p-1">{content}</div>}
              </td>
            })}
          </tr>)}
        </tbody>
      </table>
      {filtered.length===0&&<div className="p-4"><EmptyState instance="sync-no-results" variant="mismatch" title="No hay productos con ese filtro."/></div>}
    </div>
    {selected&&editor?.source==='recipe'&&<RecipeEditor key={selected.key} row={selected} recipes={recipes} rows={rows} onClose={()=>setEditor(null)}/>}
    {selected&&editingChannel&&selected.plu!==null&&<ProductChannels key={selected.key+editingChannel}
      product={{articulo_id:selected.plu,nombre:productSyncLabel(selected),recipe_id:selected.recipeId,recipe_name:selected.recipe?.label??null}}
      data={channelData} canEdit={canEdit} section={editingChannel} onClose={()=>setEditor(null)}/>}
  </section>
}

function RecipeEditor({row,rows,recipes,onClose}:{row:ProductSyncRow;rows:ProductSyncRow[];recipes:Recipes;onClose:()=>void}){
  const router=useRouter()
  const [choice,setChoice]=useState(row.plu===null?'':row.recipeId??'')
  const [factor,setFactor]=useState(String(row.factor))
  const [search,setSearch]=useState('')
  const [busy,setBusy]=useState(false)
  const orphan=row.plu===null
  const options=orphan?rows.flatMap(r=>r.tpv&&r.plu!==null&&!r.recipeId?[{id:String(r.plu),name:r.plu+' · '+r.tpv.label}]:[]):recipes
  const filtered=options.filter(option=>option.id===choice||searchKey(option.name).includes(searchKey(search)))
  const selectedOffer=options.some(option=>option.id===choice)
  const normalizedFactor=Number(factor.trim().replace(',','.'))
  const save=async(remove=false)=>{
    if(busy)return
    if(remove&&(!row.plu||!row.recipeId||!window.confirm('¿Desvincular la receta? Si el artículo está en la Carta pública, dejará de mostrarse allí. El TPV y el comandero no cambian.')))return
    const plu=orphan?Number(choice):row.plu
    const recipe=remove||orphan?row.recipeId:choice
    if(!plu||!recipe||!remove&&(!selectedOffer||!Number.isFinite(normalizedFactor)||normalizedFactor<=0))return
    setBusy(true)
    try{
      const result=remove?await deleteMapping(plu,recipe):await upsertMapping(plu,recipe,normalizedFactor,orphan?null:row.recipeId)
      if(!result.success)throw Error(result.error)
      toast.success(remove?'Receta desvinculada':'Vínculo guardado')
      router.refresh()
      onClose()
    }catch(err){toast.error(err instanceof Error?err.message:'No se pudo guardar el vínculo')}
    finally{setBusy(false)}
  }
  return <Modal open onClose={()=>{if(!busy)onClose()}} title={productSyncLabel(row)} variant="work" instance="product-sync-recipe">
    <div className="space-y-3 pb-2 text-sm text-ds-texto">
      <SearchField instance="sync-recipe-search" placeholder={orphan?'Buscar artículo o PLU…':'Buscar receta…'} ariaLabel={orphan?'Buscar artículo':'Buscar receta'} value={search} onChange={setSearch}/>
      <label className="grid gap-1">{orphan?'Artículo de TPV sin receta':'Receta vendible'}
        <select className="min-h-12 min-w-0 rounded-lg border border-zinc-300 bg-white px-2 text-zinc-900" value={choice} onChange={e=>setChoice(e.target.value)} disabled={busy}>
          <option value="">Seleccionar…</option>
          {choice&&!selectedOffer&&<option value={choice} disabled>{row.recipe?.label??'Receta existente'}</option>}
          {filtered.map(entry=><option key={entry.id} value={entry.id}>{entry.name}</option>)}
        </select>
      </label>
      <label className="grid gap-1">Factor de porción
        <input className="min-h-12 rounded-lg border border-zinc-300 bg-white px-2 text-zinc-900" inputMode="decimal" value={factor} onChange={e=>setFactor(e.target.value)} disabled={busy}/>
      </label>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="primary" instance="sync-recipe-save" disabled={busy||!selectedOffer||!Number.isFinite(normalizedFactor)||normalizedFactor<=0} onClick={()=>void save()}>Guardar vínculo</Button>
        {!orphan&&row.recipeId&&<Button type="button" variant="destructive" instance="sync-recipe-delete" disabled={busy} onClick={()=>void save(true)}>Desvincular</Button>}
      </div>
    </div>
  </Modal>
}
