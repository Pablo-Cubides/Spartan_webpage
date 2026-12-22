import assert from 'node:assert/strict'

/**
 * La CSP permite el iframe del authDomain de Firebase (signInWithPopup). Sin él, el inicio de sesión con Google
 * fallaba en producción con auth/popup-closed-by-user: «Framing 'https://spartan-abf01.firebaseapp.com/' violates …
 * frame-src 'self' https://js.stripe.com https://hooks.stripe.com».
 * Lee la cabecera real que produce next.config.ts.
 */

async function frameSrc(): Promise<string[]> {
  const nextConfig = (await import('../../next.config')).default
  const rules = await nextConfig.headers!()
  const csp = rules.flatMap((r) => r.headers).find((h) => h.key === 'Content-Security-Policy')!.value
  return csp
    .split(';')
    .map((d) => d.trim())
    .find((d) => d.startsWith('frame-src '))!
    .split(/\s+/)
    .slice(1)
}

export async function runCspFirebaseAuthTest() {
  const { firebaseAuthFrameOrigin, DEFAULT_FIREBASE_AUTH_DOMAIN } = await import('../../src/lib/security/firebaseAuthFrame')

  // La CSP real lleva el authDomain configurado
  process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN = 'spartan-abf01.firebaseapp.com'
  const directive = await frameSrc()
  assert.ok(directive.includes('https://spartan-abf01.firebaseapp.com'), `frame-src incluye el authDomain (${directive.join(' ')})`)
  assert.ok(directive.includes("'self'"), "frame-src conserva 'self'")
  // R1 (pagos solo con MercadoPago): Stripe no se carga, así que sus dominios no están en la CSP
  for (const removed of ['https://js.stripe.com', 'https://hooks.stripe.com']) {
    assert.ok(!directive.includes(removed), `frame-src no incluye ${removed}`)
  }

  // Se lee de la variable que usa Firebase (otro proyecto o dominio propio → ese dominio)
  assert.equal(firebaseAuthFrameOrigin({ NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: 'auth.triarvon.com' }), 'https://auth.triarvon.com')
  assert.equal(firebaseAuthFrameOrigin({ NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: ' https://Otro-Proyecto.firebaseapp.com/ ' }), 'https://otro-proyecto.firebaseapp.com')
  // Sin variable, o con un valor que no es un host (no se puede inyectar otra directiva), el del proyecto actual
  for (const value of [undefined, '', 'evil.com; script-src *', 'https://x.firebaseapp.com/path']) {
    assert.equal(
      firebaseAuthFrameOrigin({ NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: value }),
      `https://${DEFAULT_FIREBASE_AUTH_DOMAIN}`,
      `valor ${JSON.stringify(value)} → authDomain por defecto`,
    )
  }

  console.log('CSP Firebase auth test passed (frame-src allows the authDomain iframe for signInWithPopup)')
}

runCspFirebaseAuthTest().catch((error) => {
  console.error(error)
  process.exit(1)
})
