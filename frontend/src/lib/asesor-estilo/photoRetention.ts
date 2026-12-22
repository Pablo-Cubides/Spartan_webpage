import crypto from "node:crypto";

/**
 * Retención de las fotos de los asesores (F3/A3, fase 1). Plazo aprobado por el dueño: 24 horas.
 *
 * - Cada foto que sube o genera el asesor va a la carpeta `abstain/` de Cloudinary con la etiqueta `asesor` y, si hay
 *   sesión, `u_<hash del uid>` (un seudónimo: no es el email ni el uid).
 * - `purgeExpiredPhotos`: borra todo lo de `abstain/` subido hace más del plazo, con o sin etiqueta (también las fotos
 *   antiguas, anteriores a las etiquetas). Lo llama el cron diario.
 * - `deleteUserPhotos`: borra las fotos con la etiqueta del usuario («Borrar mis fotos»).
 *
 * Solo usa la Admin API básica, sin borrado masivo:
 *   - listar:  `api.resources({ type: "upload", resource_type: "image", prefix: "abstain/", max_results, next_cursor })`
 *              y `api.resources_by_tag(tag, { resource_type: "image", max_results, next_cursor })`
 *   - borrar:  `api.delete_resources(public_ids, { resource_type: "image", invalidate: true })` en lotes de 100 ids como
 *              máximo (invalidate: también retira las copias en caché de la CDN).
 * Nunca borra nada fuera de `abstain/` (las imágenes del blog van a `triarvon-uploads/`).
 */
export const ASESOR_FOLDER = "abstain";
export const ASESOR_TAG = "asesor";
export const RETENTION_HOURS = 24;
const PAGE_SIZE = 500;
const DELETE_BATCH = 100;

type Resource = { public_id: string; created_at: string };
type Page = { resources?: Resource[]; next_cursor?: string };
export type CloudinaryAdmin = {
  api: {
    resources: (options: Record<string, unknown>) => Promise<Page>;
    resources_by_tag: (
      tag: string,
      options: Record<string, unknown>,
    ) => Promise<Page>;
    delete_resources: (
      publicIds: string[],
      options: Record<string, unknown>,
    ) => Promise<{ deleted?: Record<string, string> }>;
  };
};

export function userPhotoTag(uid: string): string {
  return `u_${crypto.createHash("sha256").update(uid).digest("hex").slice(0, 32)}`;
}

/** Etiquetas para una subida del asesor. */
export function photoTags(uid?: string | null): string[] {
  return uid ? [ASESOR_TAG, userPhotoTag(uid)] : [ASESOR_TAG];
}

function isAsesorPhoto(publicId: string): boolean {
  return publicId.startsWith(`${ASESOR_FOLDER}/`);
}

let cached: CloudinaryAdmin | null | undefined;
/** Cloudinary v2 configurado con CLOUDINARY_URL, o null si no está configurado (desarrollo local). */
export async function getCloudinaryAdmin(): Promise<CloudinaryAdmin | null> {
  // Tests: cliente simulado (mismo patrón que global.__prisma)
  const injected = (globalThis as { __cloudinaryAdmin?: CloudinaryAdmin })
    .__cloudinaryAdmin;
  if (injected) return injected;
  if (cached !== undefined) return cached;
  const url = process.env.CLOUDINARY_URL || "";
  if (!url || /[<>]|YOUR_|your_/.test(url)) return (cached = null);
  const mod = await import("cloudinary");
  const v2 = (mod.v2 ??
    (mod as unknown as { default: typeof mod }).default
      .v2) as unknown as CloudinaryAdmin & {
    config: (o: Record<string, unknown>) => void;
  };
  v2.config({ secure: true });
  return (cached = v2);
}

async function deleteInBatches(cld: CloudinaryAdmin, ids: string[]) {
  let deleted = 0;
  let failed = 0;
  for (let i = 0; i < ids.length; i += DELETE_BATCH) {
    const batch = ids.slice(i, i + DELETE_BATCH);
    try {
      const res = await cld.api.delete_resources(batch, {
        resource_type: "image",
        invalidate: true,
      });
      for (const id of batch) {
        const status = res.deleted?.[id];
        if (status === "deleted" || status === "not_found") deleted += 1;
        else failed += 1;
      }
    } catch {
      failed += batch.length;
    }
  }
  return { deleted, failed };
}

export async function purgeExpiredPhotos(
  cld: CloudinaryAdmin,
  now: Date = new Date(),
  retentionHours: number = RETENTION_HOURS,
) {
  const cutoff = now.getTime() - retentionHours * 3600 * 1000;
  const expired: string[] = [];
  let scanned = 0;
  let cursor: string | undefined;
  do {
    const page = await cld.api.resources({
      type: "upload",
      resource_type: "image",
      prefix: `${ASESOR_FOLDER}/`,
      max_results: PAGE_SIZE,
      ...(cursor ? { next_cursor: cursor } : {}),
    });
    for (const r of page.resources ?? []) {
      scanned += 1;
      const created = Date.parse(r.created_at);
      if (
        isAsesorPhoto(r.public_id) &&
        Number.isFinite(created) &&
        created < cutoff
      )
        expired.push(r.public_id);
    }
    cursor = page.next_cursor;
  } while (cursor);
  return { scanned, ...(await deleteInBatches(cld, expired)) };
}

export async function deleteUserPhotos(cld: CloudinaryAdmin, uid: string) {
  const tag = userPhotoTag(uid);
  const ids: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await cld.api.resources_by_tag(tag, {
      resource_type: "image",
      max_results: PAGE_SIZE,
      ...(cursor ? { next_cursor: cursor } : {}),
    });
    for (const r of page.resources ?? [])
      if (isAsesorPhoto(r.public_id)) ids.push(r.public_id);
    cursor = page.next_cursor;
  } while (cursor);
  return { found: ids.length, ...(await deleteInBatches(cld, ids)) };
}
