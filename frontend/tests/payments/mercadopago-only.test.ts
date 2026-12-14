import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import React, { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { NextRequest } from 'next/server'

/**
 * Pagos solo con MercadoPago (docs/adr/004-mercadopago-only.md, docs/specs/pagos/spec.md).
 * Sin BD ni red: cualquier petición externa no prevista hace fallar la prueba.
 *  1. Ruta real POST /api/credits/buy-stripe: 404 con la bandera apagada (control: con la bandera
 *     encendida la misma petición ya no da 404, sino 401 por falta de sesión).
 *  2. Render de las piezas del checkout: no aparece Stripe ni USD, solo COP.
 *  3. La preferencia que se envía a MercadoPago lleva currency_id 'COP' en cada ítem (D11).
 */
export async function runMercadoPagoOnlyTest() {
  const saved = {
    HARNESS_FF_SDK_KEY: process.env.HARNESS_FF_SDK_KEY,
    MERCADOPAGO_ACCESS_TOKEN: process.env.MERCADOPAGO_ACCESS_TOKEN,
  }
  delete process.env.HARNESS_FF_SDK_KEY // sin Harness se aplican los valores por defecto de flags.ts
  const originalFetch = globalThis.fetch
  let sentPreference: { items?: Array<Record<string, unknown>> } | null = null
  globalThis.fetch = async (input, init) => {
    const url = String(input instanceof Request ? input.url : input)
    if (url === 'https://api.mercadopago.com/checkout/preferences') {
      sentPreference = JSON.parse(String(init?.body || '{}'))
      return Response.json({ id: 'pref-test', init_point: 'https://example.invalid/pay' })
    }
    throw new Error(`Unexpected external request in MercadoPago-only test: ${url}`)
  }

  try {
    const { FLAGS, defaults } = await import('../../src/lib/feature-flags/flags')
    assert.equal(defaults[FLAGS.PAYMENT_STRIPE_ENABLED], false, 'Stripe apagado por defecto')

    // 1. Ruta real de compra con Stripe
    const route = await import('../../src/app/api/credits/buy-stripe/route')
    const call = () =>
      route.POST(
        new NextRequest('http://localhost/api/credits/buy-stripe', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ package_id: 1, back_urls: { success: 'http://localhost/ok', cancel: 'http://localhost/ko' } }),
        }),
      )
    assert.equal((await call()).status, 404, 'Con la bandera apagada, buy-stripe responde 404')
    defaults[FLAGS.PAYMENT_STRIPE_ENABLED] = true
    try {
      const status = (await call()).status
      assert.notEqual(status, 404, 'Control: con la bandera encendida la ruta vuelve a atender')
      assert.equal(status, 401, 'Control: con la bandera encendida pide sesión')
    } finally {
      defaults[FLAGS.PAYMENT_STRIPE_ENABLED] = false
    }

    // 2. Render del checkout
    // tsx compila el JSX con el transform clásico: el componente necesita React en el ámbito global.
    ;(globalThis as { React?: typeof React }).React = React
    const { PackageCard, CheckoutSummary } = await import('../../src/components/buy-credits/checkout-parts')
    const pkg = { id: 2, name: 'Paquete Guerrero', credits: 300, price: 30000 }
    const html =
      renderToStaticMarkup(createElement(PackageCard, { pkg, selected: false, popular: true })) +
      renderToStaticMarkup(createElement(CheckoutSummary, { pkg }))
    assert.match(html, /30\.000 COP/, 'Se muestra el precio en COP')
    assert.match(html, /MercadoPago/, 'El método de pago es MercadoPago')
    assert.doesNotMatch(html, /stripe/i, 'No aparece Stripe')
    assert.doesNotMatch(html, /USD/, 'No aparecen precios en USD')
    const component = fs.readFileSync(path.join('src', 'components', 'BuyCredits.tsx'), 'utf8')
    assert.doesNotMatch(component, /stripe/i, 'BuyCredits no llama a buy-stripe ni ofrece Stripe')
    assert.doesNotMatch(component, /USD|usdCents/, 'BuyCredits no muestra USD')

    // 3. Preferencia de MercadoPago en COP
    process.env.MERCADOPAGO_ACCESS_TOKEN = 'local-test-only'
    const { createPreference } = await import('../../src/lib/server/mercadopago')
    await createPreference(
      [{ title: pkg.name, quantity: 1, unit_price: pkg.price }],
      { success: 'http://localhost/ok', failure: 'http://localhost/ko' },
      'purchase-1',
    )
    assert.ok(sentPreference, 'Se envió la preferencia')
    const items = (sentPreference as { items?: Array<Record<string, unknown>> }).items || []
    assert.equal(items.length, 1)
    assert.equal(items[0].currency_id, 'COP', 'La preferencia cobra en COP')
    assert.equal(items[0].unit_price, 30000, 'El importe es el precio del paquete en COP')

    console.log('MercadoPago-only tests passed (buy-stripe 404, checkout COP only, preference currency COP)')
  } finally {
    globalThis.fetch = originalFetch
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  }
}

runMercadoPagoOnlyTest().then(
  () => process.exit(0),
  (error) => {
    console.error(error)
    process.exit(1)
  },
)
