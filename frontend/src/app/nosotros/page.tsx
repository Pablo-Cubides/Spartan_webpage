// app/nosotros/page.tsx
import Link from "next/link";
import Image from "next/image";
import { Breadcrumb } from "@/components/Breadcrumb";
import ContactForm from "@/components/ContactForm";
import type { Metadata } from "next";

const BASE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://www.triarvon.com";

export const metadata: Metadata = {
  title: "Nosotros: misión y visión",
  description:
    "Conoce la misión, visión y valores de Triarvon: una comunidad de hombres disciplinados comprometidos con su desarrollo personal y su fortaleza mental.",
  keywords: [
    "triarvon",
    "misión",
    "visión",
    "comunidad",
    "desarrollo personal",
  ],

  openGraph: {
    title: "Nosotros | Triarvon",
    description:
      "Nuestra misión es forjar hombres de excelencia y alto rendimiento",
    type: "website",
    url: `${BASE_URL}/nosotros`,
    images: [
      {
        url: `${BASE_URL}/Triarvon/triarvon-logo-black-background.png`,
        width: 1200,
        height: 630,
        alt: "Triarvon: misión y visión",
      },
    ],
  },

  twitter: {
    card: "summary",
    title: "Nosotros | Triarvon",
    description:
      "Nuestra misión es forjar hombres de excelencia y alto rendimiento",
  },

  alternates: {
    canonical: `${BASE_URL}/nosotros`,
  },
};

// Icon components using SVG
const FlagIcon = () => (
  <svg
    className="w-12 h-12 text-[#D32F2F]"
    fill="currentColor"
    viewBox="0 0 24 24"
  >
    <path d="M14.4 6L14 4H5v17h2v-7h5.6l.4 2h7V6z" />
  </svg>
);

const EyeIcon = () => (
  <svg
    className="w-12 h-12 text-[#D32F2F]"
    fill="currentColor"
    viewBox="0 0 24 24"
  >
    <path d="M12 4.5C7 4.5 2.73 7.61 1 12c1.73 4.39 6 7.5 11 7.5s9.27-3.11 11-7.5c-1.73-4.39-6-7.5-11-7.5zM12 17c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5zm0-8c-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3-1.34-3-3-3z" />
  </svg>
);

const CalendarIcon = () => (
  <svg
    className="w-12 h-12 text-[#D32F2F]"
    fill="currentColor"
    viewBox="0 0 24 24"
  >
    <path d="M19 4h-1V2h-2v2H8V2H6v2H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm0 16H5V10h14v10zm0-12H5V6h14v2zm-7 5h5v5h-5z" />
  </svg>
);

const GroupsIcon = () => (
  <svg
    className="w-12 h-12 text-[#D32F2F]"
    fill="currentColor"
    viewBox="0 0 24 24"
  >
    <path d="M16 11c1.66 0 2.99-1.34 2.99-3S17.66 5 16 5s-3 1.34-3 3 1.34 3 3 3zm-8 0c1.66 0 2.99-1.34 2.99-3S9.66 5 8 5 5 6.34 5 8s1.34 3 3 3zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5c0-2.33-4.67-3.5-7-3.5zm8 0c-.29 0-.62.02-.97.05 1.16.84 1.97 1.97 1.97 3.45V19h6v-2.5c0-2.33-4.67-3.5-7-3.5z" />
  </svg>
);

const ShieldIcon = () => (
  <svg
    className="w-12 h-12 text-[#D32F2F]"
    fill="currentColor"
    viewBox="0 0 24 24"
  >
    <path d="M12 1L3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4zm7 10c0 4.52-2.98 8.69-7 9.93-4.02-1.24-7-5.41-7-9.93V6.3l7-3.11 7 3.11V11zm-11.59.59L6 13l4 4 8-8-1.41-1.41L10 14.17z" />
  </svg>
);

