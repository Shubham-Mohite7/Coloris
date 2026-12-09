import { describe, expect, it } from 'vitest';
import { clamp, rgbToHex, rgbToHsl } from './color';

describe('clamp', () => {
  it('returns values already inside the range unchanged', () => {
    expect(clamp(5, 0, 10)).toBe(5);
  });

  it('clamps values below the minimum', () => {
    expect(clamp(-5, 0, 10)).toBe(0);
  });

  it('clamps values above the maximum', () => {
    expect(clamp(15, 0, 10)).toBe(10);
  });

  it('handles values exactly at the bounds', () => {
    expect(clamp(0, 0, 10)).toBe(0);
    expect(clamp(10, 0, 10)).toBe(10);
  });
});

describe('rgbToHex', () => {
  it('formats primary colors', () => {
    expect(rgbToHex(255, 0, 0)).toBe('#ff0000');
    expect(rgbToHex(0, 255, 0)).toBe('#00ff00');
    expect(rgbToHex(0, 0, 255)).toBe('#0000ff');
  });

  it('handles the 0 and 255 bounds', () => {
    expect(rgbToHex(0, 0, 0)).toBe('#000000');
    expect(rgbToHex(255, 255, 255)).toBe('#ffffff');
  });

  it('formats grayscale values', () => {
    expect(rgbToHex(128, 128, 128)).toBe('#808080');
    expect(rgbToHex(8, 8, 8)).toBe('#080808');
  });
});

describe('rgbToHsl', () => {
  it('computes hue for primary colors', () => {
    expect(rgbToHsl(255, 0, 0)).toBe('hsl(0, 100%, 50%)');
    expect(rgbToHsl(0, 255, 0)).toBe('hsl(120, 100%, 50%)');
    expect(rgbToHsl(0, 0, 255)).toBe('hsl(240, 100%, 50%)');
  });

  it('returns zero saturation for grayscale values', () => {
    expect(rgbToHsl(0, 0, 0)).toBe('hsl(0, 0%, 0%)');
    expect(rgbToHsl(255, 255, 255)).toBe('hsl(0, 0%, 100%)');
    expect(rgbToHsl(128, 128, 128)).toBe('hsl(0, 0%, 50%)');
  });
});
