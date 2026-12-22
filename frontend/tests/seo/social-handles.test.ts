import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { SOCIAL_LINKS, TWITTER_HANDLE } from "../../src/lib/seo/social";

/**
 * T8: perfiles oficiales confirmados por el dueño (22-dic-2026). Comprobación estática sobre los archivos reales de src/:
 * - ningún «triarvon_club» en src/;
 * - las URL de X, Instagram, TikTok y Facebook solo están escritas en src/lib/seo/social.ts (el resto la importa),
 *   así no vuelven a divergir entre el JSON-LD, el pie, /nosotros y /links.
 */
const SRC = path.join(process.cwd(), "src");
const SOCIAL_FILE = path.join(SRC, "lib", "seo", "social.ts");
const SOCIAL_HOST =
  /https?:\/\/(www\.)?(x\.com|twitter\.com|instagram\.com|tiktok\.com|facebook\.com)\//;

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return walk(full);
    return /\.(ts|tsx|js|jsx|json|md)$/.test(entry.name) ? [full] : [];
  });
}

const files = walk(SRC);
assert.ok(files.length > 50, "se recorren los archivos de src/");

const withOldHandle = files.filter((f) =>
  fs.readFileSync(f, "utf8").includes("triarvon_club"),
);
assert.deepEqual(withOldHandle, [], "T8: ningún triarvon_club en src/");

const hardcoded = files.filter(
  (f) => f !== SOCIAL_FILE && SOCIAL_HOST.test(fs.readFileSync(f, "utf8")),
);
assert.deepEqual(
  hardcoded.map((f) => path.relative(SRC, f)),
  [],
  "T8: las URL de redes solo se escriben en lib/seo/social.ts",
);

assert.equal(SOCIAL_LINKS.x, "https://x.com/triarvon");
assert.equal(SOCIAL_LINKS.instagram, "https://www.instagram.com/triarvon");
assert.equal(SOCIAL_LINKS.tiktok, "https://www.tiktok.com/@triarvon");
assert.equal(
  SOCIAL_LINKS.facebook,
  "https://www.facebook.com/profile.php?id=61569420803657",
);
assert.equal(TWITTER_HANDLE, "@triarvon");

for (const rel of [
  "app/layout.tsx",
  "components/Footer.tsx",
  "app/nosotros/page.tsx",
  "components/LinktreeView.tsx",
]) {
  assert.match(
    fs.readFileSync(path.join(SRC, rel), "utf8"),
    /from "@\/lib\/seo\/social"/,
    `T8: ${rel} usa SOCIAL_LINKS`,
  );
}

console.log(
  "Social handles test passed (T8: 0 triarvon_club in src/, social URLs only in lib/seo/social.ts)",
);
