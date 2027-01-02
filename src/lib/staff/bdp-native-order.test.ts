import {test} from 'node:test'
import assert from 'node:assert/strict'
import {parseNativeDraft,requiresNativeDraft,splitHandyNotes,nativeBasePrice,bdpPortionLabel,BDP_NATIVE_PORTIONS,parsePackChoices,BDP_EXTRA_HALF_PLU,bdpExtraPluForPortion,bdpExtraPluForParent,bdpExtraWholePlu,supportsDirectSupplementDraft,supportsDirectModifierDraft} from './bdp-native-order.ts'
test('native half, notes, extras and general alert retain data',()=>{
 const d=parseNativeDraft([{plu:79,quantity:1,portion:'medio',note:'Sin tomáte',extras:[{plu:122,quantity:1}]}],'Para llevar')
 assert.equal(d.lines[0].portion,'medio')
 assert.deepEqual(d.lines[0].notes,['Sin tomate'])
 assert.deepEqual(d.lines[0].extras,[{plu:122,quantity:1}])
 assert.equal(d.generalNote,'Para llevar')
 assert.equal(requiresNativeDraft(d),true)
 assert.equal(requiresNativeDraft(parseNativeDraft([{plu:25,quantity:1}],'')),false)
 assert.equal(requiresNativeDraft(parseNativeDraft([{plu:79,quantity:1}],'')),true)
})
test('native limits and no silent menu or modifier discard',()=>{
 assert.throws(()=>parseNativeDraft([{plu:136,quantity:1}],null))
 assert.throws(()=>parseNativeDraft([{plu:25,quantity:1,portion:'medio'}],''))
 assert.throws(()=>parseNativeDraft([{plu:79,quantity:2,note:'Sin queso'}],''))
 assert.throws(()=>parseNativeDraft([{plu:79,quantity:1,extras:[{plu:25,quantity:1}]}],''))
 assert.throws(()=>parseNativeDraft([{plu:79,quantity:1}], 'A'.repeat(121)))
 const chunks=splitHandyNotes('Sin queso, sin tomate y sin salsa. Preparar aparte por favor.')
 assert.ok(chunks.every(x=>x.length<=40))
 assert.equal(chunks.join(' '),'Sin queso, sin tomate y sin salsa. Preparar aparte por favor.')
 assert.equal(nativeBasePrice(119,2.5),5)
})

test('all 18 native proportions, toast flavors and duplicate preflight',()=>{
 assert.equal(Object.keys(BDP_NATIVE_PORTIONS).length,18)
 assert.equal(bdpPortionLabel(21,'entero'),'Aceite')
 assert.equal(bdpPortionLabel(21,'medio'),'Tomate')
 assert.equal(BDP_NATIVE_PORTIONS[21].halfPrice,2.6)
 assert.ok(requiresNativeDraft(parseNativeDraft([{plu:21,quantity:1}],'')))
 assert.throws(()=>parseNativeDraft([{plu:79,quantity:1,note:'Sin queso'},{plu:79,quantity:1}],''))
 assert.doesNotThrow(()=>parseNativeDraft([{plu:79,quantity:1,note:'Sin queso',portion:'medio'},{plu:79,quantity:1,portion:'entero'}],''))
})

test('native pack allows precisely the two approved compositions',()=>{
 const first={entrante:[141,142],principal:[],guarnicion:[203]}
 const second={entrante:[142],principal:[145],guarnicion:[197]}
 assert.deepEqual(parsePackChoices(first),[{plu:141,group:1},{plu:142,group:1},{plu:203,group:3}])
 assert.equal(parsePackChoices(second).length,3)
 assert.throws(()=>parsePackChoices({entrante:[141,142],principal:[145],guarnicion:[]}))
 assert.throws(()=>parsePackChoices({entrante:[141,141],principal:[],guarnicion:[203]}))
 assert.ok(requiresNativeDraft(parseNativeDraft([{plu:136,quantity:1,choices:first}],'')))
})

test('six distinct whole and half supplement PLUs, correct parent format and price',()=>{
 for(const [whole,half] of Object.entries(BDP_EXTRA_HALF_PLU)){
  const w=Number(whole)
  assert.equal(bdpExtraPluForPortion(w,'medio'),half)
  assert.equal(bdpExtraWholePlu(half),w)
  assert.equal(bdpExtraPluForParent(w,80,'medio'),half)
  assert.equal(bdpExtraPluForParent(half,80,'entero'),w)
  assert.equal(bdpExtraPluForParent(w,21,'medio'),w)
  assert.doesNotThrow(()=>parseNativeDraft([{plu:80,quantity:1,portion:'medio',extras:[{plu:half,quantity:1}]}],''))
  assert.throws(()=>parseNativeDraft([{plu:80,quantity:1,portion:'medio',extras:[{plu:w,quantity:1}]}],''))
  assert.doesNotThrow(()=>parseNativeDraft([{plu:half,quantity:1}],''))
 }
 assert.equal(bdpExtraPluForParent(216,80,'medio'),216)
 assert.equal(nativeBasePrice(126,1.7),2.5)
 assert.equal(nativeBasePrice(117,1.4),1.6)
})

test('direct supplement readiness does not claim comments or packs',()=>{
 assert.equal(supportsDirectSupplementDraft(parseNativeDraft([{plu:80,quantity:1,portion:'medio',extras:[{plu:122,quantity:1}]}],'')),true)
 assert.equal(supportsDirectSupplementDraft(parseNativeDraft([{plu:80,quantity:1,note:'Sin queso'}],'')),false)
 assert.equal(supportsDirectSupplementDraft(parseNativeDraft([{plu:80,quantity:1}],'Para llevar')),false)
 assert.equal(supportsDirectSupplementDraft(parseNativeDraft([{plu:136,quantity:1,choices:{entrante:[141,142],principal:[],guarnicion:[203]}}],'')),false)
})

test('third toast is distinct, never a sandwich half',()=>{
 const draft=parseNativeDraft([{plu:21,quantity:1,portion:'jamon'},{plu:21,quantity:1,portion:'medio'}],'')
 assert.equal(draft.lines[0].portion,'jamon')
 assert.equal(bdpPortionLabel(21,'jamon'),'Jamón y tomate')
 assert.ok(requiresNativeDraft(draft))
 assert.throws(()=>parseNativeDraft([{plu:80,quantity:1,portion:'jamon'}],''))
})

test('ordinary modifiers use the explicit notes executor without changing supplement-only or pack paths',()=>{
 const mixed=parseNativeDraft([{plu:80,quantity:1,portion:'medio',note:'Sin tomate',extras:[{plu:122,quantity:2}]}],'')
 assert.equal(supportsDirectModifierDraft(mixed),true)
 assert.equal(supportsDirectSupplementDraft(mixed),false)
 assert.equal(supportsDirectModifierDraft(parseNativeDraft([{plu:80,quantity:1,extras:[{plu:115,quantity:1}]}],'')),false)
 assert.equal(supportsDirectModifierDraft(parseNativeDraft([{plu:1,quantity:1}],'Para llevar')),true)
 assert.equal(supportsDirectModifierDraft(parseNativeDraft([], 'Para llevar')),false)
 assert.equal(supportsDirectModifierDraft(parseNativeDraft([{plu:136,quantity:1,choices:{entrante:[141,142],principal:[],guarnicion:[203]},note:'Sin sal'}],'')),false)
})
