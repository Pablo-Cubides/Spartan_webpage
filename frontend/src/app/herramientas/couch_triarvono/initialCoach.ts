/**
 * Coach con el que se abre la página (F5/U12).
 * Los enlaces del blog llevan ?coach=cuerpo|estilo|mentalidad|productividad. Se abre esa especialidad solo si
 * la persona la tiene habilitada; con un valor desconocido, sin parámetro o sin esa especialidad, el coach general.
 */
export function pickInitialCoach(
  requested: string | null,
  available: string[],
): string | null {
  const wanted = requested?.trim().toLowerCase() || null;
  if (wanted && wanted !== "general" && available.includes(wanted)) {
    return wanted;
  }
  return available.includes("general") ? "general" : null;
}
