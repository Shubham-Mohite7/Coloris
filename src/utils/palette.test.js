import { describe, expect, it } from 'vitest';
import { extractPalette } from './palette';

// Synthetic frames only: no camera, no real canvas, no browser permissions.
// A 120x120 frame is sampled on a 4px grid (30x30 sample points), so any
// color that should survive must cover more than one sampled point.
const FRAME_WIDTH = 120;
const FRAME_HEIGHT = 120;

// [r, g, b, a] painters used across the tests.
const RED = () => [200, 50, 50, 255];
const BLUE = () => [50, 50, 200, 255];
const GREEN = () => [50, 200, 50, 255];
const YELLOW = () => [210, 200, 40, 255];
const PURPLE = () => [160, 60, 200, 255];
const TEAL = () => [40, 180, 180, 255];

function makeFrame(width, height, paint) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [r, g, b, a] = paint(x, y);
      const index = (y * width + x) * 4;
      data[index] = r;
      data[index + 1] = g;
      data[index + 2] = b;
      data[index + 3] = a;
    }
  }
  return data;
}

// Minimal stand-ins for the video element and canvas `extractPalette` reads:
// only videoWidth/videoHeight and a 2d context with drawImage/getImageData.
function makeVideoCanvas(data, videoWidth = FRAME_WIDTH, videoHeight = FRAME_HEIGHT) {
  const video = { videoWidth, videoHeight };
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => ({
      drawImage() {},
      getImageData: () => ({ data }),
    }),
  };
  return { video, canvas };
}

function extract(data, targetSize, dedupeDistance, videoWidth, videoHeight) {
  const { video, canvas } = makeVideoCanvas(data, videoWidth, videoHeight);
  return extractPalette(video, canvas, targetSize, dedupeDistance);
}

describe('extractPalette edge cases', () => {
  it('returns an empty palette for an empty/unready frame', () => {
    const data = makeFrame(FRAME_WIDTH, FRAME_HEIGHT, RED);
    expect(extract(data, 8, 42, 0, FRAME_HEIGHT)).toEqual([]);
    expect(extract(data, 8, 42, FRAME_WIDTH, 0)).toEqual([]);
    expect(extract(data, 8, 42, 0, 0)).toEqual([]);
  });

  it('returns an empty palette when every pixel is transparent', () => {
    const data = makeFrame(FRAME_WIDTH, FRAME_HEIGHT, () => [200, 50, 50, 0]);
    expect(extract(data)).toEqual([]);
  });

  it('ignores transparent pixels but keeps opaque ones', () => {
    const data = makeFrame(FRAME_WIDTH, FRAME_HEIGHT, (x) =>
      (x < FRAME_WIDTH / 2 ? [200, 50, 50, 0] : RED()),
    );
    const palette = extract(data);
    expect(palette).toHaveLength(1);
    expect(palette[0].hex).toBe('#c83232');
  });

  it('skips pixels below the alpha threshold and keeps pixels at it', () => {
    const almostOpaque = makeFrame(FRAME_WIDTH, FRAME_HEIGHT, () => [200, 50, 50, 179]);
    expect(extract(almostOpaque)).toEqual([]);

    const atThreshold = makeFrame(FRAME_WIDTH, FRAME_HEIGHT, () => [200, 50, 50, 180]);
    expect(extract(atThreshold)).toHaveLength(1);
  });

  it('returns an empty palette for frames with only near-black pixels', () => {
    const black = makeFrame(FRAME_WIDTH, FRAME_HEIGHT, () => [5, 5, 5, 255]);
    expect(extract(black)).toEqual([]);
    const darkestKeptOut = makeFrame(FRAME_WIDTH, FRAME_HEIGHT, () => [7, 7, 7, 255]);
    expect(extract(darkestKeptOut)).toEqual([]);
  });

  it('returns an empty palette for frames with only near-white pixels', () => {
    const white = makeFrame(FRAME_WIDTH, FRAME_HEIGHT, () => [250, 250, 250, 255]);
    expect(extract(white)).toEqual([]);
    const brightestKeptOut = makeFrame(FRAME_WIDTH, FRAME_HEIGHT, () => [249, 249, 249, 255]);
    expect(extract(brightestKeptOut)).toEqual([]);
  });

  it('keeps pixels exactly at the luminance bounds', () => {
    const darkEdge = makeFrame(FRAME_WIDTH, FRAME_HEIGHT, () => [8, 8, 8, 255]);
    expect(extract(darkEdge)).toHaveLength(1);
    expect(extract(darkEdge)[0].hex).toBe('#080808');

    const brightEdge = makeFrame(FRAME_WIDTH, FRAME_HEIGHT, () => [248, 248, 248, 255]);
    expect(extract(brightEdge)).toHaveLength(1);
    expect(extract(brightEdge)[0].hex).toBe('#f8f8f8');
  });

  it('deduplicates similar colors into a single entry', () => {
    const data = makeFrame(FRAME_WIDTH, FRAME_HEIGHT, (x) =>
      (x < FRAME_WIDTH / 2 ? [200, 60, 60, 255] : [212, 72, 72, 255]),
    );
    const palette = extract(data);
    expect(palette).toHaveLength(1);
  });

  it('keeps clearly distinct colors as separate entries', () => {
    const data = makeFrame(FRAME_WIDTH, FRAME_HEIGHT, (x) =>
      (x < FRAME_WIDTH / 2 ? RED() : BLUE()),
    );
    const palette = extract(data);
    expect(palette).toHaveLength(2);
    expect(palette.map((color) => color.hex).sort()).toEqual(['#3232c8', '#c83232']);
  });

  it('respects the requested palette size', () => {
    const bands = [RED, BLUE, GREEN, YELLOW, PURPLE, TEAL];
    const bandWidth = FRAME_WIDTH / bands.length;
    const data = makeFrame(FRAME_WIDTH, FRAME_HEIGHT, (x) => bands[Math.floor(x / bandWidth)]());
    expect(extract(data, 3)).toHaveLength(3);
    expect(extract(data, 8)).toHaveLength(6);
    expect(extract(data, 12)).toHaveLength(6);
  });

  it('drops a color seen at only one sampled point', () => {
    const data = makeFrame(FRAME_WIDTH, FRAME_HEIGHT, (x, y) =>
      (x === 0 && y === 0 ? BLUE() : RED()),
    );
    const palette = extract(data);
    expect(palette).toHaveLength(1);
    expect(palette[0].hex).toBe('#c83232');
  });

  it('returns display-ready entries with counts and a frame source', () => {
    const data = makeFrame(FRAME_WIDTH, FRAME_HEIGHT, RED);
    const [color] = extract(data);
    expect(color.hex).toBe('#c83232');
    expect(color.rgb).toBe('200, 50, 50');
    expect(color.hsl).toBe('hsl(0, 60%, 49%)');
    expect(color.displayValue).toBe('#c83232');
    expect(color.count).toBeGreaterThan(1);
    expect(color.source).toBe('frame');
  });

  it('downscales wide frames onto the canvas before sampling', () => {
    const videoWidth = 480;
    const videoHeight = 270;
    const canvasWidth = 240;
    const canvasHeight = 135;
    const data = makeFrame(canvasWidth, canvasHeight, RED);
    const { video, canvas } = makeVideoCanvas(data, videoWidth, videoHeight);
    const palette = extractPalette(video, canvas);
    expect(canvas.width).toBe(240);
    expect(canvas.height).toBe(135);
    expect(palette).toHaveLength(1);
    expect(palette[0].hex).toBe('#c83232');
  });
});
