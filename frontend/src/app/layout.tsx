// app/layout.tsx
import "./globals.css";
import Footer from "@/components/Footer";
import Header from "@/components/Header";
import CookieConsent from "@/components/CookieConsent";
import SectionBreadcrumbSchema from "@/components/seo/SectionBreadcrumbSchema";
import { Inter, Noto_Sans } from "next/font/google";
import { assertEnvironment } from "@/lib/config/validate-env";
import type { Metadata, Viewport } from "next";
import { Analytics } from "@vercel/analytics/react";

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
    url: BASE_URL,
    siteName: "Triarvon",
    title: "Triarvon - Forja tu Potencial y Alto Rendimiento Masculino",
    description:
      "Herramientas de IA y comunidad para tu desarrollo personal masculino.",
    images: [
      {
        url: `${BASE_URL}/Triarvon/triarvon-logo-black-background.png`,
        width: 1200,
        height: 630,
        alt: "Triarvon - Forja tu Potencial",
        type: "image/png",
      },
    ],
  },

  // ==================== Twitter/X ====================
  twitter: {
    card: "summary_large_image",
    title: "Triarvon",
    description:
      "Plataforma de desarrollo personal masculino y alto rendimiento",
    images: [`${BASE_URL}/Triarvon/triarvon-logo-black-background.png`],
    creator: "@triarvon",
    site: "@triarvon",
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

  // ==================== Alternates ====================
  alternates: {
    canonical: BASE_URL,
    languages: {
      es: BASE_URL,
      "x-default": BASE_URL,
    },
  },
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
    "https://x.com/triarvon_club",
    "https://www.instagram.com/triarvon_club/",
    "https://www.facebook.com/profile.php?id=61569420803657",
    "https://www.tiktok.com/@triarvon_club",
  ],
  contactPoint: {
    "@type": "ContactPoint",
    contactType: "Customer Support",
  },
  foundingDate: "2024",
  areaServed: {
    "@type": "Country",
    name: "CO",
  },
};

// WebSite Schema with SearchAction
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
  potentialAction: [
    {
      "@type": "SearchAction",
      target: {
        "@type": "EntryPoint",
        urlTemplate: `${BASE_URL}/blog?q={search_term_string}`,
      },
      "query-input": "required name=search_term_string",
    },
  ],
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="es" className={`${inter.variable} ${notoSans.variable}`}>
      <head>
        {/* Google Analytics: el snippet (id y config) sigue en el HTML crudo para que los detectores lo vean, pero el
            archivo gtag/js (150 KB, la mitad sin usar, 3 tareas largas) se descarga cuando el navegador esta libre,
            despues de cargar la pagina, para no competir con el primer pintado (PageSpeed movil, 24-nov-2026). */}
        {GA_MEASUREMENT_ID && (
          <script
            dangerouslySetInnerHTML={{
              __html: `
                window.dataLayer = window.dataLayer || [];
                function gtag(){dataLayer.push(arguments);}
                gtag('js', new Date());
                gtag('config', '${GA_MEASUREMENT_ID}', { page_path: window.location.pathname });
                (function () {
                  var cargar = function () {
                    var s = document.createElement('script');
                    s.async = true;
                    s.src = 'https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}';
                    document.head.appendChild(s);
                  };
                  var esperar = function () {
                    if ('requestIdleCallback' in window) { requestIdleCallback(cargar, { timeout: 3000 }); }
                    else { setTimeout(cargar, 2000); }
                  };
                  if (document.readyState === 'complete') { esperar(); }
                  else { window.addEventListener('load', esperar); }
                })();
              `,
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
