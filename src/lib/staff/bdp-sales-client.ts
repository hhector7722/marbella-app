export async function requestBdpSalesRpc(fn:string,args:Record<string,unknown>={}) {
  try {
    const response=await fetch('/api/staff/bdp/sales',{method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',body:JSON.stringify({fn,args})})
    const result=await response.json()
    return response.ok?{data:result.data,error:null}:{data:null,error:{message:result.error??'No se pudieron consultar las ventas del día'}}
  } catch {return {data:null,error:{message:'No se pudieron consultar las ventas del día'}}}
}
