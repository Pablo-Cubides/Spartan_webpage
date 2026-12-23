import { BREVO_CONFIG } from "@/lib/brevo/config";

// Correos sueltos en un texto (respuesta de Brevo, mensaje de error): nunca deben llegar a los registros.
const EMAIL_IN_TEXT = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const MAX_ERROR_TEXT = 300;

/** Texto de un error de envío apto para los registros: sin direcciones de correo y acotado. */
export function describeEmailError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(EMAIL_IN_TEXT, "[email]").slice(0, MAX_ERROR_TEXT);
}

/**
 * Plantilla de Brevo del correo de compra (BREVO_TEMPLATE_PURCHASE). Sin ella no hay plantilla por
 * defecto: devuelve null y lo avisa en los registros, y quien llama no envía nada.
 */
export function purchaseTemplateId(source: string): number | null {
  const raw = process.env.BREVO_TEMPLATE_PURCHASE?.trim();
  const id = raw ? Number(raw) : NaN;
  if (Number.isInteger(id) && id > 0) return id;
  console.warn(
    `[${source}] BREVO_TEMPLATE_PURCHASE no está configurada: no se envía el correo de compra`,
  );
  return null;
}

export async function sendTemplateEmail(
  to: string,
  templateId: number,
  params: Record<string, unknown>,
) {
  // Se lee en cada envío (no al importar el módulo), igual que el resto de variables de pagos.
  const BREVO_API_KEY = process.env.BREVO_API_KEY;
  if (!BREVO_API_KEY) throw new Error("BREVO_API_KEY not configured");

  const payload = {
    sender: { name: "Triarvon", email: BREVO_CONFIG.sender.email },
    to: [{ email: to }],
    templateId,
    params,
  };

  const res = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "api-key": BREVO_API_KEY,
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    // El cuerpo de Brevo puede repetir la dirección del destinatario: se limpia antes de ponerlo en el error.
    const text = (await res.text())
      .replace(EMAIL_IN_TEXT, "[email]")
      .slice(0, MAX_ERROR_TEXT);
    throw new Error(`Brevo send failed: ${res.status} ${text}`);
  }
  return res.json();
}

export default sendTemplateEmail;
