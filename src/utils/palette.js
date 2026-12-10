import { rgbToHex, rgbToHsl } from './color';

// Weighted RGB distance used to tell visually similar colors apart.
// Moved verbatim from src/App.jsx so the palette algorithm can be tested
// without a live camera frame or a real canvas.
export function colorDistance(a, b) {
  const redMean = (a.r + b.r) / 2;
  const red = a.r - b.r;
  const green = a.g - b.g;
  const blue = a.b - b.b;
  return Math.sqrt((2 + redMean / 256) * red * red + 4 * green * green + (2 + (255 - redMean) / 256) * blue * blue);
}

export function toDisplayColor(color, format = 'hex-rgb') {
  let r, g, b;

  if (color.r !== undefined && color.g !== undefined && color.b !== undefined) {
    r = Math.round(color.r);
    g = Math.round(color.g);
    b = Math.round(color.b);
  } else if (color.hex) {
    const hex = color.hex.replace('#', '');
    r = parseInt(hex.substring(0, 2), 16);
    g = parseInt(hex.substring(2, 4), 16);
    b = parseInt(hex.substring(4, 6), 16);
  } else {
    return color;
  }

  const hex = rgbToHex(r, g, b);
  const rgb = `${r}, ${g}, ${b}`;
  const hsl = rgbToHsl(r, g, b);

  let displayValue = '';
  if (format === 'hex') displayValue = hex;
  else if (format === 'rgb') displayValue = `rgb(${rgb})`;
  else if (format === 'hsl') displayValue = hsl;
  else displayValue = hex;

  return {
    ...color,
    r,
    g,
    b,
    hex,
    rgb,
    hsl,
    displayValue,
    count: color.count ?? 1,
    source: color.source ?? 'frame',
  };
}

function quantize(value) {
  return Math.round(value / 18) * 18;
}

// Samples a video frame through a canvas, buckets similar pixels, and
// returns up to `targetSize` dominant colors with near-duplicates removed.
// `video` only needs `videoWidth`/`videoHeight`; `canvas` only needs
// `width`/`height` and a 2d context exposing `drawImage`/`getImageData`,
// so tests can drive it with synthetic pixel data and no camera.
export function extractPalette(video, canvas, targetSize = 8, dedupeDistance = 42) {
  const width = video.videoWidth;
  const height = video.videoHeight;

  if (!width || !height) return [];

  const maxWidth = 240;
  const scale = Math.min(1, maxWidth / width);
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));

  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(video, 0, 0, canvas.width, canvas.height);

  const imageData = context.getImageData(0, 0, canvas.width, canvas.height).data;
  const gridStep = Math.max(4, Math.round(Math.min(canvas.width, canvas.height) / 30));
  const buckets = new Map();

  for (let y = 0; y < canvas.height; y += gridStep) {
    for (let x = 0; x < canvas.width; x += gridStep) {
      const index = (y * canvas.width + x) * 4;
      const alpha = imageData[index + 3];
      if (alpha < 180) continue;

      const r = imageData[index];
      const g = imageData[index + 1];
      const b = imageData[index + 2];
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const saturation = max === 0 ? 0 : (max - min) / max;
      const luminance = (r + g + b) / 3;

      if (luminance < 8 || luminance > 248) continue;

      const key = `${quantize(r)}-${quantize(g)}-${quantize(b)}`;
      const bucket = buckets.get(key) ?? { r: 0, g: 0, b: 0, count: 0, score: 0 };
      bucket.r += r;
      bucket.g += g;
      bucket.b += b;
      bucket.count += 1;
      bucket.score += 1 + saturation * 1.6 + (1 - Math.abs(0.54 - luminance / 255)) * 0.55;
      buckets.set(key, bucket);
    }
  }

  const candidates = [...buckets.values()]
    .filter((bucket) => bucket.count > 1)
    .map((bucket) => ({
      r: bucket.r / bucket.count,
      g: bucket.g / bucket.count,
      b: bucket.b / bucket.count,
      count: bucket.count,
      score: bucket.score,
    }))
    .sort((a, b) => b.score - a.score);

  const palette = [];
  for (const candidate of candidates) {
    if (palette.every((color) => colorDistance(candidate, color) > dedupeDistance)) {
      palette.push(candidate);
    }
    if (palette.length === targetSize) break;
  }

  return palette.map(toDisplayColor);
}
