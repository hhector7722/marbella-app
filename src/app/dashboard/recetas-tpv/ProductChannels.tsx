'use client'

import {useState} from 'react'
import {useRouter} from 'next/navigation'
import {toast} from 'sonner'
import {Button} from '@/components/ui/button'
import {Modal} from '@/components/ui/modal'
import {setProductMemberships,visibleProductCategories,type ProductChannelData} from '@/lib/staff/bdp-product-matching'
import {setProductCartaVisible} from './actions'

type Product={articulo_id:number;nombre:string;recipe_name:string|null;recipe_id:string|null}
export function ProductChannels({product,data,canEdit,section,onClose}:{product:Product;data:ProductChannelData;canEdit:boolean;section:'carta'|'command';onClose:()=>void}) {
  const router=useRouter()
  const existing=data.command?.categories.filter(c=>c.products.includes(product.articulo_id)).map(c=>c.id)??[]
  const eligible=new Set(data.command?visibleProductCategories(data.command.categories).map(c=>c.id):[])
  const [selected,setSelected]=useState(existing)
  const [cartaCategory,setCartaCategory]=useState(data.cartaPlacement[product.articulo_id]??'')
  const [busy,setBusy]=useState<'carta'|'command'|null>(null)
  const [error,setError]=useState('')
  const [notice,setNotice]=useState('')
  const declaredHidden=data.cartaHiddenIds?.includes(product.articulo_id)
  const published=data.cartaIds?.includes(product.articulo_id)
  const changed=selected.length!==existing.length||selected.some(id=>!existing.includes(id))
  const saveCarta=async(visible:boolean,changeCategory:boolean)=>{
    if(!canEdit||busy)return
    setBusy('carta');setError('');setNotice('')
    try{
      const result=await setProductCartaVisible(product.articulo_id,visible,changeCategory?(cartaCategory||null):undefined)
      if(!result.success)throw Error(result.error)
      if(result.published===null)setNotice('Cambio guardado. No se pudo comprobar la vista pública.')
      else if(visible&&!result.published)setNotice('El artículo no aparece aún en la Carta pública. Revisa la configuración de su ficha.')
      else toast.success(visible?'Visible en Carta pública':'Oculto en Carta pública')
      router.refresh()
    }catch(e){setError(e instanceof Error?e.message:'No se guardó la Carta')}
    finally{setBusy(null)}
  }
  const saveCommand=async()=>{
    if(!data.command||!changed||busy)return
    setBusy('command');setError('');setNotice('')
    try{
      const categories=setProductMemberships(data.command.categories,product.articulo_id,selected)
      const res=await fetch('/api/staff/bdp/catalog',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision:data.command.revision,categories})})
      const body=await res.json()
      if(!res.ok)throw Error(body.error??'No se guardó el comandero')
      toast.success('Comandero guardado')
      router.refresh()
      onClose()
    }catch(e){setError(e instanceof Error?e.message:'No se guardó el comandero')}
    finally{setBusy(null)}
  }
  return <Modal open onClose={()=>{if(!busy)onClose()}} title={product.nombre} variant="work" instance="product-sync-channels">
    <div className="space-y-4 pb-2 text-sm text-ds-texto">
      <div className="space-y-1">
        <p><strong>BDP:</strong> PLU {product.articulo_id}</p>
        <p><strong>Recetas:</strong> {product.recipe_id?(product.recipe_name??'Receta enlazada'):'Sin receta enlazada'}</p>
      </div>
      {section==='carta'&&<section className="space-y-1">
        <h3 className="font-semibold">Carta pública</h3>
        <p>{published?'Visible':published===undefined?'No se pudo comprobar':declaredHidden?'Oculta':'No publicada'}. No cambia el comandero.</p>
        {canEdit&&product.recipe_id&&published!==undefined&&<>
          {!!data.cartaCategories.length&&<label className="grid gap-1">
            Sección de Carta
            <select className="min-h-12 min-w-0 rounded border border-zinc-300 px-2" value={cartaCategory} onChange={event=>setCartaCategory(event.target.value)} disabled={busy!==null}>
              <option value="">Sin sección elegida</option>
              {data.cartaCategories.map(c=>{
                const parent=data.cartaCategories.find(p=>p.id===c.parent_id)
                return <option key={c.id} value={c.id}>{parent?parent.name+' / ':''}{c.name}</option>
              })}
            </select>
          </label>}
          <div className="flex flex-wrap gap-2">
            {cartaCategory!==(data.cartaPlacement[product.articulo_id]??'')&&<Button variant="secondary" instance="sync-carta-place" disabled={busy!==null} onClick={()=>void saveCarta(published,true)}>Guardar sección</Button>}
            <Button variant="secondary" instance="sync-carta-visibility" disabled={busy!==null} loading={busy==='carta'} onClick={()=>void saveCarta(!published,!published&&cartaCategory!==(data.cartaPlacement[product.articulo_id]??''))}>{published?'Ocultar en Carta':'Mostrar en Carta'}</Button>
          </div>
        </>}
        {!product.recipe_id&&<p>Enlaza una receta vendible para publicarlo si corresponde.</p>}
      </section>}
      {section==='command'&&<section className="space-y-1">
        <h3 className="font-semibold">Comandero BDP en la app</h3>
        {data.command?<>
          <p>Selecciona las secciones donde debe estar disponible. Si no seleccionas ninguna, el artículo no se elimina de BDP.</p>
          <div className="max-h-64 overflow-auto">
            {data.command.categories.map(category=>{
              const parent=data.command?.categories.find(c=>c.id===category.parentId)
              const label=parent?parent.name+' / '+category.name:category.name
              return <label key={category.id} className="flex min-h-12 cursor-pointer items-center gap-2">
                <input type="checkbox" checked={selected.includes(category.id)} disabled={busy!==null}
                  onChange={e=>setSelected(old=>e.target.checked?[...old,category.id]:old.filter(id=>id!==category.id))}/>
                <span>{label}{eligible.has(category.id)?'':' (sección oculta)'}</span>
              </label>
            })}
          </div>
          <Button variant="primary" instance="sync-save-comandero" disabled={!changed||busy!==null} loading={busy==='command'} onClick={()=>void saveCommand()}>Guardar en comandero</Button>
        </>:<p>Configuración no disponible. Solo la cuenta Master edita el comandero.</p>}
      </section>}
      {error&&<p role="alert" className="text-ds-critico">{error}</p>}
      {notice&&<p role="status">{notice}</p>}
    </div>
  </Modal>
}
