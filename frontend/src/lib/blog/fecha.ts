/**
 * Fechas del blog en hora de Bogotá (America/Bogota, UTC-5 todo el año: Colombia no tiene horario de verano).
 *
 * Una fecha escrita sin zona horaria es hora de Bogotá, no UTC ni la hora local del servidor:
 * - solo la fecha («2027-01-11», lo que escribe quien redacta): sale a las 08:00 de Bogotá (13:00 UTC), la hora a la
 *   que publican las otras marcas (aprobado por Andrés el 23-dic-2026; antes eran las 00:00);
 * - fecha y hora («2027-01-11T06:30»): a esa hora de Bogotá.
 * Una fecha con zona («…Z» o «…-05:00») se respeta tal cual.
 */
export const BLOG_TIME_ZONE = "America/Bogota";
const BOGOTA_OFFSET = "-05:00";
/** Hora de publicación de un artículo con solo la fecha, en hora de Bogotá. */
export const DATE_ONLY_PUBLISH_TIME = "08:00:00";

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const DATE_TIME_WITHOUT_ZONE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/;

/** Instante (ms) de una fecha del blog; NaN si no es una fecha. */
export function blogTime(value: string | Date): number {
  if (value instanceof Date) return value.getTime();
  const text = String(value).trim();
  if (DATE_ONLY.test(text))
    return new Date(
      `${text}T${DATE_ONLY_PUBLISH_TIME}${BOGOTA_OFFSET}`,
    ).getTime();
  if (DATE_TIME_WITHOUT_ZONE.test(text))
    return new Date(`${text}${BOGOTA_OFFSET}`).getTime();
  return new Date(text).getTime();
}

/** La misma fecha como ISO en UTC (lo que usan el sitemap, el schema y la ordenación); si no es fecha, sin cambios. */
export function toBlogInstant(value: string): string {
  const time = blogTime(value);
  return Number.isNaN(time) ? value : new Date(time).toISOString();
}
