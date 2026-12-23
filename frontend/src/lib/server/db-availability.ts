/**
 * ¿Está la BD disponible? (modo degradado sin BD, 23-dic-2026: Supabase corta el tráfico hasta el 18-ene-2027).
 *
 * - `isDbUnavailableError(error)`: distingue «la BD no responde» (conexión rechazada o agotada, pooler que corta,
 *   cuota, circuito abierto) de un error de la consulta (restricción única, registro inexistente, validación).
 * - Circuito: tras un fallo de BD, las consultas fallan al instante durante `DB_CIRCUIT_OPEN_MS`, sin volver a esperar
 *   el tiempo de conexión. Así el build y las rutas no se cuelgan consulta tras consulta. Es por proceso (cada función
 *   de Vercel o cada worker del build tiene el suyo).
 * - `dbUnavailableBody()` / `DB_RETRY_AFTER_SECONDS`: lo que responden las API (503 + Retry-After, sin caché).
 */

/** Tiempo máximo para abrir una conexión (antes 10 s). */
export const DB_CONNECT_TIMEOUT_MS = 5000;
/** Tras un fallo de BD, cuánto tiempo se responde «no disponible» sin intentarlo. */
export const DB_CIRCUIT_OPEN_MS = 30_000;
/** Retry-After de las respuestas 503. */
export const DB_RETRY_AFTER_SECONDS = 60;

export const DB_UNAVAILABLE_MESSAGE =
  "El servicio no está disponible temporalmente. Vuelve a intentarlo en unos minutos.";

export class DbUnavailableError extends Error {
  constructor(message = "Database unavailable", options?: { cause?: unknown }) {
    super(message, options);
    this.name = "DbUnavailableError";
  }
}

const NETWORK_CODES = new Set([
  "ECONNREFUSED",
  "ECONNRESET",
  "ETIMEDOUT",
  "ENOTFOUND",
  "EAI_AGAIN",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "EPIPE",
]);

const UNAVAILABLE_MESSAGE =
  /timeout exceeded when trying to connect|connection terminated|can't reach database|cannot reach database|database server|connection refused|getaddrinfo|too many (clients|connections)|tenant or user not found|exceeded.*quota|quota.*exceeded|egress|restricted|server closed the connection|the database system is (starting up|shutting down)|connection pool timeout|timed out fetching a new connection/i;

function codeOf(error: object): string | undefined {
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" ? code : undefined;
}

function nameOf(error: object): string {
  const name = (error as { name?: unknown }).name;
  return typeof name === "string" ? name : "";
}

function isQueryError(error: object): boolean {
  const name = nameOf(error);
  const code = codeOf(error);
  // Errores de la consulta en sí: la BD respondió (únicos, no encontrado, validación de Prisma)
  if (name === "PrismaClientValidationError") return true;
  // P2xxx son de la consulta, salvo P2024 (tiempo agotado esperando una conexión del pool: la BD no responde)
  if (
    name === "PrismaClientKnownRequestError" &&
    code?.startsWith("P2") &&
    code !== "P2024"
  )
    return true;
  return false;
}

function isUnavailableOne(error: object): boolean {
  if (error instanceof DbUnavailableError) return true;
  if (isQueryError(error)) return false;
  const name = nameOf(error);
  const code = codeOf(error);
  if (
    name === "PrismaClientInitializationError" ||
    name === "PrismaClientRustPanicError"
  )
    return true;
  if (code) {
    if (NETWORK_CODES.has(code)) return true;
    // Prisma: P1001 no se alcanza, P1002 tiempo agotado, P1008 operación agotada, P1017 el servidor cerró
    if (/^P10(01|02|08|17)$/.test(code)) return true;
    // SQLSTATE: 08 conexión, 53 recursos (53300 demasiadas conexiones), 57P0x apagado, XX000 (pooler de Supabase)
    if (/^(08...|53...|57P0.|XX000)$/.test(code)) return true;
  }
  const message = (error as { message?: unknown }).message;
  return typeof message === "string" && UNAVAILABLE_MESSAGE.test(message);
}

/** true si el error (o alguno de sus `cause`) es «la BD no está disponible», no un error de la consulta. */
export function isDbUnavailableError(error: unknown): boolean {
  let current: unknown = error;
  for (
    let depth = 0;
    depth < 6 && current && typeof current === "object";
    depth++
  ) {
    if (isQueryError(current)) return false;
    if (isUnavailableOne(current)) return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

let circuitOpenUntil = 0;

/** Lanza DbUnavailableError sin consultar si hubo un fallo de BD hace menos de DB_CIRCUIT_OPEN_MS. */
export function assertDbCircuitClosed(now: number = Date.now()): void {
  if (now < circuitOpenUntil) {
    throw new DbUnavailableError(
      "Database unavailable (circuit open after a recent failure)",
    );
  }
}

/**
 * Para el guardián de Prisma (lib/server/prisma.ts): si el error es de BD no disponible, abre el circuito y devuelve
 * un DbUnavailableError (con el original en `cause`); si es un error de la consulta, lo devuelve tal cual.
 */
export function toDbError(error: unknown, now: number = Date.now()): unknown {
  if (error instanceof DbUnavailableError) return error;
  if (!isDbUnavailableError(error)) return error;
  circuitOpenUntil = now + DB_CIRCUIT_OPEN_MS;
  const detail = error instanceof Error ? error.message : String(error);
  return new DbUnavailableError(`Database unavailable: ${detail}`, {
    cause: error,
  });
}

/**
 * true si el error (o un `cause`) es un DbUnavailableError, es decir, si salió del guardián de Prisma. Es lo que miran
 * las API y el blog: no se aplica la clasificación por mensaje a errores de otros servicios (p. ej. la cuota de Gemini).
 */
export function isDbDown(error: unknown): boolean {
  let current: unknown = error;
  for (
    let depth = 0;
    depth < 6 && current && typeof current === "object";
    depth++
  ) {
    if (current instanceof DbUnavailableError) return true;
    if ((current as { name?: unknown }).name === "DbUnavailableError")
      return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

/** Solo para pruebas. */
export function resetDbCircuit(): void {
  circuitOpenUntil = 0;
}

/** Cuerpo y cabeceras de la respuesta 503 de las API cuando la BD no está. */
export function dbUnavailableBody() {
  return {
    error: "SERVICE_UNAVAILABLE",
    message: DB_UNAVAILABLE_MESSAGE,
    statusCode: 503,
    timestamp: new Date().toISOString(),
  };
}

export const DB_UNAVAILABLE_HEADERS = {
  "Retry-After": String(DB_RETRY_AFTER_SECONDS),
  "Cache-Control": "no-store",
} as const;

/** true durante `next build` (Next fija NEXT_PHASE). */
export function isBuildPhase(): boolean {
  return process.env.NEXT_PHASE === "phase-production-build";
}
