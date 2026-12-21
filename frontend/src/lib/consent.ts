/**
 * Consentimiento de cookies analíticas (F3/A1).
 *
 * - Clave de localStorage: `cookie_consent`, con valor `"accepted"` o `"rejected"`. Cualquier otro valor (incluido el
 *   `"true"` que guardaba el aviso antiguo, que no ofrecía rechazar) cuenta como «sin elección» y el aviso se vuelve a
 *   mostrar.
 * - Google Analytics (gtag.js) solo se descarga y solo envía datos con `"accepted"`. Con `"rejected"` o sin elección no
 *   sale ninguna petición a Google: el script de gtag ni siquiera se pide.
 * - Al aceptar, el aviso emite el evento `triarvon:cookie-consent` (detail = "accepted" | "rejected") y el script de
 *   arranque carga GA en ese momento, sin recargar la página.
 * - Consent Mode v2: `analytics_storage` pasa a granted al aceptar; las señales de publicidad quedan siempre en denied
 *   (no usamos Google Ads).
 * - Al guardar `"rejected"` se borran las cookies de Google Analytics (`_ga` y `_ga_*`) que hubiera dejado una
 *   aceptación anterior, en el host y en cada dominio padre (p. ej. `.triarvon.com`), con path `/`. Antes se pasa
 *   `analytics_storage` a denied para que gtag (si ya estaba cargado) deje de escribirlas.
 * - Como gtag puede reescribir `_ga_<id>` al descargar la página (antes de la recarga), el script de arranque vuelve a
 *   borrarlas en cada carga con `"rejected"`, antes de que nada pueda cargar gtag (con `"rejected"` no se carga).
 */
export const CONSENT_STORAGE_KEY = "cookie_consent";
export const CONSENT_EVENT = "triarvon:cookie-consent";
export type ConsentValue = "accepted" | "rejected";

export function readConsent(
  storage: Pick<Storage, "getItem"> | undefined = globalThis.localStorage,
): ConsentValue | null {
  try {
    const value = storage?.getItem(CONSENT_STORAGE_KEY);
    return value === "accepted" || value === "rejected" ? value : null;
  } catch {
    return null;
  }
}

/** Nombres de las cookies de Google Analytics presentes en `document.cookie`: `_ga` y `_ga_<id>`. */
export function analyticsCookieNames(cookieString: string): string[] {
  return cookieString
    .split(";")
    .map((part) => part.split("=")[0].trim())
    .filter((name) => name === "_ga" || name.startsWith("_ga_"));
}

/**
 * Dominios en los que pudo quedar una cookie de GA para este host: el host y cada dominio padre con al menos dos
 * etiquetas (www.triarvon.com → www.triarvon.com, triarvon.com). GA la pone por defecto en el dominio más alto
 * posible (`.triarvon.com`). Con una IP o `localhost`, solo el host.
 */
export function cookieDomainsFor(hostname: string): string[] {
  if (!hostname.includes(".") || /^[\d.]+$/.test(hostname)) return [hostname];
  const labels = hostname.split(".");
  const domains: string[] = [];
  for (let i = 0; i <= labels.length - 2; i++)
    domains.push(labels.slice(i).join("."));
  return domains;
}

/** Borra `_ga` y `_ga_*`: una escritura caducada sin dominio (cookie del host) y otra por cada dominio, con path `/`. */
export function clearAnalyticsCookies(
  doc: Pick<Document, "cookie"> = document,
  hostname: string = window.location.hostname,
): void {
  const expired = "expires=Thu, 01 Jan 1970 00:00:00 GMT; max-age=0; path=/";
  for (const name of analyticsCookieNames(doc.cookie)) {
    doc.cookie = `${name}=; ${expired}`;
    for (const domain of cookieDomainsFor(hostname)) {
      doc.cookie = `${name}=; ${expired}; domain=.${domain}`;
    }
  }
}

export function saveConsent(value: ConsentValue): void {
  try {
    localStorage.setItem(CONSENT_STORAGE_KEY, value);
  } catch {
    // Sin localStorage (modo privado estricto): la elección vale solo para esta página.
  }
  if (value === "rejected") {
    try {
      const gtag = (
        window as unknown as { gtag?: (...args: unknown[]) => void }
      ).gtag;
      gtag?.("consent", "update", { analytics_storage: "denied" });
    } catch {
      // gtag ausente o roto: se borra igual.
    }
    try {
      clearAnalyticsCookies();
    } catch {
      // Sin acceso a document.cookie: no hay nada que borrar.
    }
  }
  window.dispatchEvent(new CustomEvent(CONSENT_EVENT, { detail: value }));
}

/**
 * Script inline del <head>. Deja el id de medición en el HTML (los detectores lo buscan), pero gtag.js solo se pide
 * tras aceptar: con el consentimiento ya guardado, cuando el navegador está libre después de cargar (para no competir
 * con el primer pintado); al aceptar en el aviso, en ese momento.
 */
export function analyticsBootScript(measurementId: string): string {
  const id = JSON.stringify(measurementId);
  const key = JSON.stringify(CONSENT_STORAGE_KEY);
  const event = JSON.stringify(CONSENT_EVENT);
  return `(function () {
  window.dataLayer = window.dataLayer || [];
  function gtag(){ window.dataLayer.push(arguments); }
  window.gtag = gtag;
  gtag('consent', 'default', { analytics_storage: 'denied', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' });
  var started = false;
  function cargar() {
    if (started) return;
    started = true;
    gtag('consent', 'update', { analytics_storage: 'granted' });
    gtag('js', new Date());
    gtag('config', ${id}, { page_path: window.location.pathname });
    var s = document.createElement('script');
    s.async = true;
    s.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(${id});
    document.head.appendChild(s);
  }
  function esperar() {
    if ('requestIdleCallback' in window) { window.requestIdleCallback(cargar, { timeout: 3000 }); }
    else { setTimeout(cargar, 2000); }
  }
  window.addEventListener(${event}, function (e) { if (e && e.detail === 'accepted') cargar(); });
  var guardado = null;
  try { guardado = window.localStorage.getItem(${key}); } catch (e) {}
  if (guardado === 'rejected') {
    // Restos de una aceptación anterior (gtag puede reescribir _ga_<id> al descargar la página): se borran al arrancar.
    try {
      var host = window.location.hostname;
      var dominios = [];
      if (host.indexOf('.') === -1 || /^[\\d.]+$/.test(host)) { dominios.push(host); }
      else { var partes = host.split('.'); for (var i = 0; i <= partes.length - 2; i++) dominios.push(partes.slice(i).join('.')); }
      var caducada = '=; expires=Thu, 01 Jan 1970 00:00:00 GMT; max-age=0; path=/';
      document.cookie.split(';').forEach(function (par) {
        var nombre = par.split('=')[0].trim();
        if (nombre !== '_ga' && nombre.indexOf('_ga_') !== 0) return;
        document.cookie = nombre + caducada;
        for (var j = 0; j < dominios.length; j++) document.cookie = nombre + caducada + '; domain=.' + dominios[j];
      });
    } catch (e) {}
  }
  if (guardado === 'accepted') {
    if (document.readyState === 'complete') { esperar(); }
    else { window.addEventListener('load', esperar); }
  }
})();`;
}
