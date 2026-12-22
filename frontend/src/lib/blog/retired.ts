// Articulos retirados o renombrados el 2026-10-19 (Page Review profundo + Search Console).
// El generador viejo publico el mismo articulo 2-3 veces, una con la tilde convertida en guion
// ("c-mo-vestir-bien"). Cada copia redirige con 301 a la version que se conserva, para no perder
// el ranking ni dejar enlaces rotos. Los articulos estaticos (static-*) no se pueden pausar desde la API:
// salen de las listas y del sitemap por estar aqui.

export const ARTICLE_REDIRECTS: ReadonlyArray<{ from: string; to: string }> = [
  // 2026-12-22 (plan del blog aprobado por Andrés): 6 uniones. El texto del origen pasó al destino y el origen redirige
  // con 308. Las redirecciones antiguas que apuntaban a estos orígenes (rutina de mañana, sistema Spartan, fuerza 40)
  // se cambiaron para ir directas al destino final, en un solo salto.
  {
    from: "/blog/entrenamiento-y-energia-fisica/entrenamiento-de-fuerza-hombres-40-anos-guia-para-ganar-musculo-sin-lesionarte",
    to: "/blog/entrenamiento-y-energia-fisica/entrenamiento-fuerza-hombres-40-anos",
  },
  {
    from: "/blog/mentalidad-y-disciplina/como-construir-una-rutina-de-manana-masculina-en-5-pasos-que-si-puedas-cumplir",
    to: "/blog/productividad-y-gestion-del-tiempo/rutina-matutina-inquebrantable",
  },
  {
    from: "/blog/mentalidad-y-disciplina/rutina-matutina-hombres-productivos",
    to: "/blog/productividad-y-gestion-del-tiempo/rutina-matutina-inquebrantable",
  },
  {
    from: "/blog/mentalidad-y-disciplina/como-dejar-de-procrastinar-trabajo-remoto",
    to: "/blog/mentalidad-y-disciplina/como-vencer-procrastinacion-hombres",
  },
  {
    from: "/blog/mentalidad-y-disciplina/el-sistema-spartan-de-disciplina-como-ser-constante-cuando-se-acaba-la-motivacion",
    to: "/blog/mentalidad-y-disciplina/disciplina-mental-como-espartano",
  },
  {
    from: "/blog/mentalidad-y-disciplina/como-proyectar-seguridad-al-hablar",
    to: "/blog/mentalidad-y-disciplina/regla-7-38-55-comunicacion-seguridad-voz",
  },
  // 2026-12-14 (encargo 4f, confirmado por el dueño): dos estáticos competían con artículos de la BD sobre el mismo tema.
  // Su contenido único pasó a los artículos que quedan (ids 37 y 31) y redirigen ahí con 308.
  {
    from: "/blog/mentalidad-y-disciplina/hacer-amigos-hombres-adultos-valores",
    to: "/blog/mentalidad-y-disciplina/la-soledad-masculina-por-que-necesitas-un-circulo-de-hierro-y-como-crearlo",
  },
  {
    from: "/blog/mentalidad-y-disciplina/como-ser-mas-disciplinado-en-la-vida",
    to: "/blog/mentalidad-y-disciplina/disciplina-mental-como-espartano",
  },
  // 2026-11-24: dos pares de articulos competian por la misma busqueda. La guia de moda (1.700 palabras) absorbe a la mas corta
  // (sus secciones de oficina a vida social y plan de accion pasaron a la guia) y "barba segun forma de rostro" absorbe a
  // "estilos de barba segun forma de cara", que ya estaba en "rastreada, sin indexar".
  {
    from: "/blog/estilo-y-presencia/moda-masculina-colombia-guia-clima-ciudad-ocasion",
    to: "/blog/estilo-y-presencia/guia-moda-masculina-colombia-estilo-elegancia-clima",
  },
  {
    from: "/blog/estilo-y-presencia/estilos-de-barba-para-cara-redonda-cuadrada",
    to: "/blog/estilo-y-presencia/barba-segun-forma-de-rostro",
  },
  // 2026-11-03: dos articulos competian por "traje con zapatillas blancas". Se unifican en el que ya posicionaba (las 3 reglas
  // y la pregunta de la boda pasaron a ese articulo) y el otro redirige con 301.
  {
    from: "/blog/estilo-y-presencia/zapatillas-blancas-y-traje-se-puede-3-reglas-para-no-verte-ridiculo",
    to: "/blog/estilo-y-presencia/como-combinar-zapatillas-con-ropa-formal-hombre",
  },
  {
    from: "/blog/entrenamiento-y-energia-fisica/rutina-corta-de-ejercicios-para-hombres-sin-tiempo-20-minutos",
    to: "/blog/entrenamiento-y-energia-fisica/rutina-corta-ejercicios-hombres-sin-tiempo",
  },
  {
    from: "/blog/entrenamiento-y-energia-fisica/mejores-suplementos-gimnasio-hombres-principiantes-creatina-y-proteina",
    to: "/blog/entrenamiento-y-energia-fisica/mejores-suplementos-gimnasio-hombres-principiantes",
  },
  {
    from: "/blog/entrenamiento-y-energia-fisica/mejores-suplementos-gimnasio-hombres-principiantes-creatina-y-prote-na",
    to: "/blog/entrenamiento-y-energia-fisica/mejores-suplementos-gimnasio-hombres-principiantes",
  },
  {
    from: "/blog/estilo-y-presencia/como-vestir-bien-para-la-oficina-con-solo-7-prendas-basicas-armario-capsula-hombre",
    to: "/blog/estilo-y-presencia/ropa-oficina-hombre-casual-elegante",
  },
  {
    from: "/blog/estilo-y-presencia/c-mo-vestir-bien-para-la-oficina-con-solo-7-prendas-b-sicas-armario-c-psula-hombre",
    to: "/blog/estilo-y-presencia/ropa-oficina-hombre-casual-elegante",
  },
  {
    from: "/blog/mentalidad-y-disciplina/rutina-de-manana-para-hombres-exitosos",
    to: "/blog/productividad-y-gestion-del-tiempo/rutina-matutina-inquebrantable",
  },
  {
    from: "/blog/mentalidad-y-disciplina/c-mo-construir-una-rutina-de-ma-ana-masculina-en-5-pasos-que-s-puedas-cumplir",
    to: "/blog/productividad-y-gestion-del-tiempo/rutina-matutina-inquebrantable",
  },
  {
    from: "/blog/estilo-y-presencia/zapatillas-blancas-y-traje-se-puede-3-reglas-para-no-verte-rid-culo",
    to: "/blog/estilo-y-presencia/como-combinar-zapatillas-con-ropa-formal-hombre",
  },
  {
    from: "/blog/productividad-y-gestion-del-tiempo/URL",
    to: "/blog/productividad-y-gestion-del-tiempo/como-usar-chatgpt-o-ia-para-hacer-tu-trabajo-aburrido-en-la-mitad-de-tiempo",
  },
  {
    from: "/blog/productividad-y-gestion-del-tiempo/c-mo-usar-chatgpt-o-ia-para-hacer-tu-trabajo-aburrido-en-la-mitad-de-tiempo",
    to: "/blog/productividad-y-gestion-del-tiempo/como-usar-chatgpt-o-ia-para-hacer-tu-trabajo-aburrido-en-la-mitad-de-tiempo",
  },
  {
    from: "/blog/productividad-y-gestion-del-tiempo/herramientas-inteligencia-artificial-productividad-trabajo",
    to: "/blog/productividad-y-gestion-del-tiempo/como-usar-chatgpt-o-ia-para-hacer-tu-trabajo-aburrido-en-la-mitad-de-tiempo",
  },
  {
    from: "/blog/productividad-y-gestion-del-tiempo/trabajo-profundo-deep-work-c-mo-lograr-en-2-horas-lo-que-antes-hac-as-en-8",
    to: "/blog/productividad-y-gestion-del-tiempo/trabajo-profundo-deep-work-como-lograr-en-2-horas-lo-que-antes-hacias-en-8",
  },
  {
    from: "/blog/productividad-y-gestion-del-tiempo/tecnicas-de-concentracion-para-estudiar-y-trabajar",
    to: "/blog/productividad-y-gestion-del-tiempo/trabajo-profundo-deep-work-como-lograr-en-2-horas-lo-que-antes-hacias-en-8",
  },
  {
    from: "/blog/productividad-y-gestion-del-tiempo/rutina-de-noche-para-dormir-mejor-hombres",
    to: "/blog/productividad-y-gestion-del-tiempo/rutina-de-noche-para-dormir-mejor-el-protocolo-para-apagar-tu-cerebro",
  },
  {
    from: "/blog/mentalidad-y-disciplina/la-regla-de-los-5-segundos-para-controlar-la-ira-y-el-estr-s-en-el-trabajo",
    to: "/blog/mentalidad-y-disciplina/la-regla-de-los-5-segundos-para-controlar-la-ira-y-el-estres-en-el-trabajo",
  },
  {
    from: "/blog/mentalidad-y-disciplina/ejercicios-estoicismo-control-emociones",
    to: "/blog/mentalidad-y-disciplina/la-regla-de-los-5-segundos-para-controlar-la-ira-y-el-estres-en-el-trabajo",
  },
  {
    from: "/blog/entrenamiento-y-energia-fisica/entrenamiento-de-fuerza-hombres-40-a-os-gu-a-para-ganar-m-sculo-sin-lesionarte",
    to: "/blog/entrenamiento-y-energia-fisica/entrenamiento-fuerza-hombres-40-anos",
  },
  {
    from: "/blog/mentalidad-y-disciplina/el-sistema-spartan-de-disciplina-c-mo-ser-constante-cuando-se-acaba-la-motivaci-n",
    to: "/blog/mentalidad-y-disciplina/disciplina-mental-como-espartano",
  },
  {
    from: "/blog/estilo-y-presencia/barba-de-3-d-as-vs-barba-completa-cu-l-te-favorece-seg-n-tu-tipo-de-cara",
    to: "/blog/estilo-y-presencia/barba-de-3-dias-vs-barba-completa-cual-te-favorece-segun-tu-tipo-de-cara",
  },
  {
    from: "/blog/estilo-y-presencia/asesora-de-vestimenta-personalizada-gua-completa-con-ia-para-hombres-modernos-",
    to: "/herramientas/asesor-estilo",
  },
  {
    from: "/blog/estilo-y-presencia/el-corte-perfecto-cmo-elegir-cabello-y-barba-segn-tu-forma-facial-con-ia-",
    to: "/herramientas/asesor-forma-cara",
  },
  {
    from: "/blog/mentalidad-y-disciplina/entrena-tu-mente-como-un-guerrero-coaching-ia-para-disciplina-y-resiliencia-masculina-",
    to: "/herramientas/coach-triarvon",
  },
  {
    from: "/blog/mentalidad-y-disciplina/la-soledad-masculina-por-qu-necesitas-un-c-rculo-de-hierro-y-c-mo-crearlo",
    to: "/blog/mentalidad-y-disciplina/la-soledad-masculina-por-que-necesitas-un-circulo-de-hierro-y-como-crearlo",
  },
  {
    from: "/blog/estilo-y-presencia/asesoria-vestimenta-personalizada-guia-ia-hombres-modernos",
    to: "/herramientas/asesor-estilo",
  },
  {
    from: "/blog/estilo-y-presencia/corte-perfecto-cabello-barba-forma-facial-ia",
    to: "/herramientas/asesor-forma-cara",
  },
  {
    from: "/blog/mentalidad-y-disciplina/entrena-mente-guerrero-coaching-ia-disciplina-resiliencia",
    to: "/herramientas/coach-triarvon",
  },
  {
    from: "/blog/entrenamiento-y-energia-fisica/duchas-frias-beneficios-hombre",
    to: "/blog/entrenamiento-y-energia-fisica",
  },
  {
    from: "/blog/mentalidad-y-disciplina/la-soledad-masculina-por-qu-necesitas-un-c-rculo-de-hierro-y-c-mo-crearlo",
    to: "/blog/mentalidad-y-disciplina/la-soledad-masculina-por-que-necesitas-un-circulo-de-hierro-y-como-crearlo",
  },

  // 2026-10-26 (Search Console + Page Review): el mismo articulo del Coach estaba en 4 categorias con el mismo titulo y 2.189 palabras
  // (se canibalizaban); queda la de Mentalidad y Disciplina. Los 3 articulos de ~310 palabras eran fichas de herramientas disfrazadas
  // de articulo (Google nunca los indexo): ahora llevan a su herramienta.
  {
    from: "/blog/entrenamiento-y-energia-fisica/coach-espartano-ia-coaching-personalizado-transformacion-masculina-entrenamiento-y-energia-fisica",
    to: "/blog/mentalidad-y-disciplina/coach-espartano-ia-coaching-personalizado-transformacion-masculina-mentalidad-y-disciplina",
  },
  {
    from: "/blog/productividad-y-gestion-del-tiempo/coach-espartano-ia-coaching-personalizado-transformacion-masculina-productividad-y-gestion-del-tiempo",
    to: "/blog/mentalidad-y-disciplina/coach-espartano-ia-coaching-personalizado-transformacion-masculina-mentalidad-y-disciplina",
  },
  {
    from: "/blog/estilo-y-presencia/coach-espartano-ia-coaching-personalizado-transformacion-masculina-estilo-y-presencia",
    to: "/blog/mentalidad-y-disciplina/coach-espartano-ia-coaching-personalizado-transformacion-masculina-mentalidad-y-disciplina",
  },
  {
    from: "/blog/mentalidad-y-disciplina/entrena-tu-mente-como-un-guerrero-coaching-ia-para-disciplina-y-resiliencia-masculina",
    to: "/herramientas/coach-triarvon",
  },
  {
    from: "/blog/estilo-y-presencia/el-corte-perfecto-como-elegir-cabello-y-barba-segun-tu-forma-facial-con-ia",
    to: "/herramientas/asesor-forma-cara",
  },
  {
    from: "/blog/estilo-y-presencia/asesora-de-vestimenta-personalizada-guia-completa-con-ia-para-hombres-modernos",
    to: "/herramientas/asesor-estilo",
  },
];

