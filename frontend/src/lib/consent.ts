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

export function saveConsent(value: ConsentValue): void {
  try {
    localStorage.setItem(CONSENT_STORAGE_KEY, value);
  } catch {
    // Sin localStorage (modo privado estricto): la elección vale solo para esta página.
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
  if (guardado === 'accepted') {
    if (document.readyState === 'complete') { esperar(); }
    else { window.addEventListener('load', esperar); }
  }
})();`;
}
