import { NextResponse, NextRequest } from "next/server";
import { revalidateBlogSurfaces } from "@/lib/seo/revalidate";
import { verifyBlogAgent } from "@/lib/server/auth";
import { internalLinkWarnings } from "@/lib/blog/internalLinks";
import {
  updateBlogArticle,
  deleteBlogArticle,
  getAllUnifiedArticles,
} from "@/lib/blog/service";

export const dynamic = "force-dynamic";

/** Ubicacion actual del articulo, para invalidar tambien su categoria y su pagina antiguas. */
async function findArticleLocation(id: string) {
  try {
    const articles = await getAllUnifiedArticles();
    const found = articles.find((a) => String(a.id) === id || a.slug === id);
    return found
      ? { category_slug: found.category_slug, slug: found.slug }
      : null;
  } catch {
    return null;
  }
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await verifyBlogAgent(request);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    const articles = await getAllUnifiedArticles();
    const found = articles.find((a) => String(a.id) === id || a.slug === id);

    if (!found) {
      return NextResponse.json(
        { error: "Artículo no encontrado" },
        { status: 404 },
      );
    }

    return NextResponse.json(found);
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Error desconocido";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await verifyBlogAgent(request);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    const body = await request.json().catch(() => ({}));
    const previous = await findArticleLocation(id);

    const updated = await updateBlogArticle(id, body);
    if (!updated) {
      return NextResponse.json(
        { error: "Artículo no encontrado para actualizar" },
        { status: 404 },
      );
    }

    revalidateBlogSurfaces(previous, updated);

    // Solo si se cambió el contenido: aviso de enlaces internos rotos o redirigidos (F1/S15)
    const linkCheck =
      typeof body?.content === "string"
        ? await internalLinkWarnings(
            updated.content,
            `/blog/${updated.category_slug}/${updated.slug}`,
          )
        : {};

    return NextResponse.json({
      success: true,
      message: `Artículo actualizado (${updated.status})`,
      article: updated,
      ...linkCheck,
    });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Error desconocido";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await verifyBlogAgent(request);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    const previous = await findArticleLocation(id);
    const deleted = await deleteBlogArticle(id);

    if (!deleted) {
      return NextResponse.json(
        { error: "Artículo no encontrado para eliminar" },
        { status: 404 },
      );
    }

    revalidateBlogSurfaces(previous);

    return NextResponse.json({
      success: true,
      message: "Artículo retirado correctamente.",
    });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Error desconocido";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