const InstagramIcon = () => (
  <svg className="w-8 h-8" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M7.8 2h8.4C19.4 2 22 4.6 22 7.8v8.4a5.8 5.8 0 0 1-5.8 5.8H7.8C4.6 22 2 19.4 2 16.2V7.8A5.8 5.8 0 0 1 7.8 2m-.2 2A3.6 3.6 0 0 0 4 7.6v8.8C4 18.39 5.61 20 7.6 20h8.8a3.6 3.6 0 0 0 3.6-3.6V7.6C20 5.61 18.39 4 16.4 4H7.6m9.65 1.5a1.25 1.25 0 0 1 1.25 1.25A1.25 1.25 0 0 1 17.25 8 1.25 1.25 0 0 1 16 6.75a1.25 1.25 0 0 1 1.25-1.25M12 7a5 5 0 0 1 5 5 5 5 0 0 1-5 5 5 5 0 0 1-5-5 5 5 0 0 1 5-5m0 2a3 3 0 0 0-3 3 3 3 0 0 0 3 3 3 3 0 0 0 3-3 3 3 0 0 0-3-3z" />
  </svg>
);

const FacebookIcon = () => (
  <svg className="w-8 h-8" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M14 13.5h2.5l1-4H14v-2c0-1.03 0-2 2-2h1.5V2.14c-.326-.043-1.52-.14-2.774-.14-2.826 0-4.726 1.72-4.726 4.86v2.64H7v4h3v9.5h4v-9.5z" />
  </svg>
);

const TikTokIcon = () => (
  <svg className="w-8 h-8" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64c.298 0 .59.043.87.126V9.41a6.34 6.34 0 0 0-.87-.06A6.33 6.33 0 0 0 3.12 15.68a6.34 6.34 0 0 0 6.34 6.32 6.34 6.34 0 0 0 6.33-6.32V8.92a8.28 8.28 0 0 0 4.8-1.51v-3.4a4.84 4.84 0 0 1-1 .28z" />
  </svg>
);

const XIcon = () => (
  <svg className="w-8 h-8" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
  </svg>
);

