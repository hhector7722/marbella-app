'use server'

import { createClient } from '@/utils/supabase/server'
import { revalidatePath } from 'next/cache'
import { guardTpvMappingWrite } from '@/lib/recipe-tpv-materials'

async function requireManager() {
  const supabase = await createClient()
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser()

  if (authError || !user) return { ok: false as const, supabase, error: 'Unauthorized' as const }

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .maybeSingle()

  if (profileError) return { ok: false as const, supabase, error: profileError.message }

  const role = (profile?.role ?? null) as string | null
  const allowed = role === 'manager' || role === 'admin' || role === 'supervisor'
  if (!allowed) return { ok: false as const, supabase, error: 'Forbidden' as const }

  return { ok: true as const, supabase }
}

export async function upsertMapping(
  articulo_id: number,
  recipe_id: string,
  factor_porcion: number,
  expectedRecipeId: string | null
) {
  const gate = await requireManager()
  if (!gate.ok) return { success: false, error: gate.error }

  const supabase = gate.supabase
  const shape = guardTpvMappingWrite({
    articuloId: articulo_id,
    recipeId: recipe_id,
    factor: factor_porcion,
    recipe: { is_sellable: true },
  })
  if (!shape.ok) return { success: false, error: shape.error }

  const { data: recipe, error: recipeError } = await supabase
    .from('recipes')
    .select('id, is_sellable')
    .eq('id', shape.recipeId)
    .maybeSingle()

  if (recipeError) return { success: false, error: recipeError.message }

  const decision = guardTpvMappingWrite({
    articuloId: shape.articuloId,
    recipeId: shape.recipeId,
    factor: shape.factor,
    recipe: recipe ? { is_sellable: recipe.is_sellable } : null,
  })
  if (!decision.ok) return { success: false, error: decision.error }

  const current=await supabase.from('map_tpv_receta').select('recipe_id').eq('articulo_id',decision.articuloId).maybeSingle()
  if(current.error)return {success:false as const,error:current.error.message}
  if((current.data?.recipe_id??null)!==expectedRecipeId)return {success:false as const,error:'El vínculo ha cambiado. Recarga antes de guardar.'}
  const article=await supabase.from('bdp_articulos').select('id').eq('id',decision.articuloId).eq('archivado_en_bdp',false).maybeSingle()
  if(article.error||!article.data)return {success:false as const,error:'El artículo ya no está disponible en BDP.'}
  if(!current.data){
    // Sin vínculo previo no estaba publicado. Impedir que el nuevo vínculo lo publique por defecto.
    const hidden=await supabase.from('digital_menu_overrides').upsert({articulo_id:decision.articuloId,is_hidden:true},{onConflict:'articulo_id'})
    if(hidden.error)return {success:false as const,error:'No se pudo mantener el artículo oculto en la Carta.'}
  }
  const fields={recipe_id:decision.recipeId,factor_porcion:decision.factor}
  const saved=current.data
    ?await supabase.from('map_tpv_receta').update(fields).eq('articulo_id',decision.articuloId).eq('recipe_id',current.data.recipe_id).select('articulo_id').maybeSingle()
    :await supabase.from('map_tpv_receta').insert({articulo_id:decision.articuloId,...fields}).select('articulo_id').single()
  if(saved.error||!saved.data)return {success:false as const,error:saved.error?.code==='23505'?'Ese PLU ya tiene una receta. Recarga antes de guardar.':(saved.error?.message??'El vínculo ha cambiado.')}

  revalidatePath('/dashboard/recetas-tpv')
  revalidatePath('/staff/carta')
  revalidatePath('/dashboard/carta')
  return { success: true as const }
}

/** Publish independently of the recipe link or comandero membership. */
export async function setProductCartaVisible(articuloId: number, visible: boolean, categoryId?: string | null) {
  const gate=await requireManager()
  if(!gate.ok)return {success:false as const,error:gate.error}
  if(!Number.isSafeInteger(articuloId)||articuloId<1||typeof visible!=='boolean')return {success:false as const,error:'Artículo no válido.'}
  const {supabase}=gate
  const mapping=await supabase.from('map_tpv_receta').select('recipe_id').eq('articulo_id',articuloId).maybeSingle()
  if(mapping.error||!mapping.data)return {success:false as const,error:'Enlaza primero el artículo con su receta.'}
  if(visible){
    const article=await supabase.from('bdp_articulos').select('id').eq('id',articuloId).eq('archivado_en_bdp',false).maybeSingle()
    if(article.error||!article.data)return {success:false as const,error:'El artículo ya no está disponible en BDP.'}
    const recipe=await supabase.from('recipes').select('is_sellable').eq('id',mapping.data.recipe_id).maybeSingle()
    if(recipe.error||recipe.data?.is_sellable!==true)return {success:false as const,error:'La receta enlazada no es vendible.'}
  }
  if(categoryId!==undefined&&categoryId!==null){
    if(typeof categoryId!=='string'||!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(categoryId))return {success:false as const,error:'Categoría no válida.'}
    const category=await supabase.from('categories').select('id').eq('scope','menu').eq('id',categoryId).maybeSingle()
    if(category.error||!category.data)return {success:false as const,error:'Categoría de Carta no encontrada.'}
  }
  const saved=await supabase.from('digital_menu_overrides').upsert({
    articulo_id:articuloId,is_hidden:!visible,...(categoryId!==undefined?{category_id:categoryId}:{}),
  },{onConflict:'articulo_id'})
  if(saved.error)return {success:false as const,error:saved.error.message}
  revalidatePath('/dashboard/recetas-tpv')
  revalidatePath('/dashboard/carta')
  revalidatePath('/staff/carta')
  revalidatePath('/carta')
  const publication=await supabase.from('v_public_menu_items').select('articulo_id').eq('articulo_id',articuloId).limit(1)
  return {success:true as const,published:publication.error?null:!!publication.data?.length}
}

