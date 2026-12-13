'use strict'
const {join} = require('node:path')
const {spawnSync} = require('node:child_process')

const CAPABILITY = '[habitual-desktop-v1] [habitual-directory-v1]'
const root = process.env.SystemRoot
const table = 150
const protocol = { native:4, operation:'prepare-habitual', client:'albert' }
const outcomes = {
  'confirm-bdp':'Revisa el aviso pendiente en TPV1. No se ha enviado ninguna comanda.',
  'not-idle':'TPV1 debe estar en Ventas sin ninguna comanda en pantalla.',
  'note':'La cuenta se abrió; verifica el avisador en TPV1 antes de enviar.',
  'customer':'Verifica el cliente en TPV1 antes de enviar.',
  'navigation':'No se pudo abrir la mesa en TPV1. Comprueba la pantalla.',
}
function isHabitualJob(job) {
  return job?.items?.length === 1 && [protocol.native,5].includes(job.items[0]?.native) && job.items[0]?.operation === protocol.operation
}
function valid(job) {
  if (!isHabitualJob(job)) return false
  const p = job.items[0]
  if (!(p.pager === null || (Number.isSafeInteger(p.pager) && p.pager >= 1 && p.pager <= 40))) return false
  if (p.native === protocol.native) return job.table_number === table && p.client === protocol.client
  return Number.isSafeInteger(p.clientCode) && p.clientCode >= 1 && p.clientCode <= 499 &&
    job.table_number === 500 + p.clientCode && typeof p.clientName === 'string' &&
    p.clientName.trim() === p.clientName && p.clientName.length <= 180 &&
    /^[^-]/u.test(p.clientName) && !/[\u0000-\u001f\u007f]/.test(p.clientName)
}

function desktopEnabled(env = process.env) {
  return env.BDP_HABITUALES_DESKTOP === '1' && /^\d{1,6}$/.test(env.BDP_HABITUAL_CLIENT_CODE || '') &&
    Number(env.BDP_HABITUAL_CLIENT_CODE)>0 && typeof env.BDP_HABITUAL_CLIENT_NAME === 'string' &&
    /^[\p{L}\p{M}][\p{L}\p{M} .'’\-]{0,99}$/u.test(env.BDP_HABITUAL_CLIENT_NAME)
}
function executeHabitual(job, {run = spawnSync, env = process.env, systemRoot = root} = {}) {
  const reject = detail => ({status:'rejected',detail})
  if (!desktopEnabled(env) || !valid(job) || !systemRoot) return reject('La preparación no está habilitada para esta cuenta.')
  const item = job.items[0]
  const pager = item.pager ?? 0
  const byCode = item.native === 5
  const target = byCode ? job.table_number : table
  const customerCode = byCode ? String(item.clientCode) : env.BDP_HABITUAL_CLIENT_CODE
  const customerName = byCode ? item.clientName : env.BDP_HABITUAL_CLIENT_NAME
  let response
  try {
    const p = run(join(systemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'),[
      '-NoProfile','-NonInteractive','-File',join(__dirname,'prepare-habitual.ps1'),
      '-Table',String(target),'-CustomerCode',customerCode,
      '-CustomerName',customerName,'-Pager',String(pager),...(byCode?['-ByCode']:[]),
    ],{encoding:'utf8',timeout:45000,windowsHide:true,maxBuffer:16384,shell:false})
    if (p.status !== 0 || p.error) throw Error()
    response = JSON.parse(p.stdout.trim())
  } catch {
    return reject('Comprueba la pantalla del TPV1; no se ha enviado ni cobrado nada.')
  }
  if (response?.ok === true && response.result === 'ready' && response.table === target && response.pager === pager && (!byCode || response.code === item.clientCode)) {
    return {status:'confirmed',detail:'Mesa, cliente y avisador comprobados en TPV1. Comanda sin enviar.'}
  }
  return reject(Object.hasOwn(outcomes, response?.result) ? outcomes[response.result] :
    'No se pudo verificar la preparación en TPV1. No se ha enviado la comanda.')
}

module.exports = { CAPABILITY, isHabitualJob, desktopEnabled, executeHabitual }
