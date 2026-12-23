// app/layout.tsx
import "./globals.css";
import Footer from "@/components/Footer";
import Header from "@/components/Header";
import CookieConsent from "@/components/CookieConsent";
import { analyticsBootScript } from "@/lib/consent";
import SectionBreadcrumbSchema from "@/components/seo/SectionBreadcrumbSchema";
import { Anton, Inter, Noto_Sans } from "next/font/google";
import { assertEnvironment } from "@/lib/config/validate-env";
import type { Metadata, Viewport } from "next";
import { Analytics } from "@vercel/analytics/react";
import { DEFAULT_OG_IMAGE } from "@/lib/seo/metadata";
import { SOCIAL_LINKS, TWITTER_HANDLE } from "@/lib/seo/social";

// Validate environment at startup time (not during build)
if (
  process.env.NODE_ENV === "production" &&
  typeof window === "undefined" &&
  !process.env.NEXT_PHASE?.includes("build")
) {
  assertEnvironment();
}

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });
const notoSans = Noto_Sans({
  subsets: ["latin"],
  variable: "--font-noto-sans",
});
// Titulares (.font-display) y capitular (F5/U11). Antes se pedía con un @import de globals.css que Tailwind v4
// descartaba, así que Anton no llegaba a cargarse.
const anton = Anton({
  subsets: ["latin"],
  weight: "400",
  variable: "--font-anton",
});

const BASE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://www.triarvon.com";

export const metadata: Metadata = {
  metadataBase: new URL(BASE_URL),
  // ==================== Basic ====================
  title: {
    template: "%s | Triarvon",
    default: "Triarvon - Forja tu Potencial y Alto Rendimiento Masculino",
  },
  description:
    "Plataforma de desarrollo personal masculino: herramientas con IA y guías de entrenamiento, estilo y mentalidad para hombres que buscan disciplina.",
  keywords: [
    "desarrollo masculino",
    "alto rendimiento",
    "entrenamiento",
    "estilo de vida",
    "mentalidad",
    "comunidad",
    "asesor de estilo",
    "triarvon",
  ],

  // ==================== Metadata ====================
  authors: [{ name: "Triarvon", url: BASE_URL }],
  creator: "Triarvon",
  publisher: "Triarvon",
  formatDetection: {
    email: false,
    telephone: false,
    address: false,
  },

  // ==================== Robots & Indexing ====================
  robots: {
    index: true,
    follow: true,
    nocache: false,
    nosnippet: false,
    noarchive: false,
    noimageindex: false,
    "max-snippet": -1,
    "max-image-preview": "large",
    "max-video-preview": -1,
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },

  // ==================== Open Graph ====================
  openGraph: {
    type: "website",
    locale: "es_ES",
    // Sin url aquí (F4/T5): cada página declara la suya; heredada, og:url apuntaba a la portada.
    siteName: "Triarvon",
    title: "Triarvon - Forja tu Potencial y Alto Rendimiento Masculino",
    description:
      "Herramientas de IA y comunidad para tu desarrollo personal masculino.",
    images: [DEFAULT_OG_IMAGE],
  },

  // ==================== Twitter/X ====================
  twitter: {
    card: "summary_large_image",
    title: "Triarvon",
    description:
      "Plataforma de desarrollo personal masculino y alto rendimiento",
    images: [DEFAULT_OG_IMAGE.url],
    creator: TWITTER_HANDLE,
    site: TWITTER_HANDLE,
  },

  // ==================== Icons & Theme ====================
  icons: {
    icon: "/Triarvon/favicon.ico",
    shortcut: "/Triarvon/favicon.ico",
    apple: [
      {
        url: "/Triarvon/triarvon-favicon-180.png",
        sizes: "180x180",
        type: "image/png",
      },
    ],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Triarvon",
  },
  manifest: "/manifest.json",

  // ==================== Verification ====================
  verification: {
    google: process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION || undefined,
  },

  // Sin alternates aquí (F4/T2): un canonical en el layout raíz lo heredaban /credits, /perfil y cualquier página sin
  // canonical propio, todas apuntando a la portada (y el hreflang «es» también). Cada página declara el suyo.
};

// Viewport configuration (separated from metadata in Next.js 14+)
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  userScalable: true,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#141414" },
  ],
};

const GA_MEASUREMENT_ID =
  process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID || "G-W4EP5DLSPH";

// Organization Schema
const organizationSchema = {
  "@context": "https://schema.org",
  "@type": "Organization",
  "@id": `${BASE_URL}/#organization`,
  name: "Triarvon",
  url: BASE_URL,
  logo: {
    "@type": "ImageObject",
    "@id": `${BASE_URL}/#logo`,
    url: `${BASE_URL}/Triarvon/triarvon-favicon-512.png`,
    width: 512,
    height: 512,
    caption: "Triarvon",
  },
  image: {
    "@id": `${BASE_URL}/#logo`,
  },
  description:
    "Plataforma de desarrollo personal masculino con herramientas de IA y comunidad.",
  sameAs: [
    SOCIAL_LINKS.x,
    SOCIAL_LINKS.instagram,
    SOCIAL_LINKS.facebook,
    SOCIAL_LINKS.tiktok,
  ],
  contactPoint: {
    "@type": "ContactPoint",
    contactType: "Customer Support",
    email: "contacto@triarvon.com",
  },
  foundingDate: "2024",
  areaServed: {
    "@type": "Country",
    name: "CO",
  },
};

// WebSite Schema. Sin SearchAction (F4/T7): declaraba /blog?q= y el blog no tiene búsqueda.
const websiteSchema = {
  "@context": "https://schema.org",
  "@type": "WebSite",
  "@id": `${BASE_URL}/#website`,
  url: BASE_URL,
  name: "Triarvon",
  description: "Plataforma de desarrollo personal masculino y alto rendimiento",
  dateModified: new Date().toISOString().split("T")[0],
  publisher: {
    "@id": `${BASE_URL}/#organization`,
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="es"
      className={`${inter.variable} ${notoSans.variable} ${anton.variable}`}
    >
      <head>
        {/* Google Analytics (F3/A1): el id sigue en el HTML, pero gtag.js solo se pide y solo envía datos si la persona
            acepta las cookies analíticas (cookie_consent = "accepted"). Con "rejected" o sin elección, ninguna petición
            a Google. Con el consentimiento ya guardado se carga cuando el navegador está libre (PageSpeed, 24-nov-2026). */}
        {GA_MEASUREMENT_ID && (
          <script
            dangerouslySetInnerHTML={{
              __html: analyticsBootScript(GA_MEASUREMENT_ID),
            }}
          />
        )}
        {/* JSON-LD Schemas */}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(organizationSchema),
          }}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(websiteSchema),
          }}
        />
      </head>
      <body className="relative flex size-full min-h-screen flex-col bg-[#141414] text-white font-sans">
        <SectionBreadcrumbSchema />
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-[100] focus:rounded-lg focus:bg-white focus:px-4 focus:py-3 focus:text-black focus:font-bold"
        >
          Saltar al contenido
        </a>
        <Header />
        <main
          id="main-content"
          tabIndex={-1}
          className="flex-1 flex flex-col min-h-[calc(100vh-160px)] focus:outline-none"
        >
          {children}
        </main>
        <Footer />
        <CookieConsent />
        <Analytics />
      </body>
    </html>
  );
}