export async function deleteMapping(articulo_id: number, expectedRecipeId: string) {
  const gate = await requireManager()
  if (!gate.ok) return { success: false, error: gate.error }

  const supabase = gate.supabase

  const { data, error } = await supabase
    .from('map_tpv_receta')
    .delete()
    .eq('articulo_id', articulo_id)
    .eq('recipe_id', expectedRecipeId)
    .select('articulo_id')
    .maybeSingle()

  if (error) {
    console.error('deleteMapping error:', error)
    return { success: false, error: error.message }
  }

  if (!data) return { success: false, error: 'El vínculo ha cambiado. Recarga antes de guardar.' }
  revalidatePath('/dashboard/recetas-tpv')
  revalidatePath('/dashboard/carta')
  revalidatePath('/staff/carta')
  revalidatePath('/carta')
  return { success: true as const }
}

export async function deleteSupplierMappingByIdAction(mappingId: string) {
  const gate = await requireManager()
  if (!gate.ok) return { success: false, error: gate.error }

  const id = String(mappingId ?? '').trim()
  if (!id) return { success: false, error: 'Falta el identificador del mapeo.' }

  const { error } = await gate.supabase.from('supplier_item_mappings').delete().eq('id', id)

  if (error) {
    console.error('deleteSupplierMappingByIdAction:', error)
    return { success: false, error: error.message }
  }

  revalidatePath('/dashboard/recetas-tpv')
  revalidatePath('/dashboard/albaranes')
  return { success: true as const }
}

export async function upsertSupplierMappingForIngredientAction(params: {
  supplier_id: number
  supplier_item_name: string
  ingredient_id: string
  conversion_factor?: number
}) {
  const gate = await requireManager()
  if (!gate.ok) return { success: false, error: gate.error }

  const sid = Number(params.supplier_id)
  if (!Number.isFinite(sid) || sid <= 0) return { success: false, error: 'Proveedor inválido.' }

  const nm = String(params.supplier_item_name ?? '').trim()
  if (!nm) return { success: false, error: 'Indica el texto del albarán.' }

  const iid = String(params.ingredient_id ?? '').trim()
  if (!iid) return { success: false, error: 'Ingrediente inválido.' }

  const cf = Number(params.conversion_factor ?? 1)
  if (!Number.isFinite(cf) || cf <= 0) return { success: false, error: 'Factor de conversión inválido.' }

  const { error } = await gate.supabase.from('supplier_item_mappings').upsert(
    {
      supplier_id: sid,
      supplier_item_name: nm,
      ingredient_id: iid,
      conversion_factor: cf,
    },
    { onConflict: 'supplier_id,supplier_item_name', ignoreDuplicates: false }
  )

  if (error) {
    console.error('upsertSupplierMappingForIngredientAction:', error)
    return { success: false, error: error.message }
  }

  revalidatePath('/dashboard/recetas-tpv')
  revalidatePath('/dashboard/albaranes')
  revalidatePath('/recipes')
  return { success: true as const }
}

export async function deleteSupplierMappingCompositeAction(params: {
  supplier_id: number
  supplier_item_name: string
  ingredient_id: string
}) {
  const gate = await requireManager()
  if (!gate.ok) return { success: false, error: gate.error }

  const sid = Number(params.supplier_id)
  if (!Number.isFinite(sid)) return { success: false, error: 'Proveedor inválido.' }

  const nm = String(params.supplier_item_name ?? '').trim()
  const iid = String(params.ingredient_id ?? '').trim()
  if (!nm || !iid) return { success: false, error: 'Datos incompletos.' }

  const { error } = await gate.supabase
    .from('supplier_item_mappings')
    .delete()
    .eq('supplier_id', sid)
    .eq('supplier_item_name', nm)
    .eq('ingredient_id', iid)

  if (error) {
    console.error('deleteSupplierMappingCompositeAction:', error)
    return { success: false, error: error.message }
  }

  revalidatePath('/dashboard/recetas-tpv')
  revalidatePath('/dashboard/albaranes')
  return { success: true as const }
}

