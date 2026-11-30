import {test} from 'node:test'
import assert from 'node:assert/strict'
import {parseNativeDraft,requiresNativeDraft,splitHandyNotes,nativeBasePrice} from './bdp-native-order.ts'
test('native half, notes, extras and general alert retain data',()=>{
 const d=parseNativeDraft([{plu:79,quantity:1,portion:'medio',note:'Sin tomáte',extras:[{plu:115,quantity:1}]}],'Para llevar')
 assert.equal(d.lines[0].portion,'medio')
 assert.deepEqual(d.lines[0].notes,['Sin tomate'])
 assert.deepEqual(d.lines[0].extras,[{plu:115,quantity:1}])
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
