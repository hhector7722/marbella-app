import test from 'node:test';
import assert from 'node:assert/strict';
import { AUDIT_PRODUCT_TEXT, readAuditProductPhotos } from './product-photos.ts';

const workspace = 'https://bar-test.supabase.co';
const good = { x: 65, y: 1143, size: 48, alt: 'Café con leche', src: workspace + '/storage/v1/object/public/products/cafe.png' };
function chunk(kind: string, value: Uint8Array) {
  const size = Buffer.alloc(4);
  size.writeUInt32BE(value.length);
  return Buffer.concat([size, Buffer.from(kind), value, Buffer.alloc(4)]);
}
function png(products: unknown = undefined, width = 1240) {
  const h = Buffer.alloc(13);
  h.writeUInt32BE(width);
  h.writeUInt32BE(1754, 4);
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), chunk('IHDR', h),
    ...(products ? [chunk('tEXt', Buffer.from(AUDIT_PRODUCT_TEXT + '\0' + JSON.stringify(products)))] : []),
    chunk('IDAT', Buffer.alloc(0)), chunk('IEND', Buffer.alloc(0))]);
}
test('reads exact position and original image for a rendered product', () => {
  assert.deepEqual(readAuditProductPhotos(png([good]), workspace), [good]);
});
test('legacy archives and malformed manifests provide no false image targets', () => {
  for (const image of [png(), png([good], 1000), png([good]).subarray(0, 40), png({ not: 'a list' }), png(Array(13).fill(good))]) {
    assert.deepEqual(readAuditProductPhotos(image, workspace), []);
  }
});
test('rejects out-of-range positions, duplicate rows and untrusted or non-public urls', () => {
  assert.deepEqual(readAuditProductPhotos(png([
    { ...good, y: -3 }, { ...good, x: 1200 }, { ...good, src: 'https://external.test/a.png' },
    { ...good, src: workspace + '/storage/v1/object/sign/products/p?token=abc' },
    { ...good, src: workspace + '/storage/v1/object/public/products/p?x=x' },
    { ...good, src: 'https://user@bar-test.supabase.co/storage/v1/object/public/products/p' },
    good, { ...good, alt: 'Otro' }
  ]), workspace), [good]);
  assert.deepEqual(readAuditProductPhotos(png([good])), []);
});
