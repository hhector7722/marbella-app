const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript')
const root=path.resolve(__dirname,'..')
function compile(file,imports){const source=ts.transpileModule(fs.readFileSync(path.join(root,file),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;const module={exports:{}};vm.runInNewContext(source,{module,exports:module.exports,require:n=>{if(n in imports)return imports[n];throw Error('Unexpected import '+n)},console,Response,Request,process:{env:{NEXT_PUBLIC_SUPABASE_URL:'https://test.invalid',SUPABASE_SERVICE_ROLE_KEY:'test-placeholder'}}});return module.exports}
const policy=compile('src/lib/staff/bdp-sales-request.ts',{})
function harness(access,ticketPresent=true){
 const calls=[]
 const chain={select(){return this},eq(k,v){calls.push([k,v]);return this},async maybeSingle(){return {data:ticketPresent?{numero_documento:'T'}:null,error:null}}}
 const db={from:()=>chain,rpc:async(fn,args)=>{calls.push({fn,args});return {data:{summary:{totalSales:99}},error:null}}}
 const route=compile('src/app/api/staff/bdp/sales/route.ts',{'next/server':{NextResponse:{json:(data,options)=>new Response(JSON.stringify(data),options)}},'@supabase/supabase-js':{createClient:()=>db},'@/utils/supabase/server':{createClient:async()=>({})},'@/lib/staff/bdp-access-server':{resolveBdpAccess:async()=>access},'@/lib/staff/bdp-access-policy':{bdpAccessMessage:()=> 'Turno no activo'},'@/lib/staff/bdp-sales-request':policy,'@/lib/madrid-date-bounds':{formatYmdInMadrid:()=> '2026-12-10'}})
 // The route reads only server environment names. Values are test placeholders.
 return {calls,post:body=>route.POST(new Request('https://example.test/api/staff/bdp/sales',{method:'POST',body:JSON.stringify(body)}))}
}
test('unauthenticated and closed-shift requests cannot reach privileged sales reads',async()=>{
 for(const access of [{user:null,reason:'unavailable'},{user:{id:'staff'},reason:'clock-in'},{user:{id:'staff'},reason:'clock-out'}]){const h=harness(access);const result=await h.post({fn:'get_daily_sales_stats',args:{}});assert.equal(result.status,access.user?403:401);assert.equal(h.calls.length,0)}
})
test('active operator receives canonical sales restricted to today',async()=>{
 const h=harness({user:{id:'staff'},reason:null});const result=await h.post({fn:'get_ventas_crossfilter',args:{p_start_date:'2000-01-01',p_end_date:'2099-01-01'}});assert.equal(result.status,200);assert.equal(h.calls[0].args.p_start_date,'2026-12-10');assert.equal(h.calls[0].args.p_end_date,'2026-12-10')
})
test('historical ticket and arbitrary RPC are rejected before execution',async()=>{
 const h=harness({user:{id:'staff'},reason:null},false);const result=await h.post({fn:'get_ticket_lines',args:{p_numero_documento:'OLD'}});assert.equal(result.status,403);assert.ok(h.calls.some(x=>x[0]==='fecha'&&x[1]==='2026-12-10'));assert.equal(h.calls.filter(x=>x.fn).length,0)
 const mutation=await h.post({fn:'bdp_handy_claim',args:{}});assert.equal(mutation.status,400)
})
