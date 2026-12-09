import { describe, expect, it, vi } from 'vitest';
import { extractPalette } from './palette.js';

function createMockCanvas(width, height, fillFn) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = (y * width + x) * 4;
      const [r, g, b, a] = fillFn(x, y);
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = a;
    }
  }

  const context = {
    drawImage: vi.fn(),
    getImageData: vi.fn(() => ({ data })),
  };

  return {
    width: 0,
    height: 0,
    getContext: vi.fn(() => context),
  };
}

describe('extractPalette', () => {
  it('returns an empty array for an empty or unready video frame', () => {
    const canvas = createMockCanvas(10, 10, () => [100, 150, 200, 255]);

    expect(extractPalette({ videoWidth: 0, videoHeight: 0 }, canvas)).toEqual([]);
    expect(extractPalette({ videoWidth: 120, videoHeight: 0 }, canvas)).toEqual([]);
    expect(extractPalette({ videoWidth: 0, videoHeight: 120 }, canvas)).toEqual([]);
    expect(canvas.getContext).not.toHaveBeenCalled();
  });

  it('ignores transparent pixels (alpha < 180)', () => {
    const canvas = createMockCanvas(60, 60, () => [200, 80, 40, 120]);
    const palette = extractPalette({ videoWidth: 60, videoHeight: 60 }, canvas);

    expect(palette).toEqual([]);
  });

  it('ignores frames containing only near-black or near-white pixels', () => {
    const nearBlackCanvas = createMockCanvas(60, 60, () => [4, 4, 4, 255]);
    expect(extractPalette({ videoWidth: 60, videoHeight: 60 }, nearBlackCanvas)).toEqual([]);

    const nearWhiteCanvas = createMockCanvas(60, 60, () => [252, 252, 252, 255]);
    expect(extractPalette({ videoWidth: 60, videoHeight: 60 }, nearWhiteCanvas)).toEqual([]);
  });

  it('deduplicates similar colors based on dedupeDistance', () => {
    // Left half: rgb(220, 40, 40), right half: rgb(225, 45, 45) — very close in RGB
    const canvas = createMockCanvas(80, 80, (x) =>
      x < 40 ? [220, 40, 40, 255] : [225, 45, 45, 255]
    );

    const deduped = extractPalette({ videoWidth: 80, videoHeight: 80 }, canvas, 8, 42);
    expect(deduped).toHaveLength(1);

    const separated = extractPalette({ videoWidth: 80, videoHeight: 80 }, canvas, 8, 1);
    expect(separated.length).toBeGreaterThanOrEqual(2);
  });

  it('respects the requested target palette size', () => {
    const distinctColors = [
      [220, 40, 40, 255],
      [40, 200, 60, 255],
      [40, 80, 220, 255],
      [220, 200, 40, 255],
      [200, 40, 200, 255],
      [40, 200, 200, 255],
    ];

    const canvas = createMockCanvas(120, 120, (x) => {
      const band = Math.min(distinctColors.length - 1, Math.floor(x / 20));
      return distinctColors[band];
    });

    const paletteOf3 = extractPalette({ videoWidth: 120, videoHeight: 120 }, canvas, 3, 42);
    expect(paletteOf3).toHaveLength(3);
    for (const color of paletteOf3) {
      expect(color.hex).toMatch(/^#[0-9a-f]{6}$/);
      expect(color.source).toBe('frame');
    }
  });
});
