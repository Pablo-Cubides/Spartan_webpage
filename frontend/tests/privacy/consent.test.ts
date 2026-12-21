import assert from 'node:assert/strict'
import vm from 'node:vm'

/**
 * F3/A1: Google Analytics solo con consentimiento. Ejecuta el script de arranque REAL (el que va en el <head>) en un
 * entorno mínimo de navegador y cuenta qué scripts de Google pide la página. También comprueba la CSP real de
 * next.config.ts contra los dominios de la guía de Google (GA4 sin funciones de publicidad).
 */

type Listener = (event: { detail?: unknown }) => void

function browser(stored: string | null, readyState: 'loading' | 'complete' = 'complete') {
  const appended: string[] = []
  const listeners: Record<string, Listener[]> = {}
  const idle: Array<() => void> = []
  const store = new Map<string, string>()
  if (stored !== null) store.set('cookie_consent', stored)
  const window: Record<string, unknown> = {
    location: { pathname: '/blog' },
    localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) },
    addEventListener: (type: string, fn: Listener) => (listeners[type] ??= []).push(fn),
    requestIdleCallback: (fn: () => void) => idle.push(fn),
  }
  const document = {
    readyState,
    head: { appendChild: (el: { src: string }) => appended.push(el.src) },
    createElement: () => ({ src: '', async: false }),
  }
  const context = vm.createContext({ window, document, setTimeout, encodeURIComponent })
  return {
    run: (code: string) => vm.runInContext(code, context),
    fire: (type: string, detail?: unknown) => (listeners[type] ?? []).forEach((fn) => fn({ detail })),
    flushIdle: () => idle.splice(0).forEach((fn) => fn()),
    appended,
    dataLayer: () => (window.dataLayer as IArguments[]).map((args) => Array.from(args)),
  }
}

export async function runConsentTest() {
  const { analyticsBootScript, CONSENT_EVENT, CONSENT_STORAGE_KEY, readConsent } = await import('../../src/lib/consent')
  assert.equal(CONSENT_STORAGE_KEY, 'cookie_consent')
  const script = analyticsBootScript('G-TEST123')
  const isGtag = (src: string) => src.startsWith('https://www.googletagmanager.com/gtag/js?id=G-TEST123')

  // Sin elección, con «Rechazar» y con el valor antiguo "true": ninguna petición a Google
  for (const stored of [null, 'rejected', 'true']) {
    const b = browser(stored)
    b.run(script)
    b.fire('load')
    b.flushIdle()
    assert.deepEqual(b.appended, [], `A1: con cookie_consent=${stored} no se pide gtag.js`)
    assert.ok(
      !b.dataLayer().some((args) => args[0] === 'config'),
      `A1: con cookie_consent=${stored} no se configura GA`,
    )
    const consentDefault = b.dataLayer().find((args) => args[0] === 'consent' && args[1] === 'default')
    assert.equal((consentDefault?.[2] as Record<string, string>)?.analytics_storage, 'denied', 'Consent Mode: denied por defecto')
    // Un evento de rechazo tampoco carga nada
    b.fire(CONSENT_EVENT, 'rejected')
    assert.deepEqual(b.appended, [], 'A1: el evento de rechazo no carga GA')
  }

  // Consentimiento ya guardado: gtag.js una vez, cuando el navegador está libre tras cargar la página
  const saved = browser('accepted', 'loading')
  saved.run(script)
  assert.deepEqual(saved.appended, [], 'Antes de cargar la página no se pide nada (rendimiento)')
  saved.fire('load')
  saved.flushIdle()
  assert.equal(saved.appended.length, 1, 'A1: con "accepted" se pide gtag.js')
  assert.ok(isGtag(saved.appended[0]))
  const update = saved.dataLayer().find((args) => args[0] === 'consent' && args[1] === 'update')
  assert.deepEqual(JSON.parse(JSON.stringify(update?.[2])), { analytics_storage: 'granted' }, 'Consent Mode: solo analytics_storage pasa a granted')
  assert.ok(saved.dataLayer().some((args) => args[0] === 'config' && args[1] === 'G-TEST123'))

  // Aceptar en el aviso: carga en ese momento, una sola vez aunque se repita el evento
  const live = browser(null)
  live.run(script)
  live.fire(CONSENT_EVENT, 'accepted')
  live.fire(CONSENT_EVENT, 'accepted')
  assert.equal(live.appended.length, 1, 'A1: al aceptar se carga GA sin recargar, una sola vez')

  // Lectura de la elección: solo "accepted" o "rejected" cuentan
  const storage = (v: string | null) => ({ getItem: () => v })
  assert.equal(readConsent(storage('accepted')), 'accepted')
  assert.equal(readConsent(storage('rejected')), 'rejected')
  assert.equal(readConsent(storage('true')), null, 'El "true" del aviso antiguo (sin opción de rechazar) vuelve a preguntar')
  assert.equal(readConsent({ getItem: () => { throw new Error('bloqueado') } }), null)

  // CSP real: dominios de GA4 (guía de Google, sin funciones de publicidad)
  const nextConfig = (await import('../../next.config')).default
  const rules = await nextConfig.headers!()
  const csp = rules.flatMap((r) => r.headers).find((h) => h.key === 'Content-Security-Policy')!.value
  const directive = (name: string) => csp.split(';').map((d) => d.trim()).find((d) => d.startsWith(`${name} `))!.split(/\s+/)
  assert.ok(directive('script-src').includes('https://www.googletagmanager.com'), 'CSP script-src: googletagmanager')
  for (const host of ['https://www.googletagmanager.com', 'https://*.google-analytics.com']) {
    assert.ok(directive('img-src').includes(host), `CSP img-src: ${host}`)
  }
  for (const host of ['https://www.googletagmanager.com', 'https://*.google-analytics.com', 'https://*.google.com']) {
    assert.ok(directive('connect-src').includes(host), `CSP connect-src: ${host}`)
  }

  console.log('Consent tests passed (A1: no Google requests without "accepted"; GA4 CSP hosts)')
}

runConsentTest().catch((error) => {
  console.error(error)
  process.exit(1)
})
