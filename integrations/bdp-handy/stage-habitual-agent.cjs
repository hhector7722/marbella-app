'use strict'
const fs = require('node:fs')
const path = require('node:path')
function stage(source) {
  function one(old, next) {
    if (source.indexOf(old) < 0 || source.indexOf(old) !== source.lastIndexOf(old)) {
      throw Error('Unsupported installed agent; no candidate written.')
    }
    source = source.replace(old,next)
  }
  one("const native=require('./native.cjs')",
      "const native=require('./native.cjs')\nconst habitual=require('./prepare-habitual.cjs')")
  one("[direct-cancel-product-v1]'}",
      "[direct-cancel-product-v1]'+(habitual.desktopEnabled()?' '+habitual.CAPABILITY:'')}")
  one("  if(!Array.isArray(job?.items)||!job.items.length)return {status:'rejected',detail:'Comanda invalida.'}",
      "  if(habitual.isHabitualJob(job))return habitual.executeHabitual(job)\n  if(!Array.isArray(job?.items)||!job.items.length)return {status:'rejected',detail:'Comanda invalida.'}")
  return source
}
if (require.main === module) {
  const d = process.argv[2]
  if (!d) throw Error('Installed agent directory required')
  const active = path.join(d,'agent-direct-only.cjs')
  const candidate = path.join(d,'agent-direct-only.habitual-candidate.cjs')
  // Refuses to overwrite a previously staged candidate or modify the active runner.
  fs.writeFileSync(candidate,stage(fs.readFileSync(active,'utf8')),{flag:'wx'})
  console.log('Candidate staged; active agent untouched')
}
module.exports = { stage }
