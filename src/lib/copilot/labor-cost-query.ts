import 'server-only';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { getLaborReportingPeriod, reportingLaborCost, reportingLaborRatio } from '../use-cases/get-labor-reporting-period.ts';
import { normalizeCopilotRole } from './permissions.ts';

function validDay(s: string) {
  const d = new Date(s + 'T12:00:00Z');
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(d.getTime()) && d.toISOString().slice(0,10) === s;
}

/** La excepción chef conserva exclusivamente el acceso agregado de la RPC anterior.
 * Se verifica el usuario y el rol en servidor; nunca se devuelven fichas salariales.
 */
export async function readCopilotLaborCost(session: SupabaseClient, from: string, to: string) {
  if (!validDay(from) || !validDay(to) || to < from) throw new Error('Rango inválido');
  const { data: { user }, error } = await session.auth.getUser();
  if (error || !user) throw new Error('No autenticado');
  const { data: profile, error: profileError } = await session.from('profiles').select('role').eq('id',user.id).maybeSingle();
  const role = normalizeCopilotRole(profile?.role);
  if (profileError || !role || !['manager','admin','chef'].includes(role)) throw new Error('Acceso denegado');
  let reader = session;
  if (role === 'chef') {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) throw new Error('Fuente no disponible');
    reader = createClient(url, key, {auth:{persistSession:false,autoRefreshToken:false}});
  }
  const report = await getLaborReportingPeriod(reader, { startDate: from, endDate: to });
  const mode = from === to ? 'operational' : 'accounting';
  const labor = report && reportingLaborCost(report, mode);
  if (!report || !labor) return { fecha_inicio:from, fecha_fin:to, coste_total:null, estado:'no_disponible' };
  return { fecha_inicio:from, fecha_fin:to, hasta: labor.throughDate, coste_total:labor.total,
    tipo:mode === 'operational' ? 'operativo' : 'contable', estimado:labor.estimated,
    ...(role === 'chef' ? {} : { porcentaje:reportingLaborRatio(report,mode)?.percent ?? null }) };
}