export default function NosotrosPage() {
  return (
    <div className="relative flex min-h-screen w-full flex-col bg-[#0a0a0a] text-[#D1D5DB] overflow-x-hidden">
      <div className="flex-1">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-12 md:py-20">
          {/* Breadcrumb */}
          <Breadcrumb
            items={[
              { label: "Inicio", href: "/" },
              { label: "Nosotros", href: "/nosotros", current: true },
            ]}
          />

          {/* Hero Section */}
          <section className="pb-10 md:pb-16">
            <div className="flex flex-col-reverse gap-8 md:flex-row md:items-center md:gap-12 lg:gap-16">
              <div className="md:w-1/2 flex flex-col gap-6">
                <div className="space-y-4">
                  <h1 className="text-white text-5xl font-black leading-tight uppercase tracking-tight md:text-6xl">
                    Forjando <span className="text-[#D32F2F]">Hombres</span> de
                    Élite
                  </h1>
                  <p className="text-gray-300 text-lg md:text-xl leading-relaxed">
                    Nuestra misión es empoderarte con las herramientas para
                    conquistar tus objetivos. Nuestra visión es crear una
                    hermandad de hombres disciplinados que lideran con el
                    ejemplo.
                  </p>
                </div>
                <Link href="/herramientas" className="inline-block w-fit group">
                  <span className="inline-flex items-center justify-center rounded-lg bg-[#D32F2F] px-8 py-4 text-white font-bold uppercase tracking-wide hover:bg-red-700 transition-all transform group-hover:scale-105 shadow-lg hover:shadow-red-900/50">
                    Únete a Triarvon
                  </span>
                </Link>
              </div>
              <div className="md:w-1/2 w-full">
                <div className="relative w-full rounded-2xl overflow-hidden shadow-2xl aspect-square">
                  <Image
                    src="/Triarvon/triarvon-logo-black-background.png"
                    alt="Emblema oficial Triarvon - Alto Rendimiento Masculino"
                    fill
                    className="object-contain p-8"
                    priority
                  />
                </div>
              </div>
            </div>
          </section>

          {/* Misión / Visión */}
          <section className="py-10 md:py-16">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
              <div className="group flex flex-col items-start gap-6 p-8 bg-gradient-to-br from-[#1a1a1a] to-[#0f0f0f] rounded-2xl border border-gray-800 hover:border-[#D32F2F]/50 transition-all hover:shadow-xl hover:shadow-[#D32F2F]/10">
                <div className="p-3 rounded-xl bg-[#D32F2F]/10 group-hover:bg-[#D32F2F]/20 transition-colors">
                  <FlagIcon />
                </div>
                <div className="space-y-3">
                  <h2 className="text-white text-3xl font-extrabold uppercase tracking-tight">
                    Nuestra Misión
                  </h2>
                  <p className="text-gray-300 text-base leading-relaxed">
                    Empoderar a cada hombre con las herramientas, conocimiento y
                    disciplina necesaria para forjar su mejor versión y
                    construir una vida con propósito.
                  </p>
                </div>
              </div>
              <div className="group flex flex-col items-start gap-6 p-8 bg-gradient-to-br from-[#1a1a1a] to-[#0f0f0f] rounded-2xl border border-gray-800 hover:border-[#D32F2F]/50 transition-all hover:shadow-xl hover:shadow-[#D32F2F]/10">
                <div className="p-3 rounded-xl bg-[#D32F2F]/10 group-hover:bg-[#D32F2F]/20 transition-colors">
                  <EyeIcon />
                </div>
                <div className="space-y-3">
                  <h2 className="text-white text-3xl font-extrabold uppercase tracking-tight">
                    Nuestra Visión
                  </h2>
                  <p className="text-gray-300 text-base leading-relaxed">
                    Ser la hermandad de referencia para hombres que buscan la
                    excelencia, creando líderes que impacten positivamente sus
                    comunidades.
                  </p>
                </div>
              </div>
            </div>
          </section>

          {/* El Código */}
          <section className="py-10 md:py-16">
            <div className="text-center mb-12">
              <h2 className="text-white text-4xl md:text-5xl font-black uppercase tracking-tight mb-4">
                El <span className="text-[#D32F2F]">Código</span>
              </h2>
              <p className="text-gray-300 text-lg max-w-2xl mx-auto">
                Los principios fundamentales que guían nuestra hermandad
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 lg:gap-8">
              <div className="group flex flex-col gap-5 p-8 bg-gradient-to-br from-[#1a1a1a] to-[#0f0f0f] rounded-2xl border border-gray-800 hover:border-[#D32F2F]/50 transition-all hover:-translate-y-2 hover:shadow-xl hover:shadow-[#D32F2F]/10">
                <div className="p-3 rounded-xl bg-[#D32F2F]/10 group-hover:bg-[#D32F2F]/20 transition-colors w-fit">
                  <CalendarIcon />
                </div>
                <div className="space-y-3">
                  <h3 className="text-white text-2xl font-bold uppercase tracking-tight">
                    Disciplina
                  </h3>
                  <p className="text-gray-300 leading-relaxed">
                    Compromiso inquebrantable con la consistencia y el
                    autocontrol diario para forjar el carácter.
                  </p>
                </div>
              </div>
              <div className="group flex flex-col gap-5 p-8 bg-gradient-to-br from-[#1a1a1a] to-[#0f0f0f] rounded-2xl border border-gray-800 hover:border-[#D32F2F]/50 transition-all hover:-translate-y-2 hover:shadow-xl hover:shadow-[#D32F2F]/10">
                <div className="p-3 rounded-xl bg-[#D32F2F]/10 group-hover:bg-[#D32F2F]/20 transition-colors w-fit">
                  <GroupsIcon />
                </div>
                <div className="space-y-3">
                  <h3 className="text-white text-2xl font-bold uppercase tracking-tight">
                    Hermandad
                  </h3>
                  <p className="text-gray-300 leading-relaxed">
                    Apoyo mutuo y lealtad que nos une; juntos somos más fuertes
                    que la suma de nuestras partes.
                  </p>
                </div>
              </div>
              <div className="group flex flex-col gap-5 p-8 bg-gradient-to-br from-[#1a1a1a] to-[#0f0f0f] rounded-2xl border border-gray-800 hover:border-[#D32F2F]/50 transition-all hover:-translate-y-2 hover:shadow-xl hover:shadow-[#D32F2F]/10">
                <div className="p-3 rounded-xl bg-[#D32F2F]/10 group-hover:bg-[#D32F2F]/20 transition-colors w-fit">
                  <ShieldIcon />
                </div>
                <div className="space-y-3">
                  <h3 className="text-white text-2xl font-bold uppercase tracking-tight">
                    Liderazgo
                  </h3>
                  <p className="text-gray-300 leading-relaxed">
                    Tomar las riendas de tu vida e inspirar a otros a alcanzar
                    su máximo potencial a través del ejemplo.
                  </p>
                </div>
              </div>
            </div>
          </section>

          {/* El Manifiesto Triarvon */}
          <section className="py-10 md:py-16">
            <div className="bg-[#121212] border border-gray-800 rounded-3xl p-8 md:p-12 space-y-6">
              <h2 className="text-white text-3xl md:text-4xl font-extrabold uppercase tracking-tight">
                El Manifiesto Triarvon: Forjando un Estándar Superior
              </h2>
              <div className="space-y-4 text-gray-300 leading-relaxed text-base">
                <p>
                  En una época saturada de gratificación instantánea, pasividad
                  y distracciones continuas, Triarvon nace como una respuesta
                  decidida para hombres que se rehúsan a conformarse con la
                  mediocridad. Creemos firmemente que la excelencia no es un
                  accidente genético ni un golpe de suerte, sino la consecuencia
                  directa de hábitos deliberados ejecutados con implacable
                  consistencia día tras día.
                </p>
                <p>
                  Nuestra filosofía integra tres pilares fundamentales que no
                  pueden operar de forma aislada: la{" "}
                  <strong>fortaleza física</strong> como base biológica de la
                  energía, la <strong>agudeza mental y emocional</strong>{" "}
                  inspirada en el estoicismo clásico para tomar decisiones
                  serenas bajo presión, y la{" "}
                  <strong>presencia personal impecable</strong> como reflejo
                  externo de orden y respeto por uno mismo.
                </p>
                <p>
                  Cada artículo, herramienta de inteligencia artificial y
                  espacio de comunidad que desarrollamos tiene un único
                  propósito: entregarte claridad estratégica, eliminar las
                  excusas y equiparte con las habilidades prácticas necesarias
                  para liderar tu propia vida, elevar a tu familia y construir
                  un legado perdurable.
                </p>

                {/* Referencias y Fundamentos Institucionales */}
                <div className="pt-6 border-t border-gray-800 text-xs text-gray-400 space-y-2">
                  <h3 className="font-semibold text-gray-200 uppercase tracking-wider text-xs">
                    Fundamentos Filosóficos y Científicos de Nuestra
                    Metodología:
                  </h3>
                  <p className="leading-relaxed">
                    Nuestros modelos de coaching y contenidos combinan el
                    estudio del{" "}
                    <a
                      href="https://es.wikipedia.org/wiki/Estoicismo"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-red-400 hover:text-red-300 underline"
                    >
                      estoicismo clásico
                    </a>{" "}
                    como disciplina de carácter, principios de ética y
                    deliberación documentados por la{" "}
                    <a
                      href="https://plato.stanford.edu/entries/stoicism/"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-red-400 hover:text-red-300 underline"
                    >
                      Stanford Encyclopedia of Philosophy
                    </a>
                    , y parámetros de fisiología humana y salud basados en la
                    literatura biomédica de{" "}
                    <a
                      href="https://pubmed.ncbi.nlm.nih.gov/"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-red-400 hover:text-red-300 underline"
                    >
                      National Center for Biotechnology Information (NCBI /
                      PubMed)
                    </a>
                    .
                  </p>
                </div>
              </div>
            </div>
          </section>

          {/* Social + Contact */}
          <section className="grid grid-cols-1 lg:grid-cols-2 gap-10 lg:gap-16 py-10 md:py-16">
            <div className="flex flex-col gap-8">
              <div className="space-y-2">
                <h2 className="text-white text-3xl font-extrabold uppercase tracking-tight">
                  Conecta con la Tribu
                </h2>
                <p className="text-gray-300">
                  Síguenos en nuestras redes sociales
                </p>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-6">
                <a
                  className="flex flex-col items-center gap-3 text-center group"
                  href="https://www.instagram.com/triarvon_club/"
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Instagram de Triarvon"
                >
                  <div className="rounded-full bg-gradient-to-br from-[#1a1a1a] to-[#0f0f0f] border border-gray-800 p-5 transition-all group-hover:border-[#D32F2F] group-hover:bg-[#D32F2F]/10 group-hover:scale-110">
                    <InstagramIcon />
                  </div>
                  <p className="text-gray-200 text-sm font-medium group-hover:text-white transition-colors">
                    Instagram
                  </p>
                </a>
                <a
                  className="flex flex-col items-center gap-3 text-center group"
                  href="https://x.com/triarvon_club"
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="X (Twitter) de Triarvon"
                >
                  <div className="rounded-full bg-gradient-to-br from-[#1a1a1a] to-[#0f0f0f] border border-gray-800 p-5 transition-all group-hover:border-[#D32F2F] group-hover:bg-[#D32F2F]/10 group-hover:scale-110">
                    <XIcon />
                  </div>
                  <p className="text-gray-200 text-sm font-medium group-hover:text-white transition-colors">
                    X
                  </p>
                </a>
                <a
                  className="flex flex-col items-center gap-3 text-center group"
                  href="https://www.facebook.com/profile.php?id=61569420803657"
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Facebook de Triarvon"
                >
                  <div className="rounded-full bg-gradient-to-br from-[#1a1a1a] to-[#0f0f0f] border border-gray-800 p-5 transition-all group-hover:border-[#D32F2F] group-hover:bg-[#D32F2F]/10 group-hover:scale-110">
                    <FacebookIcon />
                  </div>
                  <p className="text-gray-200 text-sm font-medium group-hover:text-white transition-colors">
                    Facebook
                  </p>
                </a>
                <a
                  className="flex flex-col items-center gap-3 text-center group"
                  href="https://www.tiktok.com/@triarvon_club"
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="TikTok de Triarvon"
                >
                  <div className="rounded-full bg-gradient-to-br from-[#1a1a1a] to-[#0f0f0f] border border-gray-800 p-5 transition-all group-hover:border-[#D32F2F] group-hover:bg-[#D32F2F]/10 group-hover:scale-110">
                    <TikTokIcon />
                  </div>
                  <p className="text-gray-200 text-sm font-medium group-hover:text-white transition-colors">
                    TikTok
                  </p>
                </a>
              </div>
            </div>

            <ContactForm />
          </section>

          {/* CTA final */}
          <section className="py-10 md:py-16">
            <div className="relative overflow-hidden bg-gradient-to-br from-[#1a1a1a] to-[#0f0f0f] rounded-3xl p-10 md:p-16 text-center border border-gray-800 shadow-2xl">
              <div className="absolute inset-0 bg-[url('/Hero.webp')] bg-cover bg-center opacity-5" />
              <div className="relative z-10 flex flex-col items-center gap-8">
                <div className="space-y-4 max-w-3xl">
                  <h2 className="text-white text-4xl md:text-5xl font-black uppercase tracking-tight">
                    ¿Listo para tu{" "}
                    <span className="text-[#D32F2F]">Transformación</span>?
                  </h2>
                  <p className="text-gray-300 text-xl leading-relaxed">
                    Únete a una comunidad de hombres que no se conforman. Es
                    hora de forjar la mejor versión de ti.
                  </p>
                </div>
                <Link href="/herramientas" className="group">
                  <span className="inline-flex items-center justify-center rounded-xl bg-[#D32F2F] px-10 py-5 text-white text-lg font-bold uppercase tracking-wide hover:bg-red-600 transition-all transform group-hover:scale-105 shadow-2xl hover:shadow-red-900/50">
                    Únete a la Legión Ahora
                  </span>
                </Link>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
