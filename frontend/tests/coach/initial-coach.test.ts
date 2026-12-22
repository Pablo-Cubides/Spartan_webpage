// F5/U12: ?coach= abre la especialidad pedida solo si está habilitada; si no, el coach general.
import assert from "node:assert/strict";
import { pickInitialCoach } from "../../src/app/herramientas/couch_triarvono/initialCoach";

const all = ["general", "cuerpo", "estilo", "mentalidad", "productividad"];

assert.equal(pickInitialCoach("cuerpo", all), "cuerpo");
assert.equal(pickInitialCoach("Estilo", all), "estilo"); // mayúsculas
assert.equal(pickInitialCoach(" mentalidad ", all), "mentalidad"); // espacios
assert.equal(pickInitialCoach(null, all), "general");
assert.equal(pickInitialCoach("", all), "general");
assert.equal(pickInitialCoach("desconocido", all), "general");
assert.equal(pickInitialCoach("general", all), "general");
// Especialidad válida pero no habilitada para esta persona
assert.equal(
  pickInitialCoach("productividad", ["general", "cuerpo"]),
  "general",
);
// Sin coaches cargados
assert.equal(pickInitialCoach("cuerpo", []), null);

console.log("✅ initial-coach: 9 casos OK");
