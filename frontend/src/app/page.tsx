// Server component: fetches home content server-side
import Link from "next/link";
import Image from "next/image";
import SiteImage from "@/components/SiteImage";
import { getPublicBlogArticles } from "@/lib/blog/service";
import NewsletterForm from "@/components/NewsletterForm";
import type { Metadata } from "next";
import { pageOpenGraph } from "@/lib/seo/metadata";

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://www.triarvon.com";

// Canonical y og:url de la portada (F4/T2, T5): antes venían del layout raíz y los heredaban todas las páginas.
// Sin BD: el contenido sale del código y llega con cada despliegue. Cada 6 h como mucho (CPU de Vercel), para que
// un artículo con fecha futura aparezca solo (con solo la fecha, a las 08:00 de Bogotá). El cron diario
// (/api/cron/publicar-programados) la regenera en cuanto sale.
export const revalidate = 21600;

export const metadata: Metadata = {
  alternates: { canonical: SITE_URL },
  openGraph: pageOpenGraph({
    path: "",
    title: "Triarvon - Forja tu Potencial y Alto Rendimiento Masculino",
    description: "Herramientas de IA y comunidad para tu desarrollo personal masculino.",
  }),
};

// Las tres herramientas de la portada (F5/U6 v2). Imágenes y nombres de /herramientas; textos de la maqueta aprobada.
const HOME_TOOLS = [
  {
    name: "Asesor de forma de rostro",
    line: "Sube una foto y descubre el corte y la barba que te favorecen.",
    href: "/herramientas/asesor-forma-cara",
    cta: "Probar el asesor de rostro",
    image: encodeURI("/Herramientas/Hombre con barba.png"),
  },
  {
    name: "Asesor personal de estilo",
    line: "Prendas y combinaciones según tu tipo de cuerpo.",
    href: "/herramientas/asesor-estilo",
    cta: "Probar el asesor de estilo",
    image: encodeURI("/Herramientas/Seleccionar ropa tool.webp"),
  },
  {
    name: "Coach Triarvon",
    line: "Chat de cuerpo, estilo, mentalidad y productividad.",
    href: "/herramientas/coach-triarvon",
    cta: "Hablar con el coach",
    image: encodeURI("/Herramientas/Guerrero triarvono.png"),
  },
];

