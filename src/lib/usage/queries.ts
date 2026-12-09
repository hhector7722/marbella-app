import { fromZonedTime } from 'date-fns-tz';
import { usageDisplayName } from '@/lib/usage/display-name';
import { usageDeviceFromMetadata, type UsageDeviceType } from '@/lib/usage/device';
import {
  defaultUsageProfileIds,
  parseProfileIdsParam,
  resolveUsageProfileIds,
  USAGE_RECENT_PAGE_SIZE,
} from '@/lib/usage/filters';
import { buildUsageRecentFeed, formatUsageActivityTitle, hasMoreUsageRecentFeed } from '@/lib/usage/present';
import type { AppUsageEventType } from '@/lib/usage/types';
import { createClient } from '@/utils/supabase/server';

export { USAGE_RECENT_PAGE_SIZE } from '@/lib/usage/filters';

const MADRID_TZ = 'Europe/Madrid';
/** Filas por página al agregar resúmenes (PostgREST). */
const USAGE_SUMMARY_PAGE_SIZE = 1000;
/** Tope de seguridad al paginar resúmenes (evita bucles infinitos). */
const USAGE_SUMMARY_MAX_ROWS = 100_000;
/** Eventos crudos para el feed reciente (dedupe en memoria). */
const USAGE_RECENT_FETCH_LIMIT = 2000;

export type UsageFilterUser = {
  profileId: string;
  email: string;
  displayName: string;
};

export type UsageDashboardFilters = {
  /** YYYY-MM-DD civil Madrid; null = todos los días. */
  day: string | null;
  /** null = todos los usuarios seleccionados; [] = ninguno. */
  profileIds: string[] | null;
};

export type UsageUserSummary = {
  profileId: string;
  email: string;
  displayName: string;
  deviceType: UsageDeviceType | null;
  loginCount: number;
  sessionCount: number;
  pageViewCount: number;
  actionCount: number;
  totalEvents: number;
  lastSeenAt: string | null;
  firstSeenAt: string | null;
};

export type UsageRecentEvent = {
  id: string;
  profileId: string;
  email: string;
  displayName: string;
  deviceType: UsageDeviceType | null;
  title: string;
  createdAt: string;
  timeLabel: string;
  isChatOpen: boolean;
};

/** Eventos sin deduplicar: cada movimiento conserva su hora y sesión. */
export type UsageSessionEvent = {
  id: string;
  profileId: string;
  displayName: string;
  deviceType: UsageDeviceType | null;
  usageSessionId: string | null;
  usageBrowserId: string | null;
  usageBrowserSessionId: string | null;
  eventType: AppUsageEventType;
  action: string | null;
  title: string;
  path: string | null;
  referrerPath: string | null;
  durationMs: number | null;
  createdAt: string;
  timeLabel: string;
};

export type UsageTimelineCounts = {
  total: number;
  smartphone: number;
  desktop: number;
  tablet: number;
  unknown: number;
};

export type UsageTimelinePage = {
  events: UsageSessionEvent[];
  nextCursor: string | null;
  counts: UsageTimelineCounts | null;
};

export type UsageDashboardData = {
  sessionEvents: UsageSessionEvent[];
  sessionEventsLimited: boolean;
  summaries: UsageUserSummary[];
  recentEvents: UsageRecentEvent[];
  recentHasMore: boolean;
  filterUsers: UsageFilterUser[];
  filters: UsageDashboardFilters;
  totals: {
    activeUsers: number;
    eventsCount: number;
    sessionsCount: number;
    loginsCount: number;
    actionsCount: number;
  };
};

type UsageEventProfile = {
  email: string | null;
  first_name: string | null;
  last_name: string | null;
};

type UsageEventRow = {
  id: string;
  event_type: AppUsageEventType;
  path: string | null;
  search: string | null;
  label: string | null;
  referrer_path: string | null;
  duration_ms: number | null;
  metadata: Record<string, unknown> | null;
  created_at: string;
  profile_id: string;
  profiles: UsageEventProfile | UsageEventProfile[] | null;
};

