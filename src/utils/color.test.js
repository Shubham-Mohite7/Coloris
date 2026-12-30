import { describe, expect, it } from 'vitest';
import { clamp, contrastLevel, contrastRatio, rgbToHex, rgbToHsl } from './color';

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

const gray = (value) => ({ r: value, g: value, b: value });
const black = gray(0);
const white = gray(255);

describe('contrastRatio', () => {
  it('uses a ratio of 1 for the same color and 21 for black and white', () => {
    expect(contrastRatio(black, black)).toBe(1);
    expect(contrastRatio(gray(119), gray(119))).toBe(1);
    expect(contrastRatio(black, white)).toBe(21);
    expect(contrastRatio(white, black)).toBe(21);
  });

  it('weights linear sRGB primary colors correctly', () => {
    expect(contrastRatio({ r: 255, g: 0, b: 0 }, black)).toBeCloseTo(5.252, 10);
    expect(contrastRatio({ r: 0, g: 255, b: 0 }, black)).toBeCloseTo(15.304, 10);
    expect(contrastRatio({ r: 0, g: 0, b: 255 }, black)).toBeCloseTo(2.444, 10);
  });

  it('linearizes both sides of the sRGB breakpoint', () => {
    expect(contrastRatio(gray(10), black)).toBeCloseTo(1.0607053967097675, 12);
    expect(contrastRatio(gray(11), black)).toBeCloseTo(1.0669307152779832, 12);
  });

  it('finds different ratings against black and white for middle gray', () => {
    const againstBlack = contrastRatio(gray(119), black);
    const againstWhite = contrastRatio(gray(119), white);
    expect(againstBlack).toBeCloseTo(4.68949989000882, 10);
    expect(againstWhite).toBeCloseTo(4.478089453577214, 10);
    expect(contrastLevel(againstBlack)).toBe('AA');
    expect(contrastLevel(againstWhite)).toBe('Fail');
  });

  it.each([
    [89, white, 7.004729208035935, 'AAA'],
    [90, white, 6.896926215312931, 'AA'],
    [148, black, 6.922765415966421, 'AA'],
    [149, black, 7.010875888315529, 'AAA'],
  ])('classifies gray %i using its unrounded ratio', (value, foreground, expected, rating) => {
    const ratio = contrastRatio(gray(value), foreground);
    expect(ratio).toBeCloseTo(expected, 10);
    expect(contrastLevel(ratio)).toBe(rating);
  });
});

describe('contrastLevel', () => {
  it.each([
    [1, 'Fail'],
    [4.499999, 'Fail'],
    [4.5, 'AA'],
    [6.999999, 'AA'],
    [7, 'AAA'],
    [21, 'AAA'],
  ])('classifies the unrounded normal-text ratio %s as %s', (ratio, rating) => {
    expect(contrastLevel(ratio)).toBe(rating);
  });
});
