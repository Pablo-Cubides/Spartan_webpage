#!/usr/bin/env node
/**
 * Crea los paquetes de créditos aprobados por el dueño (2026-12-14) de forma segura.
 *
 * - Idempotente: crea solo los paquetes que falten (por nombre). Nunca borra nada.
 * - Por defecto es --dry-run: imprime qué haría y contra qué host, sin escribir.
 * - --apply escribe. --update-existing además corrige créditos/precio/is_active de un
 *   paquete que ya exista con el mismo nombre (sin esa bandera solo se informa).
 * - Lee DATABASE_URL solo del entorno del proceso (no carga .env ni .env.local).
 * - Imprime solo el host de la BD, nunca la URL completa ni la contraseña.
 *
 * Uso (ver docs/runbooks/pagos-runbook.md, sección 7):
 *   node scripts/seed-credit-packages.js                 # dry-run
 *   node scripts/seed-credit-packages.js --apply         # crea los que falten
 *   node scripts/seed-credit-packages.js --apply --update-existing
 */
import { pathToFileURL } from "node:url";

/** Paquetes aprobados por el dueño el 2026-12-14. price en COP. */
export const APPROVED_PACKAGES = [
  { name: "Paquete Iniciación", credits: 5, price: 10000, is_active: true },
  { name: "Paquete Guerrero", credits: 20, price: 30000, is_active: true },
  { name: "Paquete Leónidas", credits: 100, price: 100000, is_active: true },
];

export function databaseHost(databaseUrl) {
  try {
    return new URL(databaseUrl).hostname || "(desconocido)";
  } catch {
    return "(URL no válida)";
  }
}

/**
 * @param {import('@prisma/client').PrismaClient} prisma
 * @param {{ apply?: boolean, updateExisting?: boolean, packages?: typeof APPROVED_PACKAGES, log?: (line: string) => void }} options
 * @returns {Promise<{ created: string[], updated: string[], unchanged: string[], differs: string[], duplicated: string[] }>}
 */
export async function seedCreditPackages(prisma, options = {}) {
  const {
    apply = false,
    updateExisting = false,
    packages = APPROVED_PACKAGES,
    log = console.log,
  } = options;
  const result = { created: [], updated: [], unchanged: [], differs: [], duplicated: [] };
  const mode = apply ? "APLICAR" : "DRY-RUN (no escribe)";

  // P5 (F2): amount_paid y price son Float en el esquema; los precios en COP deben ser enteros positivos para
  // que la comparación exacta del webhook (transaction_amount === amount_paid) no dependa de decimales.
  // Se valida todo antes de escribir nada.
  for (const pkg of packages) {
    if (!Number.isInteger(pkg.price) || pkg.price <= 0) {
      throw new Error(`Precio no válido para "${pkg.name}": ${pkg.price}. Debe ser un entero positivo en COP.`);
    }
    if (!Number.isInteger(pkg.credits) || pkg.credits <= 0) {
      throw new Error(`Créditos no válidos para "${pkg.name}": ${pkg.credits}. Debe ser un entero positivo.`);
    }
  }

  for (const pkg of packages) {
    const existing = await prisma.creditPackage.findMany({ where: { name: pkg.name } });

    if (existing.length > 1) {
      result.duplicated.push(pkg.name);
      log(`[${mode}] "${pkg.name}": hay ${existing.length} filas con ese nombre; no se toca, revisar a mano`);
      continue;
    }

    if (existing.length === 0) {
      result.created.push(pkg.name);
      log(`[${mode}] crear "${pkg.name}": ${pkg.credits} créditos, ${pkg.price} COP, is_active=${pkg.is_active}`);
      if (apply) await prisma.creditPackage.create({ data: pkg });
      continue;
    }

    const row = existing[0];
    const same =
      row.credits === pkg.credits && row.price === pkg.price && row.is_active === pkg.is_active;
    if (same) {
      result.unchanged.push(pkg.name);
      log(`[${mode}] "${pkg.name}" ya existe y coincide; sin cambios`);
      continue;
    }

    const change = `credits ${row.credits}->${pkg.credits}, price ${row.price}->${pkg.price}, is_active ${row.is_active}->${pkg.is_active}`;
    if (!updateExisting) {
      result.differs.push(pkg.name);
      log(`[${mode}] "${pkg.name}" existe con otros valores (${change}); no se cambia sin --update-existing`);
      continue;
    }
    result.updated.push(pkg.name);
    log(`[${mode}] actualizar "${pkg.name}" (id ${row.id}): ${change}`);
    if (apply) {
      await prisma.creditPackage.update({
        where: { id: row.id },
        data: { credits: pkg.credits, price: pkg.price, is_active: pkg.is_active, updated_at: new Date() },
      });
    }
  }
  return result;
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const known = new Set(["--apply", "--dry-run", "--update-existing"]);
  for (const arg of args) {
    if (!known.has(arg)) {
      console.error(`Argumento desconocido: ${arg}. Usa --apply, --dry-run o --update-existing.`);
      process.exit(2);
    }
  }
  const apply = args.has("--apply") && !args.has("--dry-run");
  const updateExisting = args.has("--update-existing");

  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.error("DATABASE_URL no está en el entorno del proceso. Este script no lee .env.");
    process.exit(2);
  }
  console.log(`Base de datos: host ${databaseHost(databaseUrl)}`);
  console.log(apply ? "Modo: APLICAR (escribe)" : "Modo: DRY-RUN (no escribe; añade --apply para escribir)");

  const { PrismaClient } = await import("@prisma/client");
  const { PrismaPg } = await import("@prisma/adapter-pg");
  const { Pool } = await import("pg");
  const prisma = new PrismaClient({
    adapter: new PrismaPg(new Pool({ connectionString: databaseUrl })),
  });
  try {
    const result = await seedCreditPackages(prisma, { apply, updateExisting });
    console.log(
      `Resumen: crear ${result.created.length}, actualizar ${result.updated.length}, ` +
        `sin cambios ${result.unchanged.length}, distintos sin tocar ${result.differs.length}, ` +
        `duplicados ${result.duplicated.length}`,
    );
    const active = await prisma.creditPackage.count({ where: { is_active: true } });
    console.log(`Paquetes activos en la BD ahora: ${active}`);
  } finally {
    await prisma.$disconnect();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error("Error:", error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
