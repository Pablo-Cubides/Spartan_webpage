/** Dominio público por defecto: el mismo que usan el SEO, el sitemap y llms.txt. */
const DEFAULT_SITE_URL = "https://www.triarvon.com";

/**
 * Base fija del servidor para construir URLs absolutas que salen hacia terceros (back_urls de MercadoPago).
 * Sale de NEXT_PUBLIC_SITE_URL, nunca del Host de la petición: un Host falso no puede desviar al comprador.
 * Si la variable falta o no es una URL http(s) válida, se usa el dominio público. Sin barra final.
 */
export function getSiteBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (configured) {
    try {
      const url = new URL(configured);
      if (url.protocol === "https:" || url.protocol === "http:")
        return url.origin;
    } catch {
      // URL mal formada: se usa el dominio público
    }
  }
  return DEFAULT_SITE_URL;
}
