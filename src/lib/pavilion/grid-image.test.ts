import test from 'node:test';
import assert from 'node:assert/strict';
import { compareGridCoverage, readCourtGrid } from './grid-image.ts';

test('recognizes colored cells by court, not grey unavailable times or unrelated columns', () => {
  const width = 400;
  const height = 592;
  const data = new Uint8Array(width * height * 3).fill(255);
  const fill = (x1: number, x2: number, y1: number, y2: number, rgb: number[]) => {
    for (let y = y1; y < y2; y++) for (let x = x1; x < x2; x++) data.set(rgb, (y * width + x) * 3);
  };
  fill(0, 79, 10, 48, [2, 102, 194]);
  for (let slot = 0; slot <= 34; slot++) fill(0, 79, 47 + slot * 16, 48 + slot * 16, [155, 155, 155]);
  fill(80, 159, 48, 591, [155, 155, 155]);
  fill(320, 399, 47 + 4 * 16, 47 + 8 * 16, [192, 192, 192]);
  fill(160, 319, 47 + 4 * 16, 47 + 8 * 16, [25, 235, 0]);
  const grid = readCourtGrid(data, width, height);
  assert.ok(grid);
  assert.equal(grid[0].some(Boolean), false);
  assert.equal(grid[1].filter(Boolean).length, 4);
  assert.equal(grid[2].filter(Boolean).length, 4);
  assert.equal(grid[3].filter(Boolean).length, 4);
  assert.deepEqual(compareGridCoverage(grid, [{ start_time: '09:00', end_time: '11:00', venues: ['P2', 'P3', 'P4'] }]), []);
  const omissions = compareGridCoverage(grid, [{ start_time: '09:00', end_time: '11:00', venues: ['P2', 'P4'] }]);
  assert.equal(omissions.length, 4);
  assert.match(omissions[0], /^P3 09:00: falta/);
  assert.ok(compareGridCoverage(grid, [{ start_time: '09:00', end_time: '11:00', venues: ['P1', 'P2', 'P3', 'P4'] }])
    .some((warning) => /^P1 09:00: no coincide/.test(warning)));
});

test('rejects unknown layouts instead of guessing column or time boundaries', () => {
  assert.equal(readCourtGrid(new Uint8Array(400 * 600 * 3), 400, 600), null);
  assert.equal(readCourtGrid(new Uint8Array(300 * 600 * 3), 300, 600), null);
});
