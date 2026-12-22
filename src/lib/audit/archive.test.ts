import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { canShowAuditShortcut } from './access.ts';
import { auditDayFromName, auditTab, auditWeekDays, isAuditDay, privateAuditViewer } from './archive.ts';
import { MASTER_DASHBOARD_EMAIL } from '../staff/simulation-identity.ts';

test('Auditoría solo aparece al propietario fuera de Ver como', () => {
  assert.equal(canShowAuditShortcut(MASTER_DASHBOARD_EMAIL, false), true);
  assert.equal(canShowAuditShortcut(MASTER_DASHBOARD_EMAIL, true), false);
  assert.equal(canShowAuditShortcut('admin@example.com', false), false);
  assert.equal(canShowAuditShortcut(undefined, false), false);
});

test('valida fechas y no permite rutas arbitrarias', () => {
  assert.equal(isAuditDay('2028-02-29'), true);
  for (const bad of ['2026-02-29', '2026-13-01', '2026-01-00', '2026-00-05', '../2026-12-19', '2026-12-19.png', ['2026-12-19']]) {
    assert.equal(isAuditDay(bad), false);
  }
  assert.equal(auditDayFromName('2026-12-19.png'), '2026-12-19');
  assert.equal(auditDayFromName('2026-12-19.mp4'), null);
  assert.equal(auditTab('grabaciones'), 'grabaciones');
  assert.equal(auditTab(['grabaciones']), 'diaria');
});

test('el visor solo admite enlaces de red privada Tailscale', () => {
  assert.equal(privateAuditViewer('http://100.64.5.20:8787'), 'http://100.64.5.20:8787/');
  assert.equal(privateAuditViewer('https://visor.red.ts.net'), 'https://visor.red.ts.net/');
  assert.equal(privateAuditViewer('https://visor.red.ts.net', '2026-12-19'), 'https://visor.red.ts.net/?mode=full&day=2026-12-19');
  assert.equal(privateAuditViewer('http://100.127.255.254'), 'http://100.127.255.254/');
  for (const bad of ['javascript:alert(1)', '//100.64.5.20', 'http://100.128.0.1', 'https://visor.ts.net.example.org', 'http://foo@100.64.5.20']) {
    assert.equal(privateAuditViewer(bad), null);
  }
});

test('ruta e imagen verifican el servidor antes del archivo y no guardan caché', () => {
  const page = readFileSync(new URL('../../app/master/auditoria/page.tsx', import.meta.url), 'utf8');
  const route = readFileSync(new URL('../../app/api/master/auditoria/informe/route.ts', import.meta.url), 'utf8');
  assert.match(page, /if \(!\(await canReadAudit\(\)\)\) notFound\(\);[\s\S]*await listAuditArchive\(\)/);
  assert.match(route, /if \(!\(await canReadAudit\(\)\)\)[\s\S]*await downloadAuditReport\(day\)/);
  assert.match(route, /'Cache-Control': 'private, no-store'/);
  assert.match(route, /'X-Content-Type-Options': 'nosniff'/);
  assert.match(route, /'Content-Type': 'image\/png'/);
});

test('archivo semanal muestra lunes hasta hoy, incluso si cambia de mes o año', () => {
  assert.deepEqual(auditWeekDays('2026-12-22'), ['2026-12-21', '2026-12-22']);
  assert.deepEqual(auditWeekDays('2026-12-19'), ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19']);
  assert.deepEqual(auditWeekDays('2026-12-21'), ['2026-12-21']);
  assert.equal(auditWeekDays('2027-01-03').length, 7);
  assert.equal(auditWeekDays('2027-01-03')[0], '2026-12-28');
  assert.deepEqual(auditWeekDays('2026-02-29'), []);
});
