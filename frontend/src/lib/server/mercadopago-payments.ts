import { prisma } from "@/lib/server/prisma";
import sendTemplateEmail, {
  describeEmailError,
  purchaseTemplateId,
} from "@/lib/server/email";
import { MERCADOPAGO_CURRENCY } from "@/lib/server/mercadopago";

/**
 * Confirmación de compras de MercadoPago, compartida por el webhook (/api/payments/webhook) y la vuelta del
 * comprador (/api/credits/confirm). Las dos acreditan con completeApprovedPurchase: una sola transacción que
 * reclama la compra con un updateMany condicionado al estado, así que aunque lleguen a la vez se acredita una vez.
 */

/** Campos del pago de /v1/payments/{id} que usamos. Todo lo que decide sale de aquí, nunca de la URL del comprador. */
export type MercadopagoPayment = {
  id?: number | string;
  status?: string;
  payment_status?: string;
  status_detail?: string;
  external_reference?: string | null;
  currency_id?: string;
  transaction_amount?: number | string;
};

export type FetchPaymentResult =
  | { ok: true; payment: MercadopagoPayment }
  | {
      ok: false;
      reason: "not_configured" | "not_found" | "mp_error";
      details?: unknown;
    };

/** Consulta el pago en MercadoPago con el token del servidor. */
export async function fetchMercadopagoPayment(
  paymentId: string,
): Promise<FetchPaymentResult> {
  const mpToken = process.env.MERCADOPAGO_ACCESS_TOKEN;
  if (!mpToken) return { ok: false, reason: "not_configured" };
  const res = await fetch(
    `https://api.mercadopago.com/v1/payments/${encodeURIComponent(paymentId)}`,
    { headers: { Authorization: `Bearer ${mpToken}` }, cache: "no-store" },
  );
  const data = await res.json().catch(() => null);
  if (res.status === 404)
    return { ok: false, reason: "not_found", details: data };
  if (!res.ok || !data) return { ok: false, reason: "mp_error", details: data };
  return { ok: true, payment: data as MercadopagoPayment };
}

export function paymentStatus(payment: MercadopagoPayment): string | undefined {
  return payment.status || payment.payment_status || payment.status_detail;
}

type PurchaseForCompletion = {
  id: number;
  user_id: number | null;
  payment_method: string | null;
  amount_paid: number;
  credits_received: number;
  status: string;
};

/**
 * Acredita una compra con un pago APROBADO. Comprueba método, moneda y monto contra la compra; después reclama la
 * compra (pending/failed → completed) y suma los créditos en la misma transacción.
 * - "mismatch": el pago no corresponde a la compra (no se toca nada).
 * - true: esta llamada la completó.  false: ya estaba completada (por el webhook o por otra vuelta).
 */
export async function completeApprovedPurchase(
  purchase: PurchaseForCompletion,
  payment: MercadopagoPayment,
  paymentId: string,
): Promise<boolean | "mismatch"> {
  if (purchase.status === "completed") return false;
  if (
    purchase.payment_method !== "mercadopago" ||
    payment.currency_id !== MERCADOPAGO_CURRENCY ||
    Number(payment.transaction_amount) !== purchase.amount_paid
  ) {
    return "mismatch";
  }
  return prisma.$transaction(async (tx) => {
    const claimed = await tx.purchase.updateMany({
      where: { id: purchase.id, status: { in: ["pending", "failed"] } },
      data: {
        status: "completed",
        completed_at: new Date(),
        payment_id: String(paymentId),
      },
    });
    if (claimed.count !== 1) return false;
    if (purchase.user_id && purchase.credits_received > 0) {
      await tx.user.update({
        where: { id: purchase.user_id },
        data: { credits: { increment: purchase.credits_received } },
      });
    }
    return true;
  });
}

/** Correo de compra confirmada. Un fallo del correo nunca deshace la compra. Sin la dirección en los registros (L1). */
export async function sendPurchaseConfirmationEmail(
  purchaseId: number,
  source: string,
): Promise<void> {
  const purchase = await prisma.purchase.findUnique({
    where: { id: purchaseId },
    include: { user: true, package: true },
  });
  if (!purchase?.user?.email) return;
  const templateId = purchaseTemplateId(source);
  if (templateId === null) return;
  try {
    await sendTemplateEmail(purchase.user.email, templateId, {
      NAME: purchase.user.name || "Triarvon",
      PACKAGE_NAME: purchase.package?.name || "Paquete de Créditos",
      CREDITS: String(purchase.credits_received),
      AMOUNT: String(purchase.amount_paid),
    });
    console.log(
      `[${source}] Purchase confirmation email sent for purchase`,
      purchase.id,
    );
  } catch (emailErr) {
    console.error(
      `[${source}] Failed to send email for purchase`,
      purchase.id,
      describeEmailError(emailErr),
    );
  }
}

export type ReturnConfirmation =
  | { outcome: "completed" | "already_completed"; purchaseId: number }
  | { outcome: "not_approved"; purchaseId: number; mpStatus?: string }
  | { outcome: "invalid_payment_id" | "not_found" | "mismatch" }
  | { outcome: "mp_error" | "not_configured" };

/**
 * Vuelta del comprador a /credits?status=success&payment_id=…: confirma la compra sin esperar al webhook (MercadoPago
 * no envía webhooks de pagos de prueba y puede retrasarlos). Solo completa si, según MercadoPago:
 * el pago está approved, su external_reference es una compra de MercadoPago del usuario con sesión (y la que dice el
 * cliente, si la manda), y el monto y la moneda coinciden. Un pago pending o rejected no cambia nada: de esos estados
 * se ocupa el webhook.
 */
export async function confirmMercadopagoReturn(params: {
  paymentId: string;
  userId: number;
  purchaseId?: number;
}): Promise<ReturnConfirmation> {
  const { paymentId, userId, purchaseId } = params;
  if (!/^\d{1,20}$/.test(paymentId)) return { outcome: "invalid_payment_id" };

  const fetched = await fetchMercadopagoPayment(paymentId);
  if (!fetched.ok) return { outcome: fetched.reason };
  const payment = fetched.payment;

  const reference = Number(payment.external_reference);
  if (!Number.isSafeInteger(reference) || reference <= 0)
    return { outcome: "not_found" };
  if (purchaseId !== undefined && purchaseId !== reference)
    return { outcome: "mismatch" };

  const purchase = await prisma.purchase.findFirst({
    where: { id: reference, user_id: userId, payment_method: "mercadopago" },
  });
  // Un pago de otro usuario o de otra compra responde igual que uno inexistente
  if (!purchase) return { outcome: "not_found" };

  const status = paymentStatus(payment);
  if (status !== "approved")
    return {
      outcome: "not_approved",
      purchaseId: purchase.id,
      mpStatus: status,
    };

  const result = await completeApprovedPurchase(purchase, payment, paymentId);
  if (result === "mismatch") return { outcome: "mismatch" };
  if (result) await sendPurchaseConfirmationEmail(purchase.id, "Return");
  return {
    outcome: result ? "completed" : "already_completed",
    purchaseId: purchase.id,
  };
}
