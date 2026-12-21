import { NextRequest, NextResponse } from "next/server";
import { createSessionCookie } from "@/lib/server/firebaseAdmin";
import {
  SESSION_COOKIE_MAX_AGE_MS,
  SESSION_COOKIE_NAME,
} from "@/lib/server/adminSession";

// POST: crea una session cookie de Firebase a partir del idToken (F1/S7).
// Antes se guardaba el idToken crudo en la cookie; ahora la cookie solo la puede emitir y verificar el servidor.
export async function POST(request: NextRequest) {
  let idToken: unknown;
  try {
    ({ idToken } = await request.json());
  } catch {
    idToken = undefined;
  }
  if (!idToken || typeof idToken !== "string") {
    return NextResponse.json({ error: "Missing ID token" }, { status: 400 });
  }

  let sessionCookie: string;
  try {
    // createSessionCookie verifica el idToken con el Admin SDK
    sessionCookie = await createSessionCookie(idToken, SESSION_COOKIE_MAX_AGE_MS);
  } catch (error) {
    console.error(
      "Session creation error:",
      error instanceof Error ? error.message : "error desconocido",
    );
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const response = NextResponse.json({ status: "success" });
  response.cookies.set(SESSION_COOKIE_NAME, sessionCookie, {
    maxAge: SESSION_COOKIE_MAX_AGE_MS / 1000,
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    sameSite: "strict",
  });
  return response;
}

// DELETE: Clear session cookie
export async function DELETE() {
  const response = NextResponse.json({ status: "success" });
  response.cookies.delete(SESSION_COOKIE_NAME);
  return response;
}
