#!/usr/bin/env node
/**
 * Auditoría de dependencias de producción (F1/1c). FALLA con cualquier vulnerabilidad high o critical que no esté en
 * scripts/audit-exceptions.json con motivo y fecha de revisión vigente. Antes daba «passed» con high/critical.
 * Si el registro de npm no responde, avisa y no bloquea (no es un fallo del código), salvo con --strict-network.
 */
const { spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const strictNetwork = process.argv.includes("--strict-network");
const exceptionsPath = path.join(__dirname, "audit-exceptions.json");

function loadExceptions(today) {
  const { exceptions } = JSON.parse(fs.readFileSync(exceptionsPath, "utf8"));
  const active = new Map();
  const expired = [];
  for (const entry of exceptions) {
    const names = [entry.package, ...(entry.also || [])];
    if (!entry.reason || !entry.review_by) throw new Error(`Excepción sin motivo o fecha: ${entry.package}`);
    if (entry.review_by < today) {
      expired.push(`${entry.package} (revisar antes del ${entry.review_by})`);
      continue;
    }
    for (const name of names) active.set(name, entry);
  }
  return { active, expired };
}

const result = spawnSync("npm", ["--prefix", "frontend", "audit", "--omit=dev", "--json"], {
  encoding: "utf8",
  shell: true,
  maxBuffer: 64 * 1024 * 1024,
});

let report;
try {
  report = JSON.parse(result.stdout || "");
} catch {
  report = null;
}
if (!report || !report.vulnerabilities) {
  console.warn("⚠ npm audit no devolvió un informe (¿registro inaccesible?).");
  process.exit(strictNetwork ? 1 : 0);
}

const today = new Date().toISOString().slice(0, 10);
const { active, expired } = loadExceptions(today);
const blocking = [];
const accepted = [];
for (const [name, vuln] of Object.entries(report.vulnerabilities)) {
  if (vuln.severity !== "high" && vuln.severity !== "critical") continue;
  if (active.has(name)) accepted.push(`${vuln.severity} ${name} → excepción hasta ${active.get(name).review_by}`);
  else blocking.push(`${vuln.severity} ${name}`);
}

for (const line of accepted) console.log(`  · ${line}`);
if (expired.length) console.error(`❌ Excepciones caducadas: ${expired.join(", ")}`);
if (blocking.length) {
  console.error("❌ Vulnerabilidades high/critical sin excepción en dependencias de producción:");
  for (const line of blocking) console.error(`  - ${line}`);
  console.error("   Revisa: cd frontend && npm audit --omit=dev");
  console.error("   Arregla (npm audit fix) o justifica en scripts/audit-exceptions.json con fecha de revisión.");
  process.exit(1);
}
console.log(`✅ Dependency security audit passed (${accepted.length} high/critical con excepción justificada).`);
