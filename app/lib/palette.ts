type RGB = [number, number, number];

export type Palette = { bg: string; c1: string; c2: string };

function toYuv(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255, gn = g / 255, bn = b / 255;
  return [
    0.299 * rn + 0.587 * gn + 0.114 * bn,
    -0.14713 * rn - 0.28886 * gn + 0.436 * bn,
    0.615 * rn - 0.51499 * gn - 0.10001 * bn,
  ];
}

function dist(a: RGB, b: RGB): number {
  const [ay, au, av] = toYuv(...a);
  const [by, bu, bv] = toYuv(...b);
  return Math.sqrt((ay - by) ** 2 + (au - bu) ** 2 + (av - bv) ** 2);
}

function mean(pixels: RGB[]): RGB {
  let r = 0, g = 0, b = 0;
  for (const p of pixels) { r += p[0]; g += p[1]; b += p[2]; }
  const n = pixels.length;
  return [r / n, g / n, b / n];
}

// Port of DominantColorsNew — buckets pixels by seed proximity (Gather semantics),
// filters out colors near filterColor, then returns up to n well-separated colors.
function dominantN(
  pixels: RGB[],
  n: number,
  threshold = 0.1,
  filterColor?: RGB,
  filterThreshold = 0.5,
  numThreshold = 0.2,
): RGB[] {
  // Gather: each pixel joins the first bucket whose seed is within threshold
  const buckets: RGB[][] = [];
  for (const px of pixels) {
    const bucket = buckets.find(b => dist(px, b[0]) < threshold);
    if (bucket) bucket.push(px);
    else buckets.push([px]);
  }

  let sorted = buckets.sort((a, b) => b.length - a.length);

  if (filterColor) {
    sorted = sorted.filter(b => dist(mean(b), filterColor) > filterThreshold);
  }

  const out: RGB[] = [];
  let prev: RGB | null = null;
  for (const bucket of sorted) {
    if (out.length >= n) break;
    const color = mean(bucket);
    if (!prev || dist(color, prev) >= numThreshold) {
      out.push(color);
      prev = color;
    }
  }
  return out;
}

function css([r, g, b]: RGB): string {
  return `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`;
}

// WCAG relative luminance
function luminance([r, g, b]: RGB): number {
  const lin = (c: number) => {
    const n = c / 255;
    return n <= 0.03928 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrastRatio(a: RGB, b: RGB): number {
  const la = luminance(a), lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

// Nudge `color` toward white or black until it meets `minRatio` against `bg`.
function ensureContrast(color: RGB, bg: RGB, minRatio = 4.5): RGB {
  if (contrastRatio(color, bg) >= minRatio) return color;
  // Below L=0.179 → bg is dark, so push toward white; otherwise push toward black
  const target: RGB = luminance(bg) < 0.179 ? [255, 255, 255] : [0, 0, 0];
  for (let t = 0.05; t <= 1; t += 0.05) {
    const candidate: RGB = [
      color[0] + (target[0] - color[0]) * t,
      color[1] + (target[1] - color[1]) * t,
      color[2] + (target[2] - color[2]) * t,
    ];
    if (contrastRatio(candidate, bg) >= minRatio) return candidate;
  }
  return target;
}

function borderPixels(data: Uint8ClampedArray, w: number, h: number): RGB[] {
  const out: RGB[] = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (x !== 0 && x !== w - 1 && y !== 0 && y !== h - 1) continue;
      const i = (y * w + x) * 4;
      out.push([data[i], data[i + 1], data[i + 2]]);
    }
  }
  return out;
}

function allPixels(data: Uint8ClampedArray, w: number, h: number): RGB[] {
  const out: RGB[] = [];
  for (let i = 0; i < w * h; i++) {
    out.push([data[i * 4], data[i * 4 + 1], data[i * 4 + 2]]);
  }
  return out;
}

export function extractPalette(imageUrl: string): Promise<Palette> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        // Resize to 36×36, crop 1px border → 34×34 (mirrors the algorithm's ImageResize + ImageCrop)
        const canvas = document.createElement('canvas');
        canvas.width = 36;
        canvas.height = 36;
        const ctx = canvas.getContext('2d')!;
        ctx.drawImage(img, 0, 0, 36, 36);
        const { data } = ctx.getImageData(1, 1, 34, 34);

        const edge = borderPixels(data, 34, 34);
        const all = allPixels(data, 34, 34);

        // Background = dominant color along the edges
        const [bg = [10, 10, 20] as RGB] = dominantN(edge, 1);
        // Two highlights from the full image, filtered away from background
        const [c1 = [249, 250, 251] as RGB, c2 = [156, 163, 175] as RGB] =
          dominantN(all, 2, 0.1, bg, 0.5, 0.2);

        resolve({
          bg: css(bg),
          c1: css(ensureContrast(c1, bg, 4.5)),
          c2: css(ensureContrast(c2, bg, 3.0)),
        });
      } catch (e) {
        reject(e);
      }
    };
    img.onerror = reject;
    img.src = imageUrl;
  });
}
