import { describe, expect, it } from 'vitest';
import { clamp, rgbToHex, rgbToHsl } from './color.js';

describe('clamp', () => {
  it('returns the value when within bounds', () => {
    expect(clamp(128, 0, 255)).toBe(128);
  });

  it('clamps values below the minimum to min', () => {
    expect(clamp(-10, 0, 255)).toBe(0);
  });

  it('clamps values above the maximum to max', () => {
    expect(clamp(300, 0, 255)).toBe(255);
  });

  it('handles exact boundary values', () => {
    expect(clamp(0, 0, 255)).toBe(0);
    expect(clamp(255, 0, 255)).toBe(255);
  });
});

describe('rgbToHex', () => {
  it('converts black (0, 0, 0) and white (255, 255, 255)', () => {
    expect(rgbToHex(0, 0, 0)).toBe('#000000');
    expect(rgbToHex(255, 255, 255)).toBe('#ffffff');
  });

  it('converts primary colors and pads single-digit hex channels', () => {
    expect(rgbToHex(255, 0, 0)).toBe('#ff0000');
    expect(rgbToHex(0, 255, 0)).toBe('#00ff00');
    expect(rgbToHex(0, 0, 255)).toBe('#0000ff');
    expect(rgbToHex(5, 10, 15)).toBe('#050a0f');
  });
});

describe('rgbToHsl', () => {
  it('converts grayscale colors including black, white, and mid-gray', () => {
    expect(rgbToHsl(0, 0, 0)).toBe('hsl(0, 0%, 0%)');
    expect(rgbToHsl(255, 255, 255)).toBe('hsl(0, 0%, 100%)');
    expect(rgbToHsl(128, 128, 128)).toBe('hsl(0, 0%, 50%)');
  });

  it('converts primary colors', () => {
    expect(rgbToHsl(255, 0, 0)).toBe('hsl(0, 100%, 50%)');
    expect(rgbToHsl(0, 255, 0)).toBe('hsl(120, 100%, 50%)');
    expect(rgbToHsl(0, 0, 255)).toBe('hsl(240, 100%, 50%)');
  });

  it('converts mixed colors with lightness above and below 50%', () => {
    expect(rgbToHsl(255, 255, 0)).toBe('hsl(60, 100%, 50%)');
    expect(rgbToHsl(146, 183, 255)).toBe('hsl(220, 100%, 79%)');
    expect(rgbToHsl(20, 20, 28)).toBe('hsl(240, 17%, 9%)');
  });
});
