'use strict'
const fs = require('node:fs/promises')
const path = require('node:path')
const {sign} = require('node:crypto')
const {createRequire} = require('node:module')

const API = '/api/staff/bdp/agent'
const BASE = 'https://marbella-app.vercel.app'
const QUERY = `SET LOCK_TIMEOUT 2500;
SELECT CONVERT(int,Codigo) AS code,
COALESCE(NULLIF(LTRIM(RTRIM(Nombre_Fiscal)),''), NULLIF(LTRIM(RTRIM(Nombre_Comercial)),''), NULLIF(LTRIM(RTRIM(Alias)),''), CONVERT(varchar(10),Codigo)) AS name,
Cliente_Habitual AS habitual, Cliente_Inactivo AS inactive, Tipo_Precio AS tier
FROM dbo.Clientes
ORDER BY Codigo;`

const baseColumns=Array.from({length:5},(_,i)=>'PVP'+(i+1))
const priceColumns=[...baseColumns,...baseColumns.map(col=>col+'_Proporcion_2')]
const thirdColumns=baseColumns.map(col=>col+'_Proporcion_3')
const PRICE_QUERY='SET LOCK_TIMEOUT 2500; SELECT Codigo AS plu,'+[...priceColumns,...thirdColumns,'Descripcion_Proporcion_1','Descripcion_Proporcion_2','Descripcion_Proporcion_3','Es_Activar_Proporcion_2','Es_Activar_Proporcion_3'].join(',')+' FROM dbo.Articulos WHERE Codigo>0'
function articlePrices(a){
  const labels=[a.Descripcion_Proporcion_1,a.Descripcion_Proporcion_2,a.Descripcion_Proporcion_3].map(x=>String(x??'').normalize('NFC').trim().toUpperCase())
  const verified=a.plu===21&&a.Es_Activar_Proporcion_2===true&&a.Es_Activar_Proporcion_3===true&&labels.join('|')==='TORRADES OLI|TORRADES TOMÀQ|TORRADES PERNIL TOMAQ'
  return [...priceColumns,...(verified?thirdColumns:[])].map(col=>Number(a[col]??0))
}
function connectionConfig(source) {
  // Read only the existing bridge's documented static config shape; never
  // execute the bridge, print credentials, or connect to its legacy database.
  const body = source.match(/const config\s*=\s*\{([\s\S]*?)\r?\n\};/)?.[1]
  function literal(key) {
    const value = body?.match(new RegExp("\\b"+key+"\\s*:\\s*(['\"])([^\\r\\n]*?)\\1"))?.[2]
    if (!value) throw Error('Bridge configuration unavailable')
    return value
  }
  if (literal('database') !== 'Bdp-Net_NetHos_38' || literal('instanceName') !== 'BDPSOFTWARECF') {
    throw Error('Unexpected BDP database')
  }
  return {user:literal('user'),password:literal('password'),server:'localhost',database:'Bdp-Net_NetHos_38',
    options:{instanceName:'BDPSOFTWARECF',trustServerCertificate:true,encrypt:false},
    connectionTimeout:5000,requestTimeout:7000,pool:{max:1,min:0,idleTimeoutMillis:1000}}
}

async function main() {
  const bridgeFile = path.resolve(__dirname,'..','index.js')
  const mssql = createRequire(bridgeFile)('mssql')
  const settings = connectionConfig(await fs.readFile(bridgeFile,'utf8'))
  const pool = await new mssql.ConnectionPool(settings).connect()
  let rows,articles
  try { rows = (await pool.request().query(QUERY)).recordset; articles=(await pool.request().query(PRICE_QUERY)).recordset }
  finally {await pool.close()}
  if (!rows.length || rows.length > 500) throw Error('Unexpected directory size')
  const clients = rows.map(({code,name,habitual,inactive})=>({
    code, name:String(name).replace(/[\u0000-\u001f\u007f]+/g,' ').trim(), habitual:habitual===true, inactive:inactive===true,
  }))
  if (clients.some(client => !Number.isInteger(client.code) || client.code < 0 || client.code > 999999 ||
    !client.name || client.name.length > 180) ||
    new Set(clients.map(client => client.code)).size !== clients.length) throw Error('Invalid BDP directory')
  const customers = Object.fromEntries(rows.filter(c=>c.inactive!==true&&c.code>=1&&c.code<=499&&Number.isInteger(c.tier)&&c.tier>=1&&c.tier<=5).map(c=>[c.code,c.tier]))
  const products = Object.fromEntries(articles.filter(a=>Number.isSafeInteger(a.plu)&&a.plu>0&&a.plu<=999999).map(a=>[a.plu,articlePrices(a)]).filter(([,values])=>values.every(x=>Number.isFinite(x)&&x>=0&&x<=100000)))
  if(!Object.keys(customers).length||!Object.keys(products).length)throw Error('Missing customer prices')
  if (process.argv.includes('--check')) {
    console.log(JSON.stringify({ok:true,count:clients.length,inactive:clients.filter(c=>c.inactive).length,pricedCustomers:Object.keys(customers).length,pricedArticles:Object.keys(products).length}))
    return
  }
  const raw = JSON.stringify({action:'customer-directory',clients,pricing:{customers,products}})
  const time = String(Date.now())
  const key = await fs.readFile(path.join(__dirname,'agent-private.pem'))
  const signature = sign(null,Buffer.from(['POST',API,time,raw].join('\n')),key).toString('base64')
  const response = await fetch(BASE+API,{method:'POST',redirect:'error',headers:{
    'Content-Type':'application/json','x-handy-timestamp':time,'x-handy-signature':signature,
  },body:raw,signal:AbortSignal.timeout(10000)})
  if (!response.ok) throw Error('Directory HTTP '+response.status)
  const result = await response.json()
  if (result?.ok !== true || result.count !== clients.length) throw Error('Directory not confirmed')
  console.log(JSON.stringify({ok:true,count:clients.length}))
}
if (require.main === module) main().catch(err=>{
  // Log neither SQL errors that may include credentials nor customer records.
  console.error('BDP directory sync failed:', /^Directory HTTP [0-9]+$/.test(err.message) ? err.message : 'read or transport unavailable')
  process.exitCode = 1
})
module.exports={connectionConfig,QUERY,articlePrices,PRICE_QUERY}
