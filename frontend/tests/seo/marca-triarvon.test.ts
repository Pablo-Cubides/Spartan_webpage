import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

/**
 * La marca es solo «Triarvon» (decisión del dueño, 22-dic-2026). Comprobación sobre los archivos reales de src/:
 * ningún «Triarvon Club» (ni triarvon-club / triarvon_club / triarvonclub, en cualquier mayúscula) salvo las
 * excepciones de abajo, que son identificadores o nombres de cosas fuera del código, no el nombre de la marca.
 * Cada excepción tiene que seguir existiendo: si se renombra, se quita de la lista (no se queda permitida de más).
 */
const SRC = path.join(process.cwd(), "src");
const OLD_BRAND = /triarvon[ _-]?club/gi;

const EXCEPTIONS: Array<{ file: string; text: string; reason: string }> = [
  { file: "app/api/auth/sync/route.ts", text: "/icono triarvon club - sin fondo.png", reason: "nombre de archivo en public/" },
  { file: "app/perfil/page.tsx", text: "/icono triarvon club - sin fondo.png", reason: "nombre de archivo en public/" },
  { file: "app/herramientas/asesor-estilo/page.tsx", text: "/Logo triarvon club - sin fondo.webp", reason: "nombre de archivo en public/" },
  { file: "app/herramientas/asesor-forma-cara/page.tsx", text: "/Logo triarvon club - sin fondo.webp", reason: "nombre de archivo en public/" },
  { file: "app/herramientas/asesor-forma-cara/page.tsx", text: "/Logo triarvon club - sin fondo.png", reason: "nombre de archivo en public/" },
  { file: "components/BuyCredits.tsx", text: "/Logo triarvon club - sin fondo.webp", reason: "nombre de archivo en public/" },
  { file: "app/api/health/route.ts", text: "triarvon-club-api", reason: "identificador del servicio en /api/health" },
  { file: "lib/asesor-estilo/cache/package.json", text: "@triarvon-club/cache", reason: "nombre del paquete" },
  { file: "lib/brevo/README.md", text: "triarvonclub.vercel.app", reason: "dominio" },
  { file: "lib/brevo/README.md", text: "Triarvon Club - Welcome", reason: "nombre de la plantilla en la cuenta de Brevo" },
  { file: "lib/brevo/README.md", text: "Triarvon Club - Newsletter", reason: "nombre de la plantilla en la cuenta de Brevo" },
  { file: "lib/brevo/README.md", text: "Triarvon Club - Purchase Confirmation", reason: "nombre de la plantilla en la cuenta de Brevo" },
  { file: "lib/brevo/README.md", text: "Triarvon Club - Credit Low", reason: "nombre de la plantilla en la cuenta de Brevo" },
];

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return walk(full);
    return /\.(ts|tsx|js|jsx|mjs|cjs|json|md|txt|html|css)$/.test(entry.name) ? [full] : [];
  });
}

const files = walk(SRC);
assert.ok(files.length > 50, "se recorren los archivos de src/");

const found: string[] = [];
const usedExceptions = new Set<number>();
for (const full of files) {
  const rel = path.relative(SRC, full).split(path.sep).join("/");
  let text = fs.readFileSync(full, "utf8");
  EXCEPTIONS.forEach((exception, index) => {
    if (exception.file !== rel) return;
    if (text.includes(exception.text)) usedExceptions.add(index);
    text = text.split(exception.text).join("");
  });
  for (const match of text.matchAll(OLD_BRAND)) {
    const line = text.slice(0, match.index).split("\n").length;
    found.push(`${rel}:${line} «${match[0]}»`);
  }
}
assert.deepEqual(found, [], "La marca es «Triarvon»: ningún «Triarvon Club» en src/ fuera de las excepciones");
const stale = EXCEPTIONS.filter((_, index) => !usedExceptions.has(index)).map((e) => `${e.file}: ${e.text}`);
assert.deepEqual(stale, [], "Cada excepción sigue existiendo (si ya no está, se quita de la lista)");
for (const exception of EXCEPTIONS) {
  assert.match(exception.text, /triarvon[ _-]?club/i, `La excepción contiene el nombre viejo: ${exception.text}`);
}

console.log(`Brand: 0 «Triarvon Club» in src/ (${files.length} files; ${EXCEPTIONS.length} explicit exceptions: file names, ids, domain, Brevo template names)`);
