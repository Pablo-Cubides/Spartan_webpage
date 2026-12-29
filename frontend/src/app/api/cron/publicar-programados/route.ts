import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { runPublishCron } from "@/lib/blog/cron-publicacion";

/**
 * Cron diario de Vercel (vercel.json, «5 13 * * *»; en Vercel Hobby, en cualquier minuto entre 13:00 y 13:59 UTC): revalida las páginas de
 * los artículos que pasaron a ser públicos en las últimas 26 h (lib/blog/cron-publicacion.ts). Si no hay ninguno, no
 * hace nada. Vercel envía `Authorization: Bearer <CRON_SECRET>`; sin CRON_SECRET configurado, no hace nada (500).
 */
export const dynamic = "force-dynamic";

function authorized(header: string | null, secret: string): boolean {
  const expected = Buffer.from(`Bearer ${secret}`);
  const given = Buffer.from(header ?? "");
  return (
    given.length === expected.length && crypto.timingSafeEqual(given, expected)
  );
}

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return NextResponse.json(
      { error: "CRON_SECRET_NOT_CONFIGURED" },
      { status: 500 },
    );
  }
  if (!authorized(req.headers.get("authorization"), secret)) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }
  const result = runPublishCron();
  console.log(
    `[cron publicar-programados] published=${result.published.length} revalidated=${result.revalidated.length}`,
  );
  return NextResponse.json(result);
}
