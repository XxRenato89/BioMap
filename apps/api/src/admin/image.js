import sharp from 'sharp';

/*
 * Lado mayor permitido. Una foto se ve en la ficha del kiosco (4K, ~1/3 de pantalla) y en
 * teléfonos: 2560 px sobra. Un panorama 360° se estira a toda la esfera y necesita más.
 */
export const MAX_SIDE = { photo: 2560, panorama: 8192 };

/**
 * Optimiza una foto subida desde el panel (EDT 1.3.8: "imágenes optimizadas al subirlas"):
 * la endereza según su EXIF, la achica si se pasa de MAX_SIDE y la guarda en WebP.
 * sharp no copia los metadatos al archivo nuevo, así que también se va la ubicación GPS
 * que suelen traer las fotos de celular.
 *
 * @param {Buffer} input JPG, PNG o WebP ya validado.
 * @param {'photo' | 'panorama'} kind
 * @returns {Promise<{ buffer: Buffer, ext: 'webp', width: number, height: number }>}
 */
export async function optimizeImage(input, kind = 'photo') {
  const max = MAX_SIDE[kind] ?? MAX_SIDE.photo;
  const { data, info } = await sharp(input, { limitInputPixels: 268_402_689 })
    .rotate()
    .resize({ width: max, height: max, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 82, effort: 4 })
    .toBuffer({ resolveWithObject: true });
  return { buffer: data, ext: 'webp', width: info.width, height: info.height };
}
