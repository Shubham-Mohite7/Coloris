import { extractPalette } from './palette';

export const SUPPORTED_LOCAL_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
export const SUPPORTED_LOCAL_IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.webp'];

export function isSupportedLocalImageFile(file) {
  if (!file) return false;
  if (file.type) return SUPPORTED_LOCAL_IMAGE_TYPES.includes(file.type);

  const name = file.name?.toLowerCase() ?? '';
  return SUPPORTED_LOCAL_IMAGE_EXTENSIONS.some((extension) => name.endsWith(extension));
}

export function extractPaletteFromImage(image, canvas, targetSize = 8, dedupeDistance = 42) {
  const { naturalWidth, naturalHeight } = image;
  if (!naturalWidth || !naturalHeight) return [];

  const previousWidth = Object.getOwnPropertyDescriptor(image, 'videoWidth');
  const previousHeight = Object.getOwnPropertyDescriptor(image, 'videoHeight');

  try {
    // The canvas needs the original image element as its drawImage source.
    Object.defineProperties(image, {
      videoWidth: { value: naturalWidth, configurable: true },
      videoHeight: { value: naturalHeight, configurable: true },
    });
    return extractPalette(image, canvas, targetSize, dedupeDistance)
      .map((color) => ({ ...color, source: 'image' }));
  } finally {
    if (previousWidth) Object.defineProperty(image, 'videoWidth', previousWidth);
    else delete image.videoWidth;
    if (previousHeight) Object.defineProperty(image, 'videoHeight', previousHeight);
    else delete image.videoHeight;
  }
}

export async function extractPaletteFromFile(file, options = {}) {
  if (!file) throw new Error('No file selected.');
  if (!isSupportedLocalImageFile(file)) {
    const format = file.type || file.name || 'unknown';
    throw new Error(`Unsupported image format: ${format}. Only PNG, JPEG, and WebP images are supported.`);
  }

  const {
    canvas,
    targetSize = 8,
    dedupeDistance = 42,
    createImage = () => new Image(),
    createObjectURL = URL.createObjectURL.bind(URL),
    revokeObjectURL = URL.revokeObjectURL.bind(URL),
  } = options;

  const url = createObjectURL(file);
  try {
    const image = createImage();
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = () => reject(new Error('Could not read this image file. It may be corrupt or in an unsupported format.'));
      image.src = url;
    });
    return extractPaletteFromImage(image, canvas, targetSize, dedupeDistance);
  } finally {
    revokeObjectURL(url);
  }
}
