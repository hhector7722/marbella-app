export const AUDIT_PRODUCT_TEXT = 'marbella-product-photos-v1';
export const AUDIT_REPORT_WIDTH = 1240;
export const AUDIT_REPORT_HEIGHT = 1754;

export type AuditProductPhoto = { x: number; y: number; size: number; alt: string; src: string };

/** Read the bounded PNG tEXt manifest written by the authorized report generator. */
export function readAuditProductPhotos(bytes: Uint8Array, publicStorageUrl?: string): AuditProductPhoto[] {
  if (!publicStorageUrl || bytes.length < 33 || bytes.length > 4 * 1024 * 1024 ||
      ![137, 80, 78, 71, 13, 10, 26, 10].every((n, i) => bytes[i] === n)) return [];
  let trustedOrigin: string;
  try {
    const url = new URL(publicStorageUrl);
    if (url.protocol !== 'https:') return [];
    trustedOrigin = url.origin;
  } catch { return []; }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const typeAt = (offset: number) => String.fromCharCode(...bytes.subarray(offset, offset + 4));
  if (view.getUint32(8) !== 13 || typeAt(12) !== 'IHDR' ||
      view.getUint32(16) !== AUDIT_REPORT_WIDTH || view.getUint32(20) !== AUDIT_REPORT_HEIGHT) return [];
  try {
    for (let at = 33; at + 12 <= bytes.length && at < 16384;) {
      const length = view.getUint32(at);
      if (length > bytes.length - at - 12) return [];
      const type = typeAt(at + 4);
      if (type === 'IDAT' || type === 'IEND') return [];
      if (type === 'tEXt' && length <= 8192) {
        const wordEnd = at + 8 + AUDIT_PRODUCT_TEXT.length;
        if (wordEnd < at + 8 + length && bytes[wordEnd] === 0 &&
            decoder.decode(bytes.subarray(at + 8, wordEnd)) === AUDIT_PRODUCT_TEXT) {
          const values: unknown = JSON.parse(decoder.decode(bytes.subarray(wordEnd + 1, at + 8 + length)));
          if (!Array.isArray(values) || values.length > 12) return [];
          const used = new Set<number>();
          return values.flatMap((raw): AuditProductPhoto[] => {
            if (!raw || typeof raw !== 'object') return [];
            const { x, y, size, alt, src } = raw;
            if (!Number.isInteger(x) || !Number.isInteger(y) || !Number.isInteger(size) ||
                x < 0 || y < 0 || size < 24 || size > 100 ||
                x + size > AUDIT_REPORT_WIDTH || y + size > AUDIT_REPORT_HEIGHT || used.has(y) ||
                typeof alt !== 'string' || alt.length > 150 || !alt.trim() ||
                typeof src !== 'string' || src.length > 1100) return [];
            let photo: URL;
            try { photo = new URL(src); } catch { return []; }
            if (photo.origin !== trustedOrigin || photo.protocol !== 'https:' ||
                photo.username || photo.password || photo.hash || photo.search ||
                !photo.pathname.startsWith('/storage/v1/object/public/')) return [];
            used.add(y);
            return [{ x, y, size, alt: alt.trim(), src: photo.href }];
          });
        }
      }
      at += length + 12;
    }
  } catch { return []; }
  return [];
}
