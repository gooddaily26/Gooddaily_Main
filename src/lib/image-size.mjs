// Reads the pixel size of an image under public/ at build time.
import path from 'node:path';

export async function getPublicImageSize(src) {
  if (!src || !src.startsWith('/')) return undefined;

  try {
    const { default: sharp } = await import('sharp');
    const file = path.join(process.cwd(), 'public', decodeURIComponent(src));
    const { width, height } = await sharp(file).metadata();
    return width && height ? { width, height } : undefined;
  } catch {
    return undefined;
  }
}
