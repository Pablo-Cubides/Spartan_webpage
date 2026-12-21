/**
 * Limpieza de datos personales antes de escribir un registro (F3/A4). appendLog la aplica a todo lo que guarda, tanto
 * en el archivo como en el envío remoto, así que cubre también las llamadas futuras.
 *
 * - Claves de contenido del usuario (prompts, instrucciones, cuerpos, textos, mensajes del usuario, email, nombre,
 *   alias, uid, ids de usuario, tokens): el valor se sustituye por «[redacted]» (con su longitud si era texto).
 * - URL (las de las fotos son públicas para quien las conozca): solo se deja el host.
 * - Correos sueltos dentro de cualquier texto: «[email]». Textos largos: se cortan a 300 caracteres.
 * Se conservan fase, códigos, estados, contadores, modelo, locale y mensajes de error (sin URL ni correos).
 */
const SENSITIVE_KEY =
  /^(prompt|instruction|instructions|intent|body|text|content|userText|userMessage|input|email|e-?mail|name|alias|displayName|uid|userId|user_id|user|token|idToken|authorization|apiKey|api_key|sessionId|session_id|publicId|public_id|base64|imageData|data)$/i;
const URL_KEY = /(url|uri|href|src|image)$/i;
const URL_IN_TEXT = /\bhttps?:\/\/[^\s"'<>)]+/gi;
const EMAIL_IN_TEXT = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const MAX_TEXT = 300;
const MAX_DEPTH = 6;

function hostOnly(url: string): string {
  try {
    return `${new URL(url).origin}/[redacted]`;
  } catch {
    return "[redacted-url]";
  }
}

function scrubText(value: string): string {
  const scrubbed = value
    .replace(URL_IN_TEXT, (u) => hostOnly(u))
    .replace(EMAIL_IN_TEXT, "[email]");
  return scrubbed.length > MAX_TEXT
    ? `${scrubbed.slice(0, MAX_TEXT)}…[+${scrubbed.length - MAX_TEXT}]`
    : scrubbed;
}

function redactValue(key: string, value: unknown, depth: number): unknown {
  if (value === null || value === undefined) return value;
  if (SENSITIVE_KEY.test(key)) {
    return typeof value === "string"
      ? `[redacted:${value.length}]`
      : "[redacted]";
  }
  if (typeof value === "string") {
    return URL_KEY.test(key) && /^https?:\/\//i.test(value)
      ? hostOnly(value)
      : scrubText(value);
  }
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (depth >= MAX_DEPTH) return "[truncated]";
  if (Array.isArray(value))
    return value.slice(0, 20).map((item) => redactValue(key, item, depth + 1));
  if (value instanceof Error) return scrubText(value.message);
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>))
      out[k] = redactValue(k, v, depth + 1);
    return out;
  }
  return "[unsupported]";
}

export function redactLogEntry(
  entry: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(entry))
    out[key] = redactValue(key, value, 0);
  return out;
}
