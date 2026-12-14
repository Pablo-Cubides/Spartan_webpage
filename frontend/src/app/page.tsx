// Server component: fetches home content server-side
import Link from "next/link";
import Image from "next/image";
import { getAllPosts } from "@/lib/blog/static-data";
import { getPublicBlogArticles } from "@/lib/blog/service";
import NewsletterForm from "@/components/NewsletterForm";

export default async function Home() {
  // Use real posts from static data for articles section (ADR 003).
  // Solo los que siguen públicos: fuera los retirados (retired.ts) y los pausados desde la API (estado en la BD).
  const publicSlugs = new Set(
    (await getPublicBlogArticles()).map((article) => article.slug),
  );
  const posts = getAllPosts()
    .filter((post) => publicSlugs.has(post.slug))
    .slice(0, 3);

  return (
    <div className="bg-triarvon-dark text-triarvon-text font-sans selection:bg-triarvon-red selection:text-white">
      <div>
        {/* HERO SECTION */}
        <section
          id="hero"
          className="relative w-full flex items-center justify-center overflow-visible md:min-h-[60vh] min-h-[420px] py-12"
        >
          <div className="absolute inset-0 z-0">
            <Image
              src={"/Hero.webp"}
              alt="Fondo de pantalla Triarvon - Alto Rendimiento Masculino"
              fill
              style={{ objectFit: "cover" }}
              priority
            />
            <div className="absolute inset-0 bg-gradient-to-b from-black/80 via-black/50 to-[#0a0a0a]"></div>
          </div>

          {/* header provides branding; no duplicate logo inside hero */}

          <div className="relative z-10 text-center px-4 max-w-4xl mx-auto">
            <h1 className="font-display text-4xl md:text-6xl lg:text-7xl font-bold text-white uppercase tracking-wider mb-6 leading-tight drop-shadow-lg">
              Desata tu Potencial{" "}
              <span className="text-triarvon-red">en Triarvon</span>
            </h1>
            <p className="font-sans text-lg md:text-xl text-gray-300 mb-8 max-w-2xl mx-auto leading-relaxed">
              Forja tu mejor versión. Conviértete en el hombre que estás
              destinado a ser: fuerte, disciplinado y con un propósito
              inquebrantable.
            </p>
            <Link
              href="/blog"
              className="inline-block bg-triarvon-red hover:bg-red-700 text-white font-display font-bold py-3 px-8 rounded-sm tracking-widest uppercase transition-all duration-300 transform hover:scale-105 border border-red-800 shadow-[0_0_20px_rgba(217,35,35,0.4)]"
            >
              Inicia tu Transformación
            </Link>
          </div>

          <div className="absolute bottom-6 left-1/2 transform -translate-x-1/2 animate-bounce">
            <svg
              className="w-6 h-6 text-gray-400"
              fill="none"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path d="M19 14l-7 7m0 0l-7-7m7 7V3"></path>
            </svg>
          </div>
        </section>

        {/* MISSION SECTION */}
        <section id="mision" className="py-24 bg-triarvon-dark">
          <div className="container mx-auto px-6 md:px-12">
            <div className="flex flex-col md:flex-row items-center gap-16">
              <div className="w-full md:w-1/2">
                <h2 className="font-display text-4xl font-bold text-white uppercase mb-8 tracking-wide border-l-4 border-triarvon-red pl-6">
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
                  className="bg-triarvon-dark rounded-md overflow-hidden border border-gray-800 hover:border-triarvon-red/50 transition-all duration-300 group hover:-translate-y-2 shadow-lg"
                >
                  <div className="h-48 overflow-hidden relative">
                    <div className="absolute inset-0 bg-black/20 group-hover:bg-transparent transition-all z-10"></div>
                    {p.cover_image && (
                      <Image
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
                      className="inline-block text-triarvon-red text-sm font-bold uppercase tracking-wider hover:text-white transition-colors"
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

        {/* ARSENAL SECTION */}
        <section
          id="arsenal"
          className="relative py-32 flex items-center justify-center overflow-hidden"
        >
          <div className="absolute inset-0 z-0 flex items-center justify-center pointer-events-none">
            <div className="w-full max-w-7xl mx-auto overflow-hidden rounded-md">
              <Image
                src="/Herramientas/Hero_herramientas_triarvon.jpg"
                alt="Arsenal de Herramientas de IA y Desarrollo Masculino Triarvon"
                fill
                style={{ objectFit: "cover" }}
                sizes="100vw"
              />
            </div>
            <div className="absolute inset-0 z-10 bg-gradient-to-t from-black/40 via-triarvon-red/10 to-black/40" />
            <div className="absolute inset-0 z-20 bg-black/20" />
          </div>
          <div className="relative z-30 container mx-auto px-6 text-center">
            <div className="max-w-3xl mx-auto border border-triarvon-red/30 bg-black/40 backdrop-blur-sm p-12 rounded-sm relative">
              <h2 className="font-display text-4xl md:text-5xl font-bold text-white uppercase mb-6 tracking-wide drop-shadow-lg">
                Armas para tu Arsenal
              </h2>
              <p className="text-gray-300 text-lg mb-10 leading-relaxed">
                Accede a nuestra colección de recursos exclusivos diseñados para
                acelerar tu progreso y ayudarte a conquistar tus objetivos.
              </p>
              <Link
                href="/herramientas"
                className="bg-triarvon-red hover:bg-red-600 text-white font-display font-bold py-3 px-8 rounded-sm tracking-widest uppercase transition-all shadow-lg hover:shadow-red-900/50"
              >
                Explora las Herramientas
              </Link>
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
                <div className="text-3xl mb-2 text-triarvon-red">⚔️</div>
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
                <div className="text-3xl mb-2 text-triarvon-red">🧠</div>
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
                <div className="text-3xl mb-2 text-triarvon-red">👔</div>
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
          className="py-24 bg-triarvon-dark flex justify-center items-center"
        >
          <div className="container mx-auto px-6">
            <div className="bg-[#1f1f1f] rounded-lg p-8 md:p-12 max-w-4xl mx-auto border border-gray-800 shadow-2xl relative overflow-hidden">
              <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-transparent via-triarvon-red to-transparent"></div>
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
