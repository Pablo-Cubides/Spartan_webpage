import { NextResponse, NextRequest } from "next/server";
import { prisma } from "@/lib/server/prisma";
import { verifyIdToken } from "@/lib/server/firebaseAdmin";
import { BuyCreditSchema } from "@/lib/validation/schemas";
import { getSiteBaseUrl } from "@/lib/server/site-url";
import {
  withErrorHandler,
  AuthenticationError,
  NotFoundError,
  parseJsonBody,
} from "@/lib/api/error-handler";

const handler = async (request: NextRequest) => {
  // Verify authentication
  const auth = request.headers.get("authorization") || "";
  if (!auth.startsWith("Bearer ")) {
    throw new AuthenticationError("Missing or invalid authorization header");
  }

  const idToken = auth.split("Bearer ")[1];
  let decoded;
  try {
    decoded = await verifyIdToken(idToken);
  } catch {
    throw new AuthenticationError("Invalid or expired token");
  }

  const uid = decoded.uid;

  // Parse and validate body
  const body = await parseJsonBody(request, BuyCreditSchema);
  const packageId = body.package_id;
  // Base fija del servidor (NEXT_PUBLIC_SITE_URL), no el Host de la petición ni las back_urls del cuerpo
  const origin = getSiteBaseUrl();
  const back_urls = {
    success: `${origin}/credits?status=success`,
    failure: `${origin}/credits?status=failure`,
    pending: `${origin}/credits?status=pending`,
  };

  // Fetch package
  const pack = await prisma.creditPackage.findUnique({
    where: { id: packageId },
  });
  if (!pack || !pack.is_active) {
    throw new NotFoundError("Credit package");
  }

  // Fetch user
  const user = await prisma.user.findUnique({ where: { uid } });
  if (!user) {
    throw new NotFoundError("User");
  }

  // Create purchase record (pending)
  const purchase = await prisma.purchase.create({
    data: {
      user_id: user.id,
      package_id: pack.id,
      amount_paid: pack.price,
      credits_received: pack.credits,
      payment_method: "mercadopago",
      status: "pending",
    },
  });

  // Create preference directly using server library
  const { createPreference } = await import("@/lib/server/mercadopago");

  const preferenceData = await createPreference(
    [{ title: pack.name, quantity: 1, unit_price: pack.price }],
    back_urls,
    String(purchase.id),
  );

  // payment_id es el id del PAGO de MercadoPago: lo escriben el webhook y la vuelta del comprador al confirmar.
  // Antes se guardaba aquí el id de la preferencia, que no es un pago (las compras antiguas pendientes lo conservan;
  // nada lo lee: la compra se localiza por external_reference = id de la compra).

  return NextResponse.json({ purchase, preference: preferenceData });
};

export const POST = withErrorHandler(handler);
