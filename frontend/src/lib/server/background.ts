import { after } from "next/server";

/**
 * Trabajo después de responder (F1/S14). Dentro de una petición usa after() de next/server: Vercel mantiene viva la
 * función hasta que la tarea acaba, sin retrasar la respuesta. Una promesa suelta, sin after(), se puede cortar al
 * responder. after() solo existe dentro de una petición; fuera (pruebas, scripts) la tarea se ejecuta directamente.
 */
export function runAfterResponse(
  task: () => Promise<unknown>,
  label: string,
): void {
  const safeTask = () =>
    task().catch((error) => {
      console.error(
        `[background:${label}]`,
        error instanceof Error ? error.message : error,
      );
    });
  try {
    after(safeTask);
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.includes("outside a request scope")
    ) {
      void safeTask();
      return;
    }
    throw error;
  }
}
