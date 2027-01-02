import {test} from 'node:test'
import assert from 'node:assert/strict'
import {retiredMappingIds} from './mapping-lineage.ts'
test('confirmed successor through proposed intermediate retires all prior versions',()=>{
 const rows=[{id:'a',status:'confirmed',supersedes_id:null},{id:'draft',status:'proposed',supersedes_id:'a'},{id:'b',status:'confirmed',supersedes_id:'draft'},{id:'tentative',status:'proposed',supersedes_id:'b'}]
 assert.deepEqual([...retiredMappingIds(rows)].sort(),['a','draft'])
})
test('unconfirmed draft does not retire economic evidence',()=>assert.deepEqual([...retiredMappingIds([{id:'a',status:'confirmed'},{id:'draft',status:'proposed',supersedes_id:'a'}])],[]))
