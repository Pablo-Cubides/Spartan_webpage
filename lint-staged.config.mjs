// Pre-commit (F6/R0-a): prettier solo COMPRUEBA los archivos NUEVOS; nunca reescribe ni toca los modificados.
// Motivo: 170 archivos de frontend/src (27 de ellos congelados) no siguen prettier, y el antiguo
// `prettier --write` sobre todo lo que estaba en stage convertía un cambio de una línea en un diff del archivo entero.
// Cuando todo el código esté formateado (F6/R0-b), se puede volver a formatear también los modificados.
import { execFileSync } from "node:child_process";
import path from "node:path";

const FORMATTED = /^frontend\/src\/.+\.(ts|tsx|js|jsx|json|md)$/;

/** Archivos añadidos en este commit (rutas absolutas), según git. */
export function stagedAddedFiles(cwd = process.cwd()) {
  const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { cwd, encoding: "utf8" }).trim();
  const out = execFileSync("git", ["diff", "--cached", "--name-only", "--diff-filter=A", "-z"], { cwd, encoding: "utf8" });
  return out
    .split("\0")
    .filter((f) => FORMATTED.test(f))
    .map((f) => path.resolve(root, f));
}

/** Comandos para los archivos en stage: `prettier --check` solo sobre los nuevos, o ninguno. */
export function commandsFor(stagedFiles, added) {
  const addedSet = new Set(added.map((f) => path.resolve(f)));
  const targets = stagedFiles.map((f) => path.resolve(f)).filter((f) => addedSet.has(f));
  if (targets.length === 0) return [];
  return [`prettier --check ${targets.map((f) => JSON.stringify(f)).join(" ")}`];
}

export default {
  "frontend/src/**/*.{ts,tsx,js,jsx,json,md}": (files) => commandsFor(files, stagedAddedFiles()),
};