function resolveUsageEventProfile(
  profiles: UsageEventProfile | UsageEventProfile[] | null | undefined
): UsageEventProfile | null {
  if (!profiles) return null;
  return Array.isArray(profiles) ? (profiles[0] ?? null) : profiles;
}

function formatDateTimeMadrid(iso: string): string {
  return new Intl.DateTimeFormat('es-ES', {
    timeZone: MADRID_TZ,
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(new Date(iso));
}

export function todayMadridDate(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: MADRID_TZ }).format(new Date());
}

function madridDayRange(day: string): { start: string; end: string } {
  const start = fromZonedTime(`${day}T00:00:00`, MADRID_TZ);
  const end = fromZonedTime(`${day}T23:59:59.999`, MADRID_TZ);
  return { start: start.toISOString(), end: end.toISOString() };
}

function profileDisplayName(profile: UsageEventProfile | null, fallbackEmail = '?'): string {
  return usageDisplayName(profile, fallbackEmail);
}

export function parseUsageDashboardFilters(searchParams: {
  dia?: string;
  usuario?: string;
  usuarios?: string;
}): UsageDashboardFilters {
  const dayParam = searchParams.dia?.trim();
  const day =
    !dayParam || dayParam === 'todos'
      ? null
      : /^\d{4}-\d{2}-\d{2}$/.test(dayParam)
        ? dayParam
        : todayMadridDate();

  const profileIds = parseProfileIdsParam(searchParams.usuarios, searchParams.usuario);

  return { day, profileIds };
}

/**
 * Usuarios disponibles en el filtro de analytics.
 * Incluye inactivos / fuera de plantilla y nombres ocultos en selectores
 * de plantilla (p.ej. Ramon), para que el histórico de uso sea auditable.
 */
export async function getUsageFilterUsers(): Promise<UsageFilterUser[]> {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from('profiles')
    .select('id, email, first_name, last_name')
    .order('first_name', { ascending: true });

  if (error) {
    throw new Error(error.message);
  }

  return (data ?? []).map((profile) => ({
    profileId: profile.id,
    email: profile.email ?? '?',
    displayName: profileDisplayName(profile),
  }));
}

type UsageSummaryRow = {
  profile_id: string;
  event_type: AppUsageEventType;
  created_at: string;
};

async function fetchUsageSummaryRows(
  day: string | null,
  profileIds: string[]
): Promise<UsageSummaryRow[]> {
  if (profileIds.length === 0) {
    return [];
  }

  const supabase = await createClient();
  const rows: UsageSummaryRow[] = [];
  let offset = 0;

  while (offset < USAGE_SUMMARY_MAX_ROWS) {
    let eventsQuery = supabase
      .from('app_usage_events')
      .select('profile_id, event_type, created_at')
      .in('profile_id', profileIds)
      .order('created_at', { ascending: false })
      .range(offset, offset + USAGE_SUMMARY_PAGE_SIZE - 1);

    if (day) {
      const { start, end } = madridDayRange(day);
      eventsQuery = eventsQuery.gte('created_at', start).lte('created_at', end);
    }

    const { data: events, error } = await eventsQuery;

    if (error) {
      throw new Error(error.message);
    }

    const page = (events ?? []) as UsageSummaryRow[];
    rows.push(...page);

    if (page.length < USAGE_SUMMARY_PAGE_SIZE) {
      break;
    }

    offset += USAGE_SUMMARY_PAGE_SIZE;
  }

  return rows;
}

async function fetchUsageEventRows(
  day: string | null,
  profileIds: string[]
): Promise<UsageEventRow[]> {
  if (profileIds.length === 0) {
    return [];
  }

  const supabase = await createClient();

  let eventsQuery = supabase
    .from('app_usage_events')
    .select(
      `
      id,
      event_type,
      path,
      search,
      label,
      referrer_path,
      duration_ms,
      metadata,
      created_at,
      profile_id,
      profiles (
        email,
        first_name,
        last_name
      )
    `
    )
    .in('profile_id', profileIds)
    .order('created_at', { ascending: false })
    .limit(USAGE_RECENT_FETCH_LIMIT);

  if (day) {
    const { start, end } = madridDayRange(day);
    eventsQuery = eventsQuery.gte('created_at', start).lte('created_at', end);
  }

  const { data: events, error } = await eventsQuery;

  if (error) {
    throw new Error(error.message);
  }

  return (events ?? []) as UsageEventRow[];
}

