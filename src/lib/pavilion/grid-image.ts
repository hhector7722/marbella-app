import type { Occupation } from './parser';

export type CourtGrid = { imageBase64: string; occupied: boolean[][] };

// The CEM template has 19 columns of 80px: time, P1–P4, and 14
// unrelated spaces. The raster rows have varying heights, so use the
// printed separators in the time column rather than dividing the image.
export function readCourtGrid(pixels: Uint8Array, width: number, height: number): boolean[][] | null {
  if (width !== 400 || height < 580 || height > 900 || pixels.length !== width * height * 3) return null;
  const pixel = (x: number, y: number) => 3 * (y * width + x);
  // The selected header is blue: usually the time column, sometimes a court.
  const headerIsBlue = [8, 88, 168, 248, 328].some((x) => {
    const i = pixel(x, 24);
    return pixels[i] < 65 && pixels[i + 2] > 130 && pixels[i + 1] > 60;
  });
  if (!headerIsBlue) return null;

  const borders: number[] = [];
  let previousWasLine = false;
  for (let y = 46; y < height; y++) {
    let brightness = 0;
    for (let x = 2; x < 12; x++) {
      const i = pixel(x, y);
      brightness += pixels[i] + pixels[i + 1] + pixels[i + 2];
    }
    const line = brightness < 238 * 30;
    if (line && !previousWasLine) borders.push(y);
    previousWasLine = line;
  }
  if (borders.length !== 35 || borders[0] > 49 || borders[34] < height - 4 ||
      borders.slice(1).some((y, index) => y - borders[index] < 13 || y - borders[index] > 65)) return null;

  return Array.from({ length: 4 }, (_, court) =>
    borders.slice(0, -1).map((edge, slot) => {
      let colored = 0;
      let sampled = 0;
      for (let y = edge + 4; y < borders[slot + 1] - 3; y += 2) {
        for (let x = (court + 1) * 80 + 10; x < (court + 2) * 80 - 8; x += 2) {
          const i = pixel(x, y);
          const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
          const lightness = (r + g + b) / 3;
          // Some real bookings use silver (#C0C0C0, e.g. Judo). The neutral
          // unavailable grid is darker (#969696); white slots are empty.
          if (Math.max(r, g, b) - Math.min(r, g, b) > 40 ||
              (lightness >= 177 && lightness <= 207)) colored++;
          sampled++;
        }
      }
      return colored > sampled * 0.45;
    }),
  );
}

export async function extractCourtGrid(pdfBase64: string): Promise<CourtGrid | null> {
  const { PDFDocument, PDFName, PDFRawStream, PDFNumber, PDFArray } = await import('pdf-lib');
  const sharp = (await import('sharp')).default;
  const pdf = await PDFDocument.load(Buffer.from(pdfBase64, 'base64'));
  if (pdf.getPageCount() !== 1) return null;
  const streamImages = pdf.context.enumerateIndirectObjects()
    .map(([, object]) => object)
    .filter((object): object is import('pdf-lib').PDFRawStream =>
      object instanceof PDFRawStream && object.dict.get(PDFName.of('Subtype')) === PDFName.of('Image'));
  // Unknown document layouts must fall back to the full PDF, not a guessed crop.
  if (streamImages.length !== 1) return null;
  const stream = streamImages[0];
  const width = stream.dict.lookup(PDFName.of('Width'), PDFNumber).asNumber();
  const rawFilters = stream.dict.get(PDFName.of('Filter'));
  const filters = rawFilters instanceof PDFArray ? rawFilters.asArray() : [rawFilters];
  if (width !== 1520 || filters.length !== 1 || filters[0] !== PDFName.of('DCTDecode')) return null;
  const img = sharp(stream.getContents(), { limitInputPixels: 2_000_000 });
  const { height } = await img.metadata();
  if (!height || height < 580 || height > 900) return null;
  const crop = img.extract({ left: 0, top: 0, width: 400, height }).toColourspace('srgb').removeAlpha();
  const pixels = await crop.clone().raw().toBuffer();
  const occupied = readCourtGrid(pixels, 400, height);
  if (!occupied) return null;
  const image = await crop.resize({ width: 1200 }).png().toBuffer();
  return { imageBase64: image.toString('base64'), occupied };
}

const minute = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const clock = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

export function compareGridCoverage(
  occupied: boolean[][],
  occupations: readonly Pick<Occupation, 'start_time' | 'end_time' | 'venues'>[],
): string[] {
  const differences: string[] = [];
  occupied.forEach((column, court) => {
    const venue = `P${court + 1}`;
    column.forEach((colored, slot) => {
      const start = 7 * 60 + slot * 30;
      const end = Math.min(start + 30, 23 * 60 + 59);
      const present = occupations.some((row) =>
        row.venues.includes(venue) && minute(row.start_time) < end && minute(row.end_time) > start,
      );
      if (present !== colored) differences.push(`${venue} ${clock(start)}: ${colored ? 'falta una ocupación' : 'no coincide con la cuadrícula'}`);
    });
  });
  return differences;
}
