// Correos sueltos en un texto (respuesta de Brevo, mensaje de error): nunca deben llegar a los registros.
const EMAIL_IN_TEXT = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const MAX_ERROR_TEXT = 300;

/** Texto de un error de envío apto para los registros: sin direcciones de correo y acotado. */
export function describeEmailError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(EMAIL_IN_TEXT, "[email]").slice(0, MAX_ERROR_TEXT);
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
