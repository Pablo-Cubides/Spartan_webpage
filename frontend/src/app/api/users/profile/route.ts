import { NextResponse, NextRequest } from "next/server";
import { prisma } from "@/lib/server/prisma";
import { verifyIdToken } from "@/lib/server/firebaseAdmin";
import { UpdateUserProfileSchema } from "@/lib/validation/schemas";
import {
  withErrorHandler,
  AuthenticationError,
  NotFoundError,
  ValidationError,
  parseJsonBody,
} from "@/lib/api/error-handler";

const getHandler = async (request: NextRequest) => {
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

  const user = await prisma.user.findUnique({ where: { uid } });
  if (!user) {
    throw new NotFoundError("User");
  }

  return NextResponse.json({ user });
};

const putHandler = async (request: NextRequest) => {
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

  const body = await parseJsonBody(request, UpdateUserProfileSchema);

  console.log("[profile update] body received:", JSON.stringify(body));

  // El email no se cambia aquí (F1/S9): es el de la cuenta de Firebase y solo Firebase puede cambiarlo y verificarlo.
  // Si llega uno distinto del guardado, 400; si es el mismo (el formulario lo reenvía), se ignora.
  if (body.email !== undefined) {
    const current = await prisma.user.findUnique({
      where: { uid },
      select: { email: true },
    });
    if (!current) {
      throw new NotFoundError("User");
    }
    if (
      body.email.trim().toLowerCase() !==
      (current.email ?? "").trim().toLowerCase()
    ) {
      throw new ValidationError(
        "El email no se puede cambiar desde el perfil",
        { email: "EMAIL_CHANGE_NOT_ALLOWED" },
      );
    }
  }

  // Solo nombre y alias. avatar_id tampoco se acepta aquí: ningún cliente lo envía y admitía cualquier valor.
  const data: Record<string, string | undefined> = {};
  if (body.name !== undefined) data.name = body.name;
  if (body.alias !== undefined) data.alias = body.alias;

  console.log("[profile update] data to update:", JSON.stringify(data));

  const user = await prisma.user.update({
    where: { uid },
    data,
  });

  console.log("[profile update] user updated:", user.name, user.alias);

  return NextResponse.json({ user });
};

export const GET = withErrorHandler(getHandler);
export const PUT = withErrorHandler(putHandler);
