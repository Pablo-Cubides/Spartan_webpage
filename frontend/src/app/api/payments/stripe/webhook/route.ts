import { NextResponse } from "next/server";
import { prisma } from "@/lib/server/prisma";
import {
  stripe,
  verifyWebhookSignature,
  copToUsdCents,
} from "@/lib/server/stripe";
import sendTemplateEmail, {
  describeEmailError,
  purchaseTemplateId,
} from "@/lib/server/email";
import type Stripe from "stripe";
import { dbUnavailableResponse } from "@/lib/api/error-handler";
import { isDbDown } from "@/lib/server/db-availability";

export async function POST(request: Request) {
  try {
    const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

    if (!stripe) {
      console.error("[Stripe Webhook] Stripe not configured");
      return NextResponse.json(
        { error: "stripe_not_configured" },
        { status: 500 },
      );
    }

    // Get raw body for signature verification
    const body = await request.text();
    const signature = request.headers.get("stripe-signature");

    if (!webhookSecret) {
      console.error("[Stripe Webhook] Missing STRIPE_WEBHOOK_SECRET");
      return NextResponse.json(
        { error: "webhook_not_configured" },
        { status: 500 },
      );
    }

    if (!signature) {
      console.warn("[Stripe Webhook] Missing signature header");
      return NextResponse.json({ error: "missing_signature" }, { status: 401 });
    }

    const event = verifyWebhookSignature(body, signature, webhookSecret);
    if (!event) {
      console.warn("[Stripe Webhook] Invalid signature");
      return NextResponse.json({ error: "invalid_signature" }, { status: 403 });
    }

    // Handle the event
    switch (event.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded": {
        const session = event.data.object as Stripe.Checkout.Session;
        if (session.payment_status !== "paid") break;

        console.log("[Stripe Webhook] Checkout session completed:", session.id);

        // Get metadata
        const purchaseId = session.metadata?.purchase_id;
        const credits = session.metadata?.credits;

        if (!purchaseId) {
          console.error("[Stripe Webhook] No purchase_id in metadata");
          return NextResponse.json(
            { error: "missing_purchase_id" },
            { status: 400 },
          );
        }

        // Find the purchase
        const purchase = await prisma.purchase.findUnique({
          where: { id: Number(purchaseId) },
          include: { user: true },
        });

        if (!purchase) {
          console.error("[Stripe Webhook] Purchase not found:", purchaseId);
          return NextResponse.json(
            { error: "purchase_not_found" },
            { status: 404 },
          );
        }

        // Only process if not already completed
        const expectedAmount = session.metadata?.amount_cents
          ? Number(session.metadata.amount_cents)
          : copToUsdCents(purchase.amount_paid);
        const legacySessionIsBound =
          !!session.metadata?.amount_cents ||
          purchase.payment_id === session.id;
        if (
          purchase.payment_method !== "stripe" ||
          (purchase.payment_id && purchase.payment_id !== session.id) ||
          !legacySessionIsBound ||
          session.currency !== "usd" ||
          !Number.isSafeInteger(expectedAmount) ||
          session.amount_total !== expectedAmount
        ) {
          return NextResponse.json(
            { error: "purchase_mismatch" },
            { status: 400 },
          );
        }
        const completed = await prisma.$transaction(async (tx) => {
          // Update purchase status
          const claimed = await tx.purchase.updateMany({
            where: { id: purchase.id, status: "pending" },
            data: {
              status: "completed",
              completed_at: new Date(),
              payment_id: session.id,
            },
          });
          if (claimed.count !== 1) return false;

          // Add credits to user
          if (purchase.user_id && purchase.credits_received > 0) {
            await tx.user.update({
              where: { id: purchase.user_id },
              data: { credits: { increment: purchase.credits_received } },
            });
            console.log(
              `[Stripe Webhook] Added ${purchase.credits_received} credits to user ${purchase.user_id}`,
            );
          }
          return true;
        });

        // Send confirmation email
        const templateId =
          completed && purchase.user?.email
            ? purchaseTemplateId("Stripe Webhook")
            : null;
        if (templateId !== null && purchase.user?.email) {
          try {
            await sendTemplateEmail(purchase.user.email, templateId, {
              name: purchase.user.name || "Usuario",
              amount: purchase.amount_paid,
              credits: credits || String(purchase.credits_received),
            });
          } catch (emailErr) {
            console.error(
              "[Stripe Webhook] Failed to send email for purchase",
              purchase.id,
              describeEmailError(emailErr),
            );
            // Don't fail the webhook for email errors
          }
        }

        break;
      }

      case "checkout.session.expired":
      case "checkout.session.async_payment_failed": {
        const session = event.data.object as Stripe.Checkout.Session;
        await prisma.purchase.updateMany({
          where: {
            payment_id: session.id,
            payment_method: "stripe",
            status: "pending",
          },
          data: { status: "failed" },
        });
        break;
      }

      default:
        console.log("[Stripe Webhook] Unhandled event type:", event.type);
    }

    return NextResponse.json({ received: true });
  } catch (err: unknown) {
    console.error("[Stripe Webhook] Error:", err);
    // BD no disponible: 503 con Retry-After; cualquier 5xx hace que el proveedor reintente la notificación
    if (isDbDown(err)) return dbUnavailableResponse(err);
    return NextResponse.json({ error: "webhook_error" }, { status: 500 });
  }
}
