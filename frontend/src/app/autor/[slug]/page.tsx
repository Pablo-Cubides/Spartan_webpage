import type { Metadata } from "next";
import { pageOpenGraph } from "@/lib/seo/metadata";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getPublicBlogArticles } from "@/lib/blog/service";
import { AUTHORS, AUTHOR_SLUG } from "@/lib/seo/authors";
import { fitTitle } from "@/lib/seo/title";

// ISR: se generan en el build las páginas de AUTHORS y se regeneran cada 6 h como mucho. Sin generateStaticParams
// Next la trataba como dinámica y la renderizaba en cada visita (~32 ms de CPU cada una).
export const revalidate = 21600;

export function generateStaticParams() {
  return Object.keys(AUTHORS).map((slug) => ({ slug }));
}

const BASE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://www.triarvon.com";

interface PageProps {
  params: Promise<{ slug: string }>;
}

async function articlesBy(slug: string) {
  const all = await getPublicBlogArticles();
  return all.filter(
    (article) => AUTHOR_SLUG(article.author?.name || "") === slug,
  );
}

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const profile = AUTHORS[slug];
  const articles = await articlesBy(slug);
  if (!profile || !articles.length)
    return { title: { absolute: "Autor no encontrado | Triarvon" } };
  const title = fitTitle(`${profile.name}, autor en Triarvon`);
  const description =
    `${profile.bio} ${articles.length} artículos publicados.`.slice(0, 160);
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: `${BASE_URL}/autor/${slug}` },
    // og:url propio (F4/T5): antes heredaba el de la portada.
    openGraph: pageOpenGraph({ path: `/autor/${slug}`, title, description, type: "profile" }),
  };
}

export default async function AuthorPage({ params }: PageProps) {
  const { slug } = await params;
  const profile = AUTHORS[slug];
  const articles = await articlesBy(slug);
  if (!profile || !articles.length) notFound();

  const personSchema = {
    "@context": "https://schema.org",
    "@type": "Person",
    name: profile.name,
    url: `${BASE_URL}/autor/${slug}`,
    description: profile.bio,
    worksFor: { "@type": "Organization", name: "Triarvon", url: BASE_URL },
  };

  return (
    <div className="mx-auto max-w-3xl px-4 py-16 text-white">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(personSchema) }}
      />
      <h1 className="text-3xl font-bold">{profile.name}</h1>
      <p className="mt-3 text-gray-300">{profile.bio}</p>
      <h2 className="mt-10 text-xl font-semibold">
        Artículos de {profile.name}
      </h2>
      <ul className="mt-4 space-y-3">
        {articles.map((article) => (
          <li key={article.slug}>
            <Link
              className="underline decoration-white/30 underline-offset-4 hover:text-red-400"
              href={`/blog/${article.category_slug}/${article.slug}`}
            >
              {article.title}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
