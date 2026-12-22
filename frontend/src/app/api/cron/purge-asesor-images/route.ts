import crypto from "node:crypto";
import { NextResponse } from "next/server";
import {
  getCloudinaryAdmin,
  purgeExpiredPhotos,
  RETENTION_HOURS,
} from "@/lib/asesor-estilo/photoRetention";

/**
 * Cron diario de Vercel (vercel.json): borra las fotos de los asesores de más de RETENTION_HOURS (F3/A3).
 * Vercel envía `Authorization: Bearer <CRON_SECRET>`. Sin CRON_SECRET configurado, la ruta no hace nada (500).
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
  const cld = await getCloudinaryAdmin();
  if (!cld) {
    return NextResponse.json({ skipped: "CLOUDINARY_NOT_CONFIGURED" });
  }
  const result = await purgeExpiredPhotos(cld);
  console.log(
    `[cron purge-asesor-images] scanned=${result.scanned} deleted=${result.deleted} failed=${result.failed}`,
  );
  return NextResponse.json(
    { retentionHours: RETENTION_HOURS, ...result },
    { status: result.failed ? 207 : 200 },
  );
}
