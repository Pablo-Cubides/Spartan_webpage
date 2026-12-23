import { NextResponse } from "next/server";
import { prisma } from "@/lib/server/prisma";
import { verifyIdToken } from "@/lib/server/firebaseAdmin";
import { confirmMercadopagoReturn } from "@/lib/server/mercadopago-payments";
import { withDbUnavailable } from "@/lib/api/error-handler";

/**
 * Vuelta del comprador desde MercadoPago (/credits?status=success&payment_id=…). Confirma la compra con la misma
 * función que el webhook, consultando el pago en MercadoPago con el token del servidor; nada de lo que manda el
 * navegador decide el resultado salvo qué pago consultar. Idempotente: si el webhook ya la completó, responde igual.
 */
async function handlePOST(request: Request) {
  const authorization = request.headers.get("authorization") || "";
  if (!authorization.startsWith("Bearer "))
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  let uid: string;
  try {
    uid = (await verifyIdToken(authorization.slice(7))).uid;
  } catch {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const body = (await request.json().catch(() => null)) as {
    payment_id?: unknown;
    purchase_id?: unknown;
  } | null;
  const paymentId =
    typeof body?.payment_id === "string" || typeof body?.payment_id === "number"
      ? String(body.payment_id)
      : "";
  let purchaseId: number | undefined;
  if (body?.purchase_id !== undefined && body?.purchase_id !== null) {
    purchaseId = Number(body.purchase_id);
    if (!Number.isSafeInteger(purchaseId) || purchaseId <= 0)
      return NextResponse.json({ error: "invalid_purchase" }, { status: 400 });
  }

  const user = await prisma.user.findUnique({
    where: { uid },
    select: { id: true },
  });
  if (!user) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const result = await confirmMercadopagoReturn({
    paymentId,
    userId: user.id,
    purchaseId,
  });

  switch (result.outcome) {
    case "invalid_payment_id":
      return NextResponse.json(
        { error: "invalid_payment_id" },
        { status: 400 },
      );
    case "not_found":
      return NextResponse.json({ error: "not_found" }, { status: 404 });
    case "mismatch":
      return NextResponse.json({ error: "purchase_mismatch" }, { status: 409 });
    case "not_configured":
    case "mp_error":
      return NextResponse.json(
        { error: "mp_unavailable" },
        { status: 502, headers: { "Cache-Control": "no-store" } },
      );
  }

  const purchase = await prisma.purchase.findUniqueOrThrow({
    where: { id: result.purchaseId },
    select: {
      status: true,
      credits_received: true,
      user: { select: { credits: true } },
    },
  });
  return NextResponse.json(
    {
      status: purchase.status,
      credits: purchase.user.credits,
      credits_received: purchase.credits_received,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

// BD no disponible (modo degradado): 503 con Retry-After, sin caché
export const POST = withDbUnavailable(handlePOST);