export default async function Home() {
  // Los 3 artículos públicos más recientes, de la misma fuente que /blog, el sitemap y llms (el código)
  const posts = (await getPublicBlogArticles()).slice(0, 3);

  return (
    <div className="bg-[#121212] text-[#F5F5F5] font-sans selection:bg-[#C62828] selection:text-white">
      <div>
        {/* HERO + HERRAMIENTAS (F5/U6 v2, aprobada por el dueño; sin línea de coste hasta R1) */}
        <section
          id="hero"
          aria-labelledby="hero-titulo"
          className="bg-[radial-gradient(120%_80%_at_50%_0%,#3a1010_0%,#121212_70%)] px-4 pt-8 pb-10 md:pt-14 md:pb-16"
        >
          <div className="mx-auto max-w-5xl">
            <div className="text-center">
              <p className="text-xs font-extrabold uppercase tracking-[0.14em] text-[#EF5350]">
                Herramientas con IA
              </p>
              <h1
                id="hero-titulo"
                className="font-display mt-2 mb-3 text-4xl uppercase leading-none tracking-wide text-white md:text-6xl"
              >
                Forja tu <span className="text-[#C62828]">mejor versión</span>
              </h1>
              <div
                className="mx-auto mb-4 h-1 w-14 rounded-sm bg-[#C62828]"
                aria-hidden="true"
              />
              <p className="mx-auto max-w-xl text-base leading-relaxed text-[#c9c9c9] md:text-lg">
                Tu rostro, tu estilo y tus hábitos, con una recomendación hecha
                para ti.
              </p>
            </div>

            <ul className="mt-6 grid gap-3 md:mt-10 md:grid-cols-3 md:gap-6">
              {HOME_TOOLS.map((tool) => (
                <li
                  key={tool.href}
                  className="grid grid-cols-[72px_1fr] gap-3 rounded-xl border border-[#2c2c2c] border-l-4 border-l-[#C62828] bg-[#1E1E1E] p-3 md:p-4"
                >
                  <Image
                    src={tool.image}
                    alt=""
                    width={72}
                    height={72}
                    className="h-[72px] w-[72px] rounded-lg object-cover"
                  />
                  <div>
                    <h2 className="mb-1 text-base font-bold text-white">
                      {tool.name}
                    </h2>
                    <p className="text-[13px] leading-snug text-[#c9c9c9]">
                      {tool.line}
                    </p>
                  </div>
                  <Link
                    href={tool.href}
                    className="col-span-2 flex min-h-11 items-center justify-center rounded-lg bg-[#C62828] px-4 text-[15px] font-extrabold text-white transition-colors hover:bg-[#a51f1f] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white md:self-end"
                  >
                    {tool.cta}
                  </Link>
                </li>
              ))}
            </ul>

            <p className="mt-6 text-center text-[15px] text-[#c9c9c9]">
              ¿Prefieres leer primero?{" "}
              <Link
                href="/blog"
                className="inline-block py-3 text-white underline decoration-[#C62828] underline-offset-4"
              >
                Ver los artículos del blog
              </Link>
            </p>
          </div>
        </section>

        {/* MISSION SECTION */}
        <section id="mision" className="py-24 bg-[#121212]">
          <div className="container mx-auto px-6 md:px-12">
            <div className="flex flex-col md:flex-row items-center gap-16">
              <div className="w-full md:w-1/2">
                <h2 className="font-display text-4xl font-bold text-white uppercase mb-8 tracking-wide border-l-4 border-[#C62828] pl-6">
                  Nuestra Misión
                </h2>
                <div className="space-y-6 text-gray-400 leading-relaxed text-lg">
                  <p>
                    En Triarvon, creemos que todo hombre posee un potencial
                    ilimitado. Nuestra misión es proporcionarte el conocimiento,
                    las herramientas y la comunidad para superar tus límites.
                  </p>
                  <p>
                    Te guiamos en el camino hacia la excelencia física, mental y
                    espiritual, basándonos en los principios atemporales de
                    disciplina, honor y resiliencia.
                  </p>
                </div>
              </div>
              <div className="w-full md:w-1/2 flex justify-center">
                <div className="relative w-full max-w-md aspect-square rounded-lg overflow-hidden shadow-2xl">
                  <Image
                    src="/Triarvon/triarvon-logo-black-background.png"
                    alt="Emblema oficial Triarvon - Alto Rendimiento Masculino"
                    fill
                    style={{ objectFit: "contain" }}
                    sizes="(max-width: 768px) 100vw, 50vw"
                  />
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ARTICLES SECTION */}
        <section
          id="articulos"
          className="py-24 bg-[#1a1a1a] relative overflow-hidden"
        >
          <div className="container mx-auto px-6 relative z-10">
            <div className="text-center mb-16">
              <h2 className="font-display text-4xl font-bold text-white uppercase tracking-wide inline-block relative pb-2">
                Artículos Destacados
              </h2>
              <p className="mt-4 text-gray-400">
                Conocimiento y estrategias para tu arsenal de crecimiento
                personal.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
              {posts.map((p) => (
                <article
                  key={p.slug}
                  className="bg-[#121212] rounded-md overflow-hidden border border-gray-800 hover:border-[#C62828]/50 transition-all duration-300 group hover:-translate-y-2 shadow-lg"
                >
                  <div className="h-48 overflow-hidden relative">
                    <div className="absolute inset-0 bg-black/20 group-hover:bg-transparent transition-all z-10"></div>
                    {p.cover_image && (
                      <SiteImage
                        src={p.cover_image}
                        alt={p.title || "Artículo editorial Triarvon"}
                        fill
                        style={{ objectFit: "cover" }}
                        sizes="(max-width: 768px) 100vw, 33vw"
                        className="transform group-hover:scale-110 transition-transform duration-500"
                      />
                    )}
                  </div>
                  <div className="p-6">
                    <h3 className="font-display text-xl font-bold text-white uppercase mb-3 leading-snug min-h-[3.5rem]">
                      {p.title}
                    </h3>
                    <p className="text-gray-400 text-sm leading-relaxed mb-4 line-clamp-3">
                      {p.excerpt}
                    </p>
                    <Link
                      href={`/blog/${p.category_slug}/${p.slug}`}
                      className="inline-flex min-h-11 items-center text-[#EF5350] text-sm font-bold uppercase tracking-wider hover:text-white transition-colors"
                    >
                      Leer Más<span className="sr-only">: {p.title}</span>{" "}
                      <span aria-hidden="true">&rarr;</span>
                    </Link>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* METODOLOGÍA Y PILARES TRIARVON */}
        <section className="py-20 bg-[#0f0f0f] border-t border-b border-gray-900">
          <div className="container mx-auto px-6 max-w-6xl">
            <div className="text-center mb-12">
              <h2 className="font-display text-3xl md:text-4xl font-bold text-white uppercase tracking-wide">
                Los 3 Pilares del Hombre Triarvon
              </h2>
              <p className="mt-3 text-gray-300 max-w-2xl mx-auto text-base">
                Un sistema integral diseñado para construir fortaleza interna,
                dominio físico y una presencia magnética que proyecte respeto.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
              <div className="bg-[#181818] p-8 rounded-lg border border-gray-800 space-y-3">
                <div className="text-3xl mb-2 text-[#C62828]">⚔️</div>
                <h3 className="font-display text-xl font-bold text-white uppercase">
                  1. Dominio y Energía Física
                </h3>
                <p className="text-gray-300 text-sm leading-relaxed">
                  Entrenamiento de fuerza inteligente, composición corporal
                  óptima y vitalidad diaria. Tu cuerpo es el templo y la
                  herramienta con la que ejecutas tu propósito.
                </p>
              </div>

              <div className="bg-[#181818] p-8 rounded-lg border border-gray-800 space-y-3">
                <div className="text-3xl mb-2 text-[#C62828]">🧠</div>
                <h3 className="font-display text-xl font-bold text-white uppercase">
                  2. Fortaleza Mental y Disciplina
                </h3>
                <p className="text-gray-300 text-sm leading-relaxed">
                  Enfoque inquebrantable, dominio de las emociones y mentalidad
                  estoica frente a los desafíos cotidianos. La disciplina es el
                  puente entre tus metas y tus resultados.
                </p>
              </div>

              <div className="bg-[#181818] p-8 rounded-lg border border-gray-800 space-y-3">
                <div className="text-3xl mb-2 text-[#C62828]">👔</div>
                <h3 className="font-display text-xl font-bold text-white uppercase">
                  3. Estilo y Presencia Magnética
                </h3>
                <p className="text-gray-300 text-sm leading-relaxed">
                  Cuidado personal impecable, códigos de vestimenta estratégicos
                  y comunicación asertiva. Tu imagen es tu primera tarjeta de
                  presentación al mundo.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* NEWSLETTER SECTION */}
        <section
          id="unete"
          className="py-24 bg-[#121212] flex justify-center items-center"
        >
          <div className="container mx-auto px-6">
            <div className="bg-[#1f1f1f] rounded-lg p-8 md:p-12 max-w-4xl mx-auto border border-gray-800 shadow-2xl relative overflow-hidden">
              <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-transparent via-[#C62828] to-transparent"></div>
              <div className="relative z-10 text-center">
                <h2 className="font-display text-3xl md:text-4xl font-bold text-white uppercase mb-4">
                  Únete a Triarvon
                </h2>
                <p className="text-gray-300 mb-8 max-w-2xl mx-auto">
                  Recibe estrategias semanales, inspiración y contenido
                  exclusivo directamente en tu correo. Sin spam, solo valor.
                </p>
                <NewsletterForm />
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
