import crypto from "crypto";

export function verifyMercadopagoSignature(
  dataId: string,
  signature: string | null,
  requestId: string | null,
  secret: string,
): boolean {
  if (!dataId || !signature || !requestId || !secret) return false;
  const parts = Object.fromEntries(
    signature.split(",").map((part) => part.trim().split("=", 2)),
  );
  if (!parts.ts || !/^[a-fA-F0-9]{64}$/.test(parts.v1 || "")) return false;
  const manifest = `id:${dataId.toLowerCase()};request-id:${requestId};ts:${parts.ts};`;
  const expected = crypto
    .createHmac("sha256", secret)
    .update(manifest)
    .digest();
  return crypto.timingSafeEqual(expected, Buffer.from(parts.v1, "hex"));
}
