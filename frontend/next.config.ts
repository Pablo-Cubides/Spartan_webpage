import type { NextConfig } from "next";
import { ARTICLE_MOVES, ARTICLE_REDIRECTS, TOOL_REDIRECTS } from "./src/lib/blog/retired";
import { firebaseAuthFrameOrigin } from "./src/lib/security/firebaseAuthFrame";

const nextConfig: NextConfig = {
  // Production mode settings
  reactStrictMode: true,
  
  // Image optimization
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "res.cloudinary.com",
      },
      {
        protocol: "https",
        hostname: "i.pravatar.cc",
      },
      {
        protocol: "https",
        hostname: "*.r2.cloudflarestorage.com",
      },
      {
        protocol: "https",
        hostname: "*.supabase.co",
      },
      {
        protocol: "https",
        hostname: "lh3.googleusercontent.com",
      },
      {
        protocol: "https",
        hostname: "replicate.delivery",
      },
      {
        protocol: "https",
        hostname: "images.unsplash.com",
      },
    ],
    deviceSizes: [640, 750, 828, 1080, 1200, 1920, 2048, 3840],
    imageSizes: [16, 32, 48, 64, 96, 128, 256, 384],
    minimumCacheTTL: 60 * 60 * 24 * 365, // 1 año
    formats: ["image/avif", "image/webp"],
  },

  // Strip console.log in production builds (keeps error/warn)
  compiler: {
    removeConsole: process.env.NODE_ENV === "production"
      ? { exclude: ["error", "warn"] }
      : false,
  },

  // Security headers and optimizations
  headers: async () => [
    {
      source: "/:path*",
      headers: [
        {
          key: "X-DNS-Prefetch-Control",
          value: "on",
        },
        {
          key: "X-Frame-Options",
          value: "DENY",
        },
        {
          key: "X-Content-Type-Options",
          value: "nosniff",
        },
        {
          key: "X-XSS-Protection",
          value: "1; mode=block",
        },
        {
          key: "Referrer-Policy",
          value: "strict-origin-when-cross-origin",
        },
        {
          key: "Permissions-Policy",
          value: "camera=(self), microphone=(), geolocation=()",
        },
        // CSP de Google Analytics 4 sin funciones de publicidad (F3/A1), según la guía de Google
        // https://developers.google.com/tag-platform/security/guides/csp : script www.googletagmanager.com;
        // img www.googletagmanager.com y *.google-analytics.com; connect además *.google.com (incluye
        // region1.analytics.google.com y www.google.com).
        {
          key: "Content-Security-Policy",
          value: [
            "default-src 'self'",
            "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://apis.google.com https://www.googletagmanager.com https://js.braintreegateway.com",
            "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
            "font-src 'self' https://fonts.gstatic.com",
            "img-src 'self' data: blob: https://www.googletagmanager.com https://*.google-analytics.com https://res.cloudinary.com https://lh3.googleusercontent.com https://i.pravatar.cc https://images.unsplash.com https://replicate.delivery https://*.supabase.co https://*.r2.cloudflarestorage.com",
            "connect-src 'self' https://www.googletagmanager.com https://*.google-analytics.com https://*.google.com https://*.googleapis.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com https://*.supabase.co https://*.upstash.io https://api.openai.com https://generativelanguage.googleapis.com https://api.brevo.com",
            // authDomain de Firebase: sin él, signInWithPopup se queda sin resultado (auth/popup-closed-by-user)
            `frame-src 'self' ${firebaseAuthFrameOrigin()}`,
            "media-src 'self'",
            "object-src 'none'",
            "base-uri 'self'",
            "form-action 'self'",
          ].join("; "),
        },
      ],
    },
    {
      source: "/api/:path*",
      headers: [
        {
          key: "Cache-Control",
          value: "no-store",
        },
      ],
    },
  ],

  // Rewrites for API routes
  rewrites: async () => ({
    beforeFiles: [
      {
        source: "/api/v1/:path*",
        destination: "/api/:path*",
      },
      // Sitemap y llms se generan en rutas normales para poder invalidarlas con revalidatePath sobre el destino
      // al publicar o pausar (lib/seo/revalidate.ts).
      { source: "/sitemap.xml", destination: "/seo/sitemap" },
      { source: "/llms.txt", destination: "/seo/llms" },
      { source: "/llms-full.txt", destination: "/seo/llms-full" },
      // F4/T6: URL canonica del coach servida por la carpeta couch_triarvono (ver redirects).
      { source: "/herramientas/coach-triarvon", destination: "/herramientas/couch_triarvono" },
    ],
  }),

  // Permanent redirects for rebranded and legacy URLs
  redirects: async () => [
    ...ARTICLE_REDIRECTS.map((entry) => ({ source: entry.from, destination: entry.to, permanent: true })),
    ...ARTICLE_MOVES.map((entry) => ({ source: entry.from, destination: entry.to, permanent: true })),
    ...TOOL_REDIRECTS.map((entry) => ({ source: entry.from, destination: entry.to, permanent: true })),
    // F4/T6: la URL publica del coach es /herramientas/coach-triarvon. La carpeta sigue siendo couch_triarvono (de
    // ella cuelgan las API del chat, /herramientas/couch_triarvono/api/*, que no cambian); la pagina vieja redirige.
    ...[
      "/herramientas/couch_spartano",
      "/herramientas/coach_spartano",
      "/herramientas/coach_triarvono",
      "/herramientas/couch_triarvono",
    ].map((source) => ({ source, destination: "/herramientas/coach-triarvon", permanent: true })),
  ],

  // Environment variables
  env: {
    NEXT_PUBLIC_APP_NAME: "Triarvon Club",
    NEXT_PUBLIC_APP_VERSION: process.env.npm_package_version || "1.0.0",
  },

  // Los artículos del blog se leen de src/content/blog/*.md al generar y al regenerar las páginas (lib/blog/static-data.ts):
  // tienen que ir dentro de las funciones, también las que regeneran el blog cada 6 h.
  outputFileTracingIncludes: {
    "/**/*": ["./src/content/blog/*.md"],
  },

  // Vercel analytics
  experimental: {
    optimizePackageImports: ["@/components", "@/lib"],
  },
};

export default nextConfig;
