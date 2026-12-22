import type { Metadata } from "next";
import { TWITTER_HANDLE } from "./social";

const BASE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://www.triarvon.com";

/** Imagen social por defecto (F4/T4): 1200×630, JPEG de 23 KB, sin espacios en la URL. Antes el logo PNG de 2 MB y 1254×1254. */
export const DEFAULT_OG_IMAGE = {
  url: `${BASE_URL}/og/triarvon-default.jpg`,
  width: 1200,
  height: 630,
  alt: "Triarvon",
};

/**
 * Open Graph propio de una página (F4/T5). En Next, el `openGraph` de una página sustituye entero al del layout raíz,
 * así que se repiten siteName, locale e imagen; sin esto og:url heredaba la portada.
 */
export function pageOpenGraph(config: {
  path: string;
  title: string;
  description: string;
  type?: "website" | "article" | "profile";
}): NonNullable<Metadata["openGraph"]> {
  return {
    type: config.type || "website",
    locale: "es_ES",
    siteName: "Triarvon",
    url: `${BASE_URL}${config.path}`,
    title: config.title,
    description: config.description,
    images: [DEFAULT_OG_IMAGE],
  };
}

/** Páginas privadas o de cuenta (F4/T2): fuera del índice y sin canonical heredado de la portada. */
export const PRIVATE_PAGE_ROBOTS: Metadata["robots"] = {
  index: false,
  follow: false,
  googleBot: { index: false, follow: false },
};

export interface PageMetadataConfig {
  title: string;
  description: string;
  keywords?: string[];
  author?: string;
  ogImage?: string;
  ogType?: "website" | "article";
  articlePublishedTime?: string;
  articleModifiedTime?: string;
  articleAuthor?: string;
  articleSection?: string;
  path: string;
  canonical?: string;
}

export function generatePageMetadata(config: PageMetadataConfig): Metadata {
  const canonical = config.canonical || `${BASE_URL}${config.path}`;
  const ogImage = config.ogImage || DEFAULT_OG_IMAGE.url;

  return {
    title: config.title,
    description: config.description,
    keywords: config.keywords,
    authors: config.author ? [{ name: config.author }] : undefined,

    openGraph: {
      title: config.title,
      description: config.description,
      type: config.ogType || "website",
      url: canonical,
      siteName: "Triarvon",
      images: [
        {
          url: ogImage,
          width: 1200,
          height: 630,
          alt: config.title,
        },
      ],
      ...(config.ogType === "article" && {
        publishedTime: config.articlePublishedTime,
        modifiedTime: config.articleModifiedTime,
        authors: config.articleAuthor ? [config.articleAuthor] : [],
        section: config.articleSection,
      }),
    },

    twitter: {
      card: "summary_large_image",
      title: config.title,
      description: config.description,
      images: [ogImage],
      creator: TWITTER_HANDLE,
    },

    alternates: {
      canonical,
    },

    robots: {
      index: true,
      follow: true,
    },
  };
}

// Helper for blog articles
export function generateArticleMetadata(config: {
  title: string;
  description: string;
  ogImage: string;
  publishedTime: string;
  modifiedTime: string;
  author: string;
  section: string;
  keywords: string[];
  path: string;
}): Metadata {
  return generatePageMetadata({
    title: config.title,
    description: config.description,
    keywords: config.keywords,
    author: config.author,
    ogImage: config.ogImage,
    ogType: "article",
    articlePublishedTime: config.publishedTime,
    articleModifiedTime: config.modifiedTime,
    articleAuthor: config.author,
    articleSection: config.section,
    path: config.path,
  });
}
