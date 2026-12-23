import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

/**
 * Imágenes sin el optimizador de Vercel (consumo, 23-dic-2026): las de Cloudinary con su loader (f_auto,q_auto,w_),
 * las de otros dominios sin optimizar, las locales con el optimizador. Se pinta el next/image real a través de
 * siteImageProps y se mira el marcado: mismo alt, mismas clases y tamaños, y ninguna URL de Cloudinary en /_next/image.
 * SiteImage es `<Image {...props} {...siteImageProps(props.src)} />`; aquí se pinta el next/image real con esas props
 * (fuera de webpack, el import de next/image dentro de SiteImage da el módulo, no el componente).
 */
const COVER = 'https://res.cloudinary.com/lv3hwy1f/image/upload/v1792086650/articulos/triarvon/entrenamiento-de-fuerza-en-casa-sin-gimnasio.jpg'

async function run() {
  // Lo que Next inyecta en el build: la configuración de imágenes real de next.config (dominios, tamaños, formatos)
  const nextConfig = (await import('../../next.config')).default
  const { imageConfigDefault } = await import('next/dist/shared/lib/image-config')
  const { ImageConfigContext } = await import('next/dist/shared/lib/image-config-context.shared-runtime')
  const imageConfig = { ...imageConfigDefault, ...nextConfig.images }
  ;(globalThis as { React?: unknown }).React = (await import('react')).default
  const React = (await import('react')).default
  const { renderToStaticMarkup: renderPlain } = await import('react-dom/server')
  const renderToStaticMarkup = (element: React.ReactElement) =>
    renderPlain(React.createElement(ImageConfigContext.Provider, { value: imageConfig as never }, element))
  const { cloudinaryLoader, imageDelivery, siteImageProps } = await import('../../src/lib/images/cloudinary-loader')
  // Con tsx (CJS), el default de next/image llega envuelto una vez más ({ default: forwardRef })
  const imageModule = (await import('next/image')).default as unknown as { default?: unknown; $$typeof?: unknown }
  const Image = (imageModule.$$typeof ? imageModule : imageModule.default) as typeof import('next/image').default
  type Props = Parameters<typeof Image>[0]
  const SiteImage = (props: Props) => React.createElement(Image, { ...props, ...siteImageProps(props.src) })
  const siteImageSource = fs.readFileSync(path.join(process.cwd(), 'src/components/SiteImage.tsx'), 'utf8')
  assert.ok(siteImageSource.includes('<Image {...props} {...siteImageProps(props.src)} />'), 'SiteImage aplica siteImageProps a next/image')

  // 1. Clasificación y loader
  assert.equal(imageDelivery(COVER), 'cloudinary')
  assert.equal(imageDelivery('https://res.cloudinary.com/x/image/upload/c_fill,w_300/v1/a.jpg'), 'cloudinary', 'Con transformaciones previas: Cloudinary')
  assert.equal(imageDelivery('https://res.cloudinary.com/x/video/upload/v1/a.mp4'), 'remote', 'Vídeo de Cloudinary: no es imagen/upload')
  assert.equal(imageDelivery('https://cuenta.r2.cloudflarestorage.com/foto.jpg?X-Amz-Signature=abc'), 'remote')
  assert.equal(imageDelivery('https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=x'), 'remote')
  assert.equal(imageDelivery('/og/triarvon-default.jpg'), 'local')
  assert.equal(imageDelivery('/Logo triarvon club - sin fondo.webp'), 'local')
  assert.equal(
    cloudinaryLoader({ src: COVER, width: 828 }),
    'https://res.cloudinary.com/lv3hwy1f/image/upload/f_auto,q_auto,w_828/v1792086650/articulos/triarvon/entrenamiento-de-fuerza-en-casa-sin-gimnasio.jpg',
  )
  assert.equal(
    cloudinaryLoader({ src: 'https://res.cloudinary.com/x/image/upload/c_fill,w_300/v1/a.jpg', width: 640 }),
    'https://res.cloudinary.com/x/image/upload/f_auto,q_auto,w_640/c_fill,w_300/v1/a.jpg',
    'Encadena con las transformaciones que ya traiga',
  )

  // 2. El marcado: igual que <Image> salvo las URL
  const attrs = (html: string) => {
    const tag = html.match(/<img[^>]*>/)![0]
    const get = (name: string) => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1]
    return { tag, alt: get('alt'), className: get('class'), sizes: get('sizes'), src: get('src'), srcSet: get('srcSet'), style: get('style') }
  }
  const props = { src: COVER, alt: 'Portada de prueba', fill: true, className: 'object-cover', sizes: '(max-width: 768px) 100vw, 33vw' }
  const before = attrs(renderToStaticMarkup(React.createElement(Image, props)))
  const after = attrs(renderToStaticMarkup(React.createElement(SiteImage, props as Props)))
  assert.ok(before.src!.startsWith('/_next/image?url='), 'Control: <Image> sola pasa por /_next/image')
  assert.ok(!after.tag.includes('/_next/image'), 'Cloudinary: nada pasa por el optimizador de Vercel')
  const widths = after.srcSet!.split(/,\s+/)
  assert.ok(widths.length >= 2 && widths.every((entry) => /^https:\/\/res\.cloudinary\.com\/lv3hwy1f\/image\/upload\/f_auto,q_auto,w_\d+\/v1792086650\/.+ \d+w$/.test(entry)), `srcset de Cloudinary con f_auto,q_auto,w_: ${after.srcSet}`)
  assert.equal(widths.length, before.srcSet!.split(/,\s+/).length, 'Los mismos anchos que antes')
  for (const key of ['alt', 'className', 'sizes', 'style'] as const) assert.equal(after[key], before[key], `${key} igual que con <Image>`)

  const remote = attrs(renderToStaticMarkup(React.createElement(SiteImage, { src: 'https://cuenta.r2.cloudflarestorage.com/foto.jpg', alt: 'Foto subida', width: 0, height: 0, sizes: '100vw' })))
  assert.equal(remote.src, 'https://cuenta.r2.cloudflarestorage.com/foto.jpg', 'Otro dominio: la URL tal cual (sin optimizador)')
  assert.equal(remote.srcSet, undefined)
  assert.equal(remote.alt, 'Foto subida')

  const local = attrs(renderToStaticMarkup(React.createElement(SiteImage, { src: '/og/triarvon-default.jpg', alt: 'Portada por defecto', fill: true, sizes: '33vw' })))
  assert.ok(local.src!.startsWith('/_next/image?url=%2Fog%2Ftriarvon-default.jpg'), 'Local: sigue con el optimizador (los originales pesan mucho)')

  // 3. Las imágenes que pueden venir de fuera usan SiteImage (portadas, subidas de los asesores, avatar, QR)
  const uses: Array<[string, number]> = [
    ['src/app/page.tsx', 1], ['src/app/blog/page.tsx', 2], ['src/app/herramientas/asesor-estilo/page.tsx', 2],
    ['src/app/herramientas/asesor-forma-cara/page.tsx', 1], ['src/app/perfil/page.tsx', 1], ['src/components/LinktreeView.tsx', 1],
  ]
  for (const [file, count] of uses) {
    const source = fs.readFileSync(path.join(process.cwd(), file), 'utf8')
    assert.equal((source.match(/<SiteImage\b/g) ?? []).length, count, `${file}: ${count} <SiteImage>`)
  }

  console.log('Images: Cloudinary via its loader (f_auto,q_auto,w_) with the same srcset widths, other hosts unoptimized, local files still optimized; same alt, class, sizes and style')
}

run().then(
  () => process.exit(0),
  (error) => {
    console.error(error)
    process.exit(1)
  },
)
