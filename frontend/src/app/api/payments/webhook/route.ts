import { NextResponse } from "next/server";
import { prisma } from "@/lib/server/prisma";
import sendTemplateEmail, { describeEmailError } from "@/lib/server/email";
import { verifyMercadopagoSignature } from "@/lib/server/mercadopago-signature";
import { reversePurchaseCredits } from "@/lib/server/credits";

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

    const mpToken = process.env.MERCADOPAGO_ACCESS_TOKEN;
    if (!mpToken)
      return NextResponse.json(
        { error: "mp_token_not_configured" },
        { status: 500 },
      );

    // Fetch payment details from MercadoPago to verify status
    const mpRes = await fetch(
      `https://api.mercadopago.com/v1/payments/${paymentId}`,
      {
        headers: { Authorization: `Bearer ${mpToken}` },
      },
    );
    const mpData = await mpRes.json();
    if (!mpRes.ok) {
      return NextResponse.json(
        { error: "mp_verify_error", details: mpData },
        { status: 502 },
      );
    }

    const status =
      mpData.status || mpData.payment_status || mpData.status_detail;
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
      if (purchase && purchase.status !== "completed") {
        if (
          purchase.payment_method !== "mercadopago" ||
          mpData.currency_id !== "COP" ||
          Number(mpData.transaction_amount) !== purchase.amount_paid
        ) {
          return NextResponse.json(
            { error: "purchase_mismatch" },
            { status: 400 },
          );
        }
        const currentPurchase = purchase;
        newlyCompleted = await prisma.$transaction(async (tx) => {
          // Update purchase status
          const claimed = await tx.purchase.updateMany({
            where: {
              id: currentPurchase.id,
              status: { in: ["pending", "failed"] },
            },
            data: {
              status: "completed",
              completed_at: new Date(),
              payment_id: String(paymentId),
            },
          });
          if (claimed.count !== 1) return false;

          // Add credits to user
          if (currentPurchase.user_id && currentPurchase.credits_received > 0) {
            await tx.user.update({
              where: { id: currentPurchase.user_id },
              data: {
                credits: { increment: currentPurchase.credits_received },
              },
            });
          }
          return true;
        });
      }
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

    // Reload purchase to get latest data for email
    if (purchase) {
      purchase = await prisma.purchase.findUnique({
        where: { id: purchase.id },
        include: { user: true, package: true },
      });
    }

    // Send confirmation email for approved purchases
    if (newlyCompleted && purchase && purchase.user?.email) {
      try {
        const templateId = Number(process.env.BREVO_TEMPLATE_PURCHASE) || 2;
        await sendTemplateEmail(purchase.user.email, templateId, {
          NAME: purchase.user.name || "Triarvon",
          PACKAGE_NAME: purchase.package?.name || "Paquete de Créditos",
          CREDITS: String(purchase.credits_received),
          AMOUNT: String(purchase.amount_paid),
        });
        // Sin la dirección del comprador en los registros (L1): basta el id de la compra.
        console.log(
          "[Webhook] Purchase confirmation email sent for purchase",
          purchase.id,
        );
      } catch (emailErr) {
        console.error(
          "[Webhook] Failed to send email for purchase",
          purchase.id,
          describeEmailError(emailErr),
        );
        // Don't fail the webhook for email errors
      }
    }

    return NextResponse.json({ ok: true, mp_status: status });
  } catch (err: unknown) {
    console.error(
      "[Webhook] Processing failed:",
      err instanceof Error ? err.message : "unknown error",
    );
    return NextResponse.json({ error: "webhook_error" }, { status: 500 });
  }
}
