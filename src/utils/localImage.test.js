import { describe, expect, it, vi } from 'vitest';
import { extractPaletteFromFile, extractPaletteFromImage, isSupportedLocalImageFile } from './localImage';

const IMAGE_SIZE = 120;
const IMAGE_URL = 'blob:local-image';
const PNG_FILE = { name: 'colors.png', type: 'image/png' };

function makeImage() {
  return { naturalWidth: IMAGE_SIZE, naturalHeight: IMAGE_SIZE };
}

function makeCanvas() {
  const data = new Uint8ClampedArray(IMAGE_SIZE * IMAGE_SIZE * 4);
  for (let index = 0; index < data.length; index += 4) {
    data.set([200, 50, 50, 255], index);
  }

  const drawImage = vi.fn();
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => ({ drawImage, getImageData: () => ({ data }) }),
  };
  return { canvas, drawImage };
}

function makeFileLoader() {
  const image = makeImage();
  const { canvas, drawImage } = makeCanvas();
  const options = {
    canvas,
    createImage: () => image,
    createObjectURL: vi.fn(() => IMAGE_URL),
    revokeObjectURL: vi.fn(),
  };
  return { image, drawImage, options };
}

describe('isSupportedLocalImageFile', () => {
  it.each(['image/png', 'image/jpeg', 'image/webp'])('accepts %s', (type) => {
    expect(isSupportedLocalImageFile({ name: 'colors', type })).toBe(true);
  });

  it.each(['colors.png', 'colors.jpg', 'colors.JPEG', 'colors.webp'])('accepts %s when the MIME type is empty', (name) => {
    expect(isSupportedLocalImageFile({ name, type: '' })).toBe(true);
  });

  it('falls back to the extension when the MIME type is missing', () => {
    expect(isSupportedLocalImageFile({ name: 'colors.png' })).toBe(true);
  });

  it('rejects an unsupported MIME type even with a supported extension', () => {
    expect(isSupportedLocalImageFile({ name: 'colors.png', type: 'text/plain' })).toBe(false);
  });

  it.each(['colors.gif', 'colors.svg'])('rejects %s when the MIME type is empty', (name) => {
    expect(isSupportedLocalImageFile({ name, type: '' })).toBe(false);
  });

  it('rejects a missing file', () => {
    expect(isSupportedLocalImageFile(null)).toBe(false);
    expect(isSupportedLocalImageFile(undefined)).toBe(false);
  });
});

describe('extractPaletteFromImage', () => {
  it('draws the original image and returns colors with an image source', () => {
    const image = makeImage();
    const { canvas, drawImage } = makeCanvas();

    const palette = extractPaletteFromImage(image, canvas);

    expect(palette).toHaveLength(1);
    expect(palette[0]).toMatchObject({ hex: '#c83232', source: 'image' });
    expect(drawImage.mock.calls[0][0]).toBe(image);
    expect(drawImage).toHaveBeenCalledWith(image, 0, 0, IMAGE_SIZE, IMAGE_SIZE);
    expect(image).not.toHaveProperty('videoWidth');
    expect(image).not.toHaveProperty('videoHeight');
  });

  it('returns an empty palette for zero dimensions', () => {
    const { canvas, drawImage } = makeCanvas();

    expect(extractPaletteFromImage({ naturalWidth: 0, naturalHeight: IMAGE_SIZE }, canvas)).toEqual([]);
    expect(extractPaletteFromImage({ naturalWidth: IMAGE_SIZE, naturalHeight: 0 }, canvas)).toEqual([]);
    expect(drawImage).not.toHaveBeenCalled();
  });
});

describe('extractPaletteFromFile', () => {
  it('extracts a palette after the image loads and revokes its URL once', async () => {
    const { image, drawImage, options } = makeFileLoader();
    const result = extractPaletteFromFile(PNG_FILE, options);

    expect(options.createObjectURL).toHaveBeenCalledWith(PNG_FILE);
    expect(image.src).toBe(IMAGE_URL);
    expect(drawImage).not.toHaveBeenCalled();
    expect(options.revokeObjectURL).not.toHaveBeenCalled();
    image.onload();

    const palette = await result;
    expect(palette).toHaveLength(1);
    expect(palette[0]).toMatchObject({ hex: '#c83232', source: 'image' });
    expect(options.revokeObjectURL).toHaveBeenCalledTimes(1);
    expect(options.revokeObjectURL).toHaveBeenCalledWith(IMAGE_URL);
  });

  it.each([
    [{ name: 'colors.txt', type: 'text/plain' }, 'text/plain'],
    [{ name: 'colors.gif', type: '' }, 'colors.gif'],
  ])('rejects unsupported files before creating an object URL', async (file, format) => {
    const { options } = makeFileLoader();

    await expect(extractPaletteFromFile(file, options)).rejects.toThrow(
      `Unsupported image format: ${format}. Only PNG, JPEG, and WebP images are supported.`,
    );
    expect(options.createObjectURL).not.toHaveBeenCalled();
  });

  it('reports an unreadable image and still revokes its URL', async () => {
    const { image, options } = makeFileLoader();
    const result = extractPaletteFromFile(PNG_FILE, options);
    image.onerror();

    await expect(result).rejects.toThrow('Could not read this image file. It may be corrupt or in an unsupported format.');
    expect(options.revokeObjectURL).toHaveBeenCalledTimes(1);
    expect(options.revokeObjectURL).toHaveBeenCalledWith(IMAGE_URL);
  });

  it('cleans up the image dimensions and URL when drawing fails', async () => {
    const { image, drawImage, options } = makeFileLoader();
    drawImage.mockImplementation(() => { throw new Error('Drawing failed'); });
    const result = extractPaletteFromFile(PNG_FILE, options);
    image.onload();

    await expect(result).rejects.toThrow('Drawing failed');
    expect(image).not.toHaveProperty('videoWidth');
    expect(image).not.toHaveProperty('videoHeight');
    expect(options.revokeObjectURL).toHaveBeenCalledTimes(1);
    expect(options.revokeObjectURL).toHaveBeenCalledWith(IMAGE_URL);
  });

  it('rejects a missing file before creating an object URL', async () => {
    const { options } = makeFileLoader();

    await expect(extractPaletteFromFile(null, options)).rejects.toThrow('No file selected.');
    expect(options.createObjectURL).not.toHaveBeenCalled();
  });
});
