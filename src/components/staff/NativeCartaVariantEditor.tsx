'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { updateNativeCartaPresentation } from '@/app/dashboard/carta/actions'
import type { CartaNativeVariant } from '@/lib/carta-native-variants'

function VariantFields({variant,onSaved}:{variant:CartaNativeVariant;onSaved:(variant:CartaNativeVariant)=>void}){
  const [es,setEs]=useState(variant.title_es)
  const [ca,setCa]=useState(variant.title_ca)
  const [en,setEn]=useState(variant.title_en)
  const [photo,setPhoto]=useState(variant.photo_url??'')
  const [visible,setVisible]=useState(variant.visible_on_carta!==false)
  const [busy,setBusy]=useState(false)
  const changed=es!==variant.title_es||ca!==variant.title_ca||en!==variant.title_en||photo!==(variant.photo_url??'')||visible!==(variant.visible_on_carta!==false)
  const input='w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900'
  async function save(){
    setBusy(true)
    try{
      const res=await updateNativeCartaPresentation({articulo_id:variant.articulo_id,native_proportion:variant.native_proportion,title_es:es,title_ca:ca,title_en:en,photo_url:photo.trim()||null,visible_on_carta:visible})
      if(!res.success){toast.error(res.error);return}
      onSaved(res.variant)
      setEs(res.variant.title_es);setCa(res.variant.title_ca);setEn(res.variant.title_en);setPhoto(res.variant.photo_url??'');setVisible(res.variant.visible_on_carta!==false)
      toast.success('Preparación guardada')
    }catch{toast.error('No se pudo guardar la preparación')}
    finally{setBusy(false)}
  }
  return <section className="space-y-3 rounded-xl border border-zinc-200 bg-white p-3">
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0"><p className="font-semibold text-zinc-900">{variant.title_es}</p><p className="text-xs text-zinc-500">BDP {variant.articulo_id} · Variante {variant.native_proportion} · {variant.native_label}</p></div>
      <span className="shrink-0 text-sm font-bold tabular-nums text-zinc-900">{Number(variant.price_carta).toLocaleString('es-ES',{style:'currency',currency:'EUR'})}</span>
    </div>
    <div className="grid gap-2 sm:grid-cols-3">
      <label className="text-xs text-zinc-600">Español<input className={input} value={es} maxLength={120} onChange={e=>setEs(e.target.value)}/></label>
      <label className="text-xs text-zinc-600">Català<input className={input} value={ca} maxLength={120} onChange={e=>setCa(e.target.value)}/></label>
      <label className="text-xs text-zinc-600">English<input className={input} value={en} maxLength={120} onChange={e=>setEn(e.target.value)}/></label>
    </div>
    <label className="block text-xs text-zinc-600">Fotografía (URL HTTPS; vacía para usar la original)<input className={input} type="url" value={photo} maxLength={2048} onChange={e=>setPhoto(e.target.value)}/></label>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <label className="flex items-center gap-2 text-sm font-medium text-zinc-700"><input type="checkbox" checked={visible} onChange={e=>setVisible(e.target.checked)}/> Visible en carta y pedidos de cliente</label>
      <Button type="button" variant="primary" instance={`carta-native-${variant.articulo_id}-${variant.native_proportion}-save`} disabled={busy||!changed||!es.trim()||!ca.trim()||!en.trim()} loading={busy} onClick={()=>void save()}>Guardar</Button>
    </div>
  </section>
}

export function NativeCartaVariantEditor({variants,onSaved}:{variants:CartaNativeVariant[];onSaved:(variant:CartaNativeVariant)=>void}){
  if(!variants.length)return null
  return <details className="mx-3 my-2 shrink-0 rounded-xl border border-zinc-200 bg-zinc-50 text-zinc-900">
    <summary className="cursor-pointer px-3 py-3 text-sm font-bold">Preparaciones BDP ({variants.length})</summary>
    <div className="max-h-[55dvh] space-y-3 overflow-y-auto px-3 pb-3">
      <p className="text-xs text-zinc-600">Edita cada preparación por separado. Los precios se sincronizan desde BDP; la categoría y el orden del grupo se gestionan desde su artículo principal.</p>
      {variants.slice().sort((a,b)=>a.articulo_id-b.articulo_id||a.native_proportion-b.native_proportion).map(v=><VariantFields key={`${v.articulo_id}:${v.native_proportion}`} variant={v} onSaved={onSaved}/>)}
    </div>
  </details>
}
