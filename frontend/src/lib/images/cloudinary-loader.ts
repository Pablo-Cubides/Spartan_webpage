/**
 * Imágenes sin pasar por el optimizador de Vercel (cada combinación imagen × ancho × formato cuenta como una
 * transformación, con límite en el plan Hobby):
 * - las de Cloudinary las redimensiona Cloudinary: se añade `f_auto,q_auto,w_<ancho>` tras `/upload/` (formato y
 *   calidad automáticos, el ancho que pide el srcset de next/image);
 * - las de otros dominios (R2, QR…) se sirven tal cual (`unoptimized`): suelen ser únicas por usuario y así tampoco
 *   quedan un año en la caché de imágenes de Vercel;
 * - las locales (/public) siguen con el optimizador: son pocas y fijas, y los originales pesan mucho (hasta 2 MB).
 */
export type ImageDelivery = "cloudinary" | "remote" | "local";

const CLOUDINARY_UPLOAD =
  /^https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\//;

export function imageDelivery(src: string): ImageDelivery {
  if (CLOUDINARY_UPLOAD.test(src)) return "cloudinary";
  if (
    /^(https?:)?\/\//i.test(src) ||
    src.startsWith("data:") ||
    src.startsWith("blob:")
  )
    return "remote";
  return "local";
}

export function cloudinaryLoader({
  src,
  width,
}: {
  src: string;
  width: number;
  quality?: number;
}): string {
  return src.replace(
    /\/image\/upload\//,
    `/image/upload/f_auto,q_auto,w_${width}/`,
  );
}

/** Lo que SiteImage añade a las props de next/image según el origen de la imagen. */
export function siteImageProps(
  src: unknown,
):
  | { loader: typeof cloudinaryLoader }
  | { unoptimized: true }
  | Record<string, never> {
  if (typeof src !== "string") return {};
  const delivery = imageDelivery(src);
  if (delivery === "cloudinary") return { loader: cloudinaryLoader };
  if (delivery === "remote") return { unoptimized: true };
  return {};
}
