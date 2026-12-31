import assert from 'node:assert/strict';
import test from 'node:test';
import { ACTIVITY_OCCURRENCES_RANGE_SELECT, groupOccurrencesToByDate, partitionActivitiesForDay } from './bar-activities-range.ts';

const date = '2027-01-02';
function row(source: string, codes: string[], active = true) {
  return {
    activity_date: date, source_type: source,
    start_time: '10:00:00', end_time: '12:00:00',
    form_start_time: '09:00:00', form_end_time: '13:00:00',
    preferred_start_time: 'form', preferred_end_time: 'form',
    total_participants: 20,
    activities: { name: 'Actividad de prueba', color: null, active },
    occurrence_venues: codes.map(code => ({ venues: { code, affects_bar: false } })),
    occurrence_groups: [{ participant_categories: { name: 'Infantil' } }],
  };
}
test('select incluye procedencia', () => assert.match(ACTIVITY_OCCURRENCES_RANGE_SELECT, /source_type/));
for (const codes of [[], ['P2'], ['P1','P2','P3','P4'], ['SALA'], ['P1','SALA']]) {
  test('reporte visible con espacios: ' + JSON.stringify(codes), () => {
    const day = groupOccurrencesToByDate([row('report', codes)])[date];
    assert.equal(day.totalCount, 1);
    assert.deepEqual(day.barActivities[0].venueCodes, codes);
    assert.equal(day.barActivities[0].startTime, '09:00:00');
    assert.equal(day.barActivities[0].totalParticipants, 20);
  });
}
test('PDF sin pista sigue excluido', () => {
  for (const codes of [[],['SALA']]) {
    const day = groupOccurrencesToByDate([row('pdf', codes)])[date];
    assert.equal(day.totalCount, 0);
    assert.deepEqual(day.barActivities, []);
  }
});
test('PDF mixto conserva exclusivamente pistas permitidas', () => {
  const day = groupOccurrencesToByDate([row('pdf',['P2','SALA'])])[date];
  assert.deepEqual(day.barActivities[0].venueCodes, ['P2']);
});
test('respeta actividades desactivadas', () => {
  assert.deepEqual(groupOccurrencesToByDate([row('report',[],false)]), {});
});
test('dos reportes sin pista en fin de semana cruzando el año', () => {
  const first = row('report', []);
  const second = { ...row('report', []), activity_date:'2027-01-03' };
  const out = groupOccurrencesToByDate([first,second]);
  assert.equal(out[date].totalCount, 1);
  assert.equal(out['2027-01-03'].totalCount, 1);
});
test('detalle: reportes se muestran como fichas sin depender del horario ni de las pistas', () => {
  const input = [row('report', []), row('report', ['SALA']), row('report', ['P1','P2','P3','P4']), row('pdf', ['P1'])];
  const day = groupOccurrencesToByDate(input)[date];
  const { receptionReports, gridActivities } = partitionActivitiesForDay(day.barActivities);
  assert.equal(receptionReports.length, 3);
  assert.equal(gridActivities.length, 1);
  assert.deepEqual(receptionReports.map(a => a.venueCodes), [[], ['SALA'], ['P1','P2','P3','P4']]);
});
