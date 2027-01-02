'use strict'
// Stage a reviewed direct-only TPV1 agent upgrade without touching live files.
// The production task uses the habitual-stage executor (not the older generic agent).
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),cp=require('node:child_process')
const root=path.resolve(process.argv[2]||process.cwd())
const stage=path.join(root,'stage-direct-modifiers-20270102')
const expected={
 'agent-direct-only.cjs':'dce5b74190c88bd9190fd6f543eb4bad766a43ff7b89054fa9fcdde07d4db00d',
 'direct-pack-habitual-stage/executor.cjs':'580b9fc357a9bd8d47721fcfd5e28dc09f51bdbf7d2a48f71897b0bd9acd5791'
}
const hash=b=>crypto.createHash('sha256').update(b).digest('hex')
if(fs.existsSync(stage))throw Error('Stage already exists')
const manifest=[],files={}
function edit(f,old,replacement){
 const s=files[f],count=s.split(old).length-1
 if(count!==1)throw Error('Unexpected '+f+' precondition '+count+' '+old)
 files[f]=s.replace(old,replacement)
}
for(const [f,h] of Object.entries(expected)){
 const b=fs.readFileSync(path.join(root,f))
 if(hash(b)!==h)throw Error('Live source changed: '+f)
 files[f]=b.toString('utf8').replace(/\r\n/g,'\n')
}
const executor='direct-pack-habitual-stage/executor.cjs',agent='agent-direct-only.cjs'
edit(executor,"const MIX_CAPABILITY='[direct-pack-mix-v1]'","const MIX_CAPABILITY='[direct-pack-mix-v1]'\nconst MODIFIERS_CAPABILITY='[direct-modifiers-v1]'")
edit(executor,"enableMix=false,enableHabitual=false,","enableMix=false,enableHabitual=false,enableStandaloneModifiers=false,")
edit(executor,"   if(!customer&&!job.items.some(x=>x.pack)||","   const standaloneModifiers=enableStandaloneModifiers&&!!(general||job.items.some(x=>x.notes.length))\n   if(!customer&&!job.items.some(x=>x.pack)&&!standaloneModifiers||")
edit(executor,"customer?'Comanda, mesa y ficha del cliente conciliadas en BDP.':'Plato Marbella y sus elecciones conciliados en BDP.'","customer?'Comanda, mesa y ficha del cliente conciliadas en BDP.':job.items.some(x=>x.pack)?'Plato Marbella y sus elecciones conciliados en BDP.':'Comanda, suplementos y comentarios conciliados en BDP.'")
edit(executor,"module.exports={CAPABILITY,MIX_CAPABILITY,","module.exports={CAPABILITY,MIX_CAPABILITY,MODIFIERS_CAPABILITY,")
edit(agent,"MIX_CAPABILITY:packMixCapability}","MIX_CAPABILITY:packMixCapability,MODIFIERS_CAPABILITY:modifiersCapability}")
edit(agent,"enableMix:true,enableHabitual:true,","enableMix:true,enableHabitual:true,enableStandaloneModifiers:true,")
edit(agent,"+' '+packMixCapability+","+' '+packMixCapability+' '+modifiersCapability+")
edit(agent,"if(job.items.some(line=>line.pack||line.habitual))return pack(job)","if(job.items.some(line=>line.pack||line.habitual||line.native===2&&(line.generalNote||line.notes?.length)))return pack(job)")
for(const [f,s] of Object.entries(files)){
 const b=fs.readFileSync(path.join(root,f))
 const newB=Buffer.from(b.toString('utf8').includes('\r\n')?s.replace(/\n/g,'\r\n'):s)
 for(const [sub,buf] of [['before',b],['candidate',newB]]){
  const dest=path.join(stage,sub,f);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.writeFileSync(dest,buf)
 }
 const check=cp.spawnSync(process.execPath,['--check',path.join(stage,'candidate',f)],{encoding:'utf8'})
 if(check.status!==0)throw Error(f+' syntax failed '+check.stderr)
 manifest.push({file:f,before:hash(b),after:hash(newB)})
}
for(const f of ['native.cjs','direct-supplements-stage/wire.cjs','direct-supplements-stage/supplements.cjs','direct-pack-habitual-stage/habitual.cjs']){
 const dest=path.join(stage,'candidate',f);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.copyFileSync(path.join(root,f),dest)
}
fs.writeFileSync(path.join(stage,'manifest.json'),JSON.stringify(manifest,null,2))
console.log(JSON.stringify({staged:manifest.length,allSyntaxValid:true,stage,manifest}))