function mapRecentFeedToEvents(
  rows: UsageEventRow[],
  feed: ReturnType<typeof buildUsageRecentFeed>
): UsageRecentEvent[] {
  const rowById = new Map(rows.map((row) => [row.id, row]));

  return feed.map((item) => {
    const row = rowById.get(item.id);
    const profile = row ? resolveUsageEventProfile(row.profiles) : null;
    const email = profile?.email ?? '?';

    return {
      id: item.id,
      profileId: row?.profile_id ?? '',
      email,
      displayName: profileDisplayName(profile, email),
      deviceType: usageDeviceFromMetadata(row?.metadata),
      title: item.title,
      createdAt: item.createdAt,
      timeLabel: formatDateTimeMadrid(item.createdAt),
      isChatOpen: row?.metadata?.action === 'chat_open' && typeof row.metadata.sessionId === 'string',
    };
  });
}


function mapUsageSessionEvent(row: UsageEventRow): UsageSessionEvent {
  const profile = resolveUsageEventProfile(row.profiles);
  const meta = row.metadata ?? {};
  return {
    id: row.id,
    profileId: row.profile_id,
    displayName: profileDisplayName(profile, profile?.email ?? '?'),
    deviceType: usageDeviceFromMetadata(row.metadata),
    usageSessionId: typeof meta.usageSessionId === 'string' && /^[0-9a-f-]{36}$/i.test(meta.usageSessionId)
      ? meta.usageSessionId : null,
    usageBrowserId: typeof meta.usageBrowserId === 'string' && /^[0-9a-f-]{36}$/i.test(meta.usageBrowserId)
      ? meta.usageBrowserId : null,
    usageBrowserSessionId: typeof meta.usageBrowserSessionId === 'string' && /^[0-9a-f-]{36}$/i.test(meta.usageBrowserSessionId)
      ? meta.usageBrowserSessionId : null,
    eventType: row.event_type,
    action: typeof meta.action === 'string' ? meta.action : null,
    title: formatUsageActivityTitle(row),
    path: row.path,
    referrerPath: row.referrer_path,
    durationMs: row.duration_ms,
    createdAt: row.created_at,
    timeLabel: formatDateTimeMadrid(row.created_at),
  };
}

/** Consulta completa de un recorrido identificado, con límite explícito. */
export async function getUsageSessionDetails(
  profileId: string,
  usageSessionId: string,
): Promise<{ events: UsageSessionEvent[]; truncated: boolean }> {
  const supabase = await createClient();
  const { data, error } = await supabase.from('app_usage_events')
    .select(`
      id, event_type, path, search, label, referrer_path, duration_ms,
      metadata, created_at, profile_id,
      profiles (email, first_name, last_name)
    `)
    .eq('profile_id', profileId)
    .contains('metadata', { usageSessionId })
    .order('created_at', { ascending: true })
    .limit(1501);
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as UsageEventRow[];
  return { events: rows.slice(0, 1500).map(mapUsageSessionEvent), truncated: rows.length > 1500 };
}

export async function getUsageRecentEventsPage(
  filters: UsageDashboardFilters,
  offset: number,
  limit = USAGE_RECENT_PAGE_SIZE
): Promise<{ events: UsageRecentEvent[]; hasMore: boolean }> {
  const filterUsers = await getUsageFilterUsers();
  const resolvedIds = resolveUsageProfileIds(filters.profileIds, filterUsers);
  const rows = await fetchUsageEventRows(filters.day, resolvedIds);
  const feed = buildUsageRecentFeed(rows, limit, offset);
  const events = mapRecentFeedToEvents(rows, feed);
  const hasMore = hasMoreUsageRecentFeed(rows, offset, limit);

  return { events, hasMore };
}

