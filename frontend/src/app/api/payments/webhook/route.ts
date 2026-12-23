import { NextResponse } from "next/server";
import { prisma } from "@/lib/server/prisma";
import { verifyMercadopagoSignature } from "@/lib/server/mercadopago-signature";
import { reversePurchaseCredits } from "@/lib/server/credits";
import {
  completeApprovedPurchase,
  fetchMercadopagoPayment,
  paymentStatus,
  sendPurchaseConfirmationEmail,
} from "@/lib/server/mercadopago-payments";
import { dbUnavailableResponse } from "@/lib/api/error-handler";
import { isDbDown } from "@/lib/server/db-availability";

/**
 * Verify MercadoPago webhook signature
 * MercadoPago sends X-Signature and X-Request-Id headers
 * We verify by reconstructing the hash with our secret
 */
export async function POST(request: Request) {
  try {
    // Verify webhook signature
    const xSignature = request.headers.get("x-signature");
    const xRequestId = request.headers.get("x-request-id");
    const mpWebhookSecret = process.env.MERCADOPAGO_WEBHOOK_SECRET;

    if (!mpWebhookSecret) {
      console.error("[Webhook] MERCADOPAGO_WEBHOOK_SECRET not configured");
      return NextResponse.json(
        { error: "webhook_not_configured" },
        { status: 500 },
      );
    }

    if (!xSignature || !xRequestId) {
      console.warn("[Webhook] Missing signature headers");
      return NextResponse.json({ error: "missing_signature" }, { status: 401 });
    }

    const isValid = verifyMercadopagoSignature(
      new URL(request.url).searchParams.get("data.id") || "",
      xSignature,
      xRequestId,
      mpWebhookSecret,
    );

    if (!isValid) {
      console.warn("[Webhook] Invalid MercadoPago signature");
      return NextResponse.json({ error: "invalid_signature" }, { status: 403 });
    }

    const body = await request.json();

    // MercadoPago webhook: validate by fetching payment resource using access token
    const data = body?.data || body?.resource || body;
    const paymentId = data?.id || data?.payment_id || body?.id;
    if (!paymentId) {
      return NextResponse.json(
        { error: "missing_payment_id" },
        { status: 400 },
      );
    }
    if (
      String(paymentId).toLowerCase() !==
      new URL(request.url).searchParams.get("data.id")?.toLowerCase()
    ) {
      return NextResponse.json(
        { error: "payment_id_mismatch" },
        { status: 400 },
      );
    }

    // Fetch payment details from MercadoPago to verify status (misma consulta que la vuelta del comprador)
    const fetched = await fetchMercadopagoPayment(String(paymentId));
    if (!fetched.ok) {
      return fetched.reason === "not_configured"
        ? NextResponse.json(
            { error: "mp_token_not_configured" },
            { status: 500 },
          )
        : NextResponse.json(
            { error: "mp_verify_error", details: fetched.details },
            { status: 502 },
          );
    }
    const mpData = fetched.payment;

    const status = paymentStatus(mpData);
    const externalReference = mpData.external_reference;

    let purchase = null;
    if (externalReference) {
      purchase = await prisma.purchase.findUnique({
        where: { id: Number(externalReference) },
        include: { user: true, package: true },
      });
    }

    // Fallback: try to find by payment_id if external_reference didn't work
    if (!purchase) {
      purchase = await prisma.purchase.findFirst({
        where: { payment_id: String(paymentId) },
        include: { user: true, package: true },
      });
    }
    if (!purchase)
      return NextResponse.json(
        { error: "purchase_not_found" },
        { status: 500 },
      );
    if (purchase.payment_method !== "mercadopago")
      return NextResponse.json({ error: "purchase_mismatch" }, { status: 400 });

    let newlyCompleted = false;
    if (status === "approved") {
      // Misma función que la vuelta del comprador (/api/credits/confirm): una sola acreditación aunque lleguen a la vez
      const result = await completeApprovedPurchase(
        purchase,
        mpData,
        String(paymentId),
      );
      if (result === "mismatch") {
        return NextResponse.json(
          { error: "purchase_mismatch" },
          { status: 400 },
        );
      }
      newlyCompleted = result;
    } else if (status === "pending") {
      if (purchase) {
        await prisma.purchase.updateMany({
          where: { id: purchase.id, status: "pending" },
          data: { status: "pending", payment_id: String(paymentId) },
        });
      }
    } else if (status === "refunded" || status === "charged_back") {
      // D6: a full refund or a chargeback takes back this purchase's credits once,
      // never below zero, and leaves a CreditUsage record (see reversePurchaseCredits).
      // Partial refunds keep status "approved" in MercadoPago and are not reversed here.
      const reversal = await reversePurchaseCredits(
        purchase.id,
        status,
        String(paymentId),
      );
      if (reversal.reversed && reversal.shortfall > 0) {
        console.warn(
          `[Webhook] Purchase ${purchase.id} ${status}: ${reversal.shortfall} credit(s) already spent, flagged in CreditUsage`,
        );
      }
    } else if (status === "rejected" || status === "cancelled") {
      if (purchase) {
        await prisma.purchase.updateMany({
          where: { id: purchase.id, status: "pending" },
          data: { status: "failed", payment_id: String(paymentId) },
        });
      }
    }

    // Send confirmation email for approved purchases
    if (newlyCompleted) {
      await sendPurchaseConfirmationEmail(purchase.id, "Webhook");
    }

    return NextResponse.json({ ok: true, mp_status: status });
  } catch (err: unknown) {
    console.error(
      "[Webhook] Processing failed:",
      err instanceof Error ? err.message : "unknown error",
    );
    // BD no disponible: 503 con Retry-After; cualquier 5xx hace que el proveedor reintente la notificación
    if (isDbDown(err)) return dbUnavailableResponse(err);
    return NextResponse.json({ error: "webhook_error" }, { status: 500 });
  }
}
