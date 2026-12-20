import { isMasterDashboardUser } from '../staff/simulation-identity.ts';

/** Visibilidad del acceso; la autorización real se verifica en el servidor. */
export function canShowAuditShortcut(email: string | null | undefined, viewingAs: boolean) {
  return !viewingAs && isMasterDashboardUser(email);
}