export async function getUsageDashboardData(
  filters: UsageDashboardFilters
): Promise<UsageDashboardData> {
  const filterUsers = await getUsageFilterUsers();
  const resolvedIds = resolveUsageProfileIds(filters.profileIds, filterUsers);
  const profileById = new Map(filterUsers.map((user) => [user.profileId, user]));

  const [summaryRows, recentRows] = await Promise.all([
    fetchUsageSummaryRows(filters.day, resolvedIds),
    fetchUsageEventRows(filters.day, resolvedIds),
  ]);

  // Los eventos más recientes identificados permiten mostrar el último dispositivo
  // conocido sin cargar el JSON de todos los eventos históricos del resumen.
  const latestDeviceByProfile = new Map<string, UsageDeviceType>();
  for (const event of recentRows) {
    const deviceType = usageDeviceFromMetadata(event.metadata);
    if (deviceType && !latestDeviceByProfile.has(event.profile_id)) {
      latestDeviceByProfile.set(event.profile_id, deviceType);
    }
  }

  const summaryMap = new Map<string, UsageUserSummary>();

  let eventsCount = 0;
  let sessionsCount = 0;
  let loginsCount = 0;
  let actionsCount = 0;

  for (const row of summaryRows) {
    const known = profileById.get(row.profile_id);
    const email = known?.email ?? '?';
    const displayName = known?.displayName ?? email;
    const existing = summaryMap.get(row.profile_id);

    if (!existing) {
      summaryMap.set(row.profile_id, {
        profileId: row.profile_id,
        email,
        displayName,
        deviceType: latestDeviceByProfile.get(row.profile_id) ?? null,
        loginCount: row.event_type === 'login' ? 1 : 0,
        sessionCount: row.event_type === 'session' ? 1 : 0,
        pageViewCount: row.event_type === 'page_view' ? 1 : 0,
        actionCount: row.event_type === 'action' ? 1 : 0,
        totalEvents: 1,
        lastSeenAt: row.created_at,
        firstSeenAt: row.created_at,
      });
    } else {
      existing.totalEvents += 1;
      if (row.event_type === 'login') existing.loginCount += 1;
      if (row.event_type === 'session') existing.sessionCount += 1;
      if (row.event_type === 'page_view') existing.pageViewCount += 1;
      if (row.event_type === 'action') existing.actionCount += 1;
      if (row.created_at > (existing.lastSeenAt ?? '')) {
        existing.lastSeenAt = row.created_at;
      }
      if (row.created_at < (existing.firstSeenAt ?? '')) {
        existing.firstSeenAt = row.created_at;
      }
    }

    eventsCount += 1;
    if (row.event_type === 'session') sessionsCount += 1;
    if (row.event_type === 'login') loginsCount += 1;
    if (row.event_type === 'action') actionsCount += 1;
  }

  const summaries = [...summaryMap.values()].sort((a, b) => {
    const aTime = a.lastSeenAt ?? '';
    const bTime = b.lastSeenAt ?? '';
    return bTime.localeCompare(aTime);
  });

  const recentFeed = buildUsageRecentFeed(recentRows, USAGE_RECENT_PAGE_SIZE, 0);
  const recentEvents = mapRecentFeedToEvents(recentRows, recentFeed);
  const recentHasMore = hasMoreUsageRecentFeed(recentRows, 0, USAGE_RECENT_PAGE_SIZE);

  return {
    summaries,
    sessionEvents: recentRows.slice(0, 500).map(mapUsageSessionEvent),
    sessionEventsLimited: recentRows.length > 500,
    recentEvents,
    recentHasMore,
    filterUsers,
    filters,
    totals: {
      activeUsers: summaries.length,
      eventsCount,
      sessionsCount,
      loginsCount,
      actionsCount,
    },
  };
}

/**
 * Historial exacto, paginado por timestamp + ID. Nunca se deduplican eventos
 * entre usuarios o dispositivos, aunque se registren en el mismo segundo.
 */
