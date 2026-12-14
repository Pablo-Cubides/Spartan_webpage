import { NextResponse } from "next/server";
import { prisma } from "@/lib/server/prisma";
import { verifyIdToken } from "@/lib/server/firebaseAdmin";

export async function GET(request: Request) {
  const authorization = request.headers.get("authorization") || "";
  if (!authorization.startsWith("Bearer "))
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  let uid: string;
  try {
    uid = (await verifyIdToken(authorization.slice(7))).uid;
  } catch {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const id = Number(new URL(request.url).searchParams.get("purchase_id"));
  if (!Number.isSafeInteger(id) || id <= 0)
    return NextResponse.json({ error: "invalid_purchase" }, { status: 400 });
  const purchase = await prisma.purchase.findFirst({
    where: { id, user: { uid } },
    select: {
      status: true,
      credits_received: true,
      user: { select: { credits: true } },
    },
  });
  if (!purchase)
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  return NextResponse.json(
    {
      status: purchase.status,
      credits: purchase.user.credits,
      credits_received: purchase.credits_received,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