// Articulos que conservan el slug pero cambian de categoria (la URL incluye la categoria). A diferencia de
// ARTICLE_REDIRECTS, NO entran en RETIRED_SLUGS: el articulo sigue publicado en su URL nueva.
export const ARTICLE_MOVES: ReadonlyArray<{ from: string; to: string }> = [
  // 2026-11-03: el articulo de fuerza en casa estaba en Mentalidad y Disciplina; su tema es entrenamiento.
  {
    from: "/blog/mentalidad-y-disciplina/entrenamiento-de-fuerza-en-casa-sin-gimnasio",
    to: "/blog/entrenamiento-y-energia-fisica/entrenamiento-de-fuerza-en-casa-sin-gimnasio",
  },
];

export const TOOL_REDIRECTS: ReadonlyArray<{ from: string; to: string }> = [
  {
    from: "/herramientas/coach-espartano",
    to: "/herramientas/coach-triarvon",
  },
  {
    from: "/herramientas/mentalidad-espartana",
    to: "/herramientas/coach-triarvon",
  },
  {
    from: "/herramientas/mentalidad-espartano",
    to: "/herramientas/coach-triarvon",
  },
];

const RETIRED_SLUGS = new Set(
  ARTICLE_REDIRECTS.map(
    (entry) => entry.from.split("/").filter(Boolean).pop() as string,
  ),
);

/** true si el slug es una copia retirada que no debe listarse ni entrar al sitemap. */
export function isRetiredSlug(slug: string): boolean {
  return RETIRED_SLUGS.has(slug);
}