export async function getUsageTimelinePage(
  filters: UsageDashboardFilters,
  device: 'all' | 'smartphone' | 'desktop' | 'tablet' | 'unknown',
  cursor: string | null,
  limit = 50,
): Promise<UsageTimelinePage> {
  const users = await getUsageFilterUsers();
  const profileIds = resolveUsageProfileIds(filters.profileIds, users);
  if (!profileIds.length) {
    return { events: [], nextCursor: null, counts: { total: 0, smartphone: 0, desktop: 0, tablet: 0, unknown: 0 } };
  }

  const supabase = await createClient();
  const bounds = filters.day ? madridDayRange(filters.day) : null;
  const createBase = () => {
    let query = supabase.from('app_usage_events').select(`
      id, profile_id, event_type, path, search, label, referrer_path,
      duration_ms, metadata, created_at,
      profiles (email, first_name, last_name)
    `).in('profile_id', profileIds);
    if (bounds) query = query.gte('created_at', bounds.start).lte('created_at', bounds.end);
    return query;
  };

  let records = createBase();
  if (device === 'unknown') {
    records = records.is('metadata->>deviceType', null);
  } else if (device !== 'all') {
    records = records.eq('metadata->>deviceType', device);
  }

  if (cursor) {
    const position = cursor.lastIndexOf('|');
    const at = cursor.slice(0, position);
    const id = cursor.slice(position + 1);
    if (
      position < 1 || at.length > 40 || !/^\d{4}-\d{2}-\d{2}T[\d:.+-]+Z?$/.test(at) ||
      !/^[0-9a-f-]{36}$/i.test(id) || !Number.isFinite(Date.parse(at))
    ) throw new Error('Cursor de paginación no válido');
    records = records.or(`created_at.lt.${at},and(created_at.eq.${at},id.lt.${id})`);
  }

  const take = Math.min(200, Math.max(1, Math.floor(limit)));
  const result = await records.order('created_at', { ascending: false }).order('id', { ascending: false }).limit(take + 1);
  if (result.error) throw new Error(result.error.message);
  const raw = (result.data ?? []) as UsageEventRow[];
  const page = raw.slice(0, take);
  const last = page[page.length - 1];
  return {
    events: page.map(mapUsageSessionEvent),
    nextCursor: raw.length > take && last ? `${last.created_at}|${last.id}` : null,
    counts: null,
  };
}

export type UsageAggregates = {
  summaries: UsageUserSummary[];
  counts: UsageTimelineCounts;
};

type UsageAggregateRow = {
  profile_id: string;
  total_events: number | string;
  login_count: number | string;
  session_count: number | string;
  page_view_count: number | string;
  action_count: number | string;
  smartphone_count: number | string;
  desktop_count: number | string;
  tablet_count: number | string;
  first_seen_at: string | null;
  last_seen_at: string | null;
  device_type: UsageDeviceType | null;
};

/** Agregación exacta en PostgreSQL: una fila por usuario, sin transportar el histórico. */
export async function getUsageAggregates(filters: UsageDashboardFilters): Promise<UsageAggregates> {
  const users = await getUsageFilterUsers();
  const ids = resolveUsageProfileIds(filters.profileIds, users);
  const counts: UsageTimelineCounts = { total: 0, smartphone: 0, desktop: 0, tablet: 0, unknown: 0 };
  if (!ids.length) return { summaries: [], counts };
  const bounds = filters.day ? madridDayRange(filters.day) : null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('get_app_usage_aggregates', {
    p_profile_ids: ids, p_start: bounds?.start ?? null, p_end: bounds?.end ?? null,
  });
  if (error) throw new Error(error.message);
  const byId = new Map(users.map(user => [user.profileId, user]));
  const summaries = ((data ?? []) as UsageAggregateRow[]).map(row => {
    counts.total += Number(row.total_events);
    counts.smartphone += Number(row.smartphone_count);
    counts.desktop += Number(row.desktop_count);
    counts.tablet += Number(row.tablet_count);
    const user = byId.get(row.profile_id);
    return {
      profileId: row.profile_id, email: user?.email ?? '?', displayName: user?.displayName ?? '?',
      deviceType: row.device_type, totalEvents: Number(row.total_events),
      loginCount: Number(row.login_count), sessionCount: Number(row.session_count),
      pageViewCount: Number(row.page_view_count), actionCount: Number(row.action_count),
      firstSeenAt: row.first_seen_at, lastSeenAt: row.last_seen_at,
    };
  });
  counts.unknown = Math.max(0, counts.total - counts.smartphone - counts.desktop - counts.tablet);
  return { summaries, counts };
}
