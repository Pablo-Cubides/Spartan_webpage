/**
 * Fechas del blog en hora de Bogotá (America/Bogota, UTC-5 todo el año: Colombia no tiene horario de verano).
 *
 * Una fecha escrita sin zona horaria («2027-01-11» o «2027-01-11T00:00») es hora de Bogotá: un artículo con fecha
 * 11-ene 00:00 sale a las 00:00 de Bogotá (05:00 UTC), no a las 00:00 UTC (19:00 del día anterior en Bogotá) ni a la
 * hora local del servidor. Una fecha con zona («…Z» o «…-05:00») se respeta tal cual.
 */
export const BLOG_TIME_ZONE = "America/Bogota";
const BOGOTA_OFFSET = "-05:00";

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const DATE_TIME_WITHOUT_ZONE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/;

/** Instante (ms) de una fecha del blog; NaN si no es una fecha. */
export function blogTime(value: string | Date): number {
  if (value instanceof Date) return value.getTime();
  const text = String(value).trim();
  if (DATE_ONLY.test(text))
    return new Date(`${text}T00:00:00${BOGOTA_OFFSET}`).getTime();
  if (DATE_TIME_WITHOUT_ZONE.test(text))
    return new Date(`${text}${BOGOTA_OFFSET}`).getTime();
  return new Date(text).getTime();
}

/** La misma fecha como ISO en UTC (lo que usan el sitemap, el schema y la ordenación); si no es fecha, sin cambios. */
export function toBlogInstant(value: string): string {
  const time = blogTime(value);
  return Number.isNaN(time) ? value : new Date(time).toISOString();
}
