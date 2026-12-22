# API Contract — Admin Settings

Implementation: `frontend/src/app/api/admin/settings/route.ts`

```
Schema: `AdminSettingsSchema` (frontend/src/lib/validation/schemas.ts)
Auth: verifyAdmin — ID token de Firebase con rol admin en la BD (la clave del agente no sirve)
```

Corregido en F1 parte B (2026-12-21): el contrato anterior describía claves y un `PUT` que no existían.
Nota: hoy nada de la app lee `AppSetting` y el panel de ajustes no llama a esta API; guardar un ajuste no cambia el comportamiento del sitio.

---

## GET /api/admin/settings — Leer ajustes

```
Status: 200
```
```json
{
  "creditCostAnalysis": 1,
  "creditCostGeneration": 1,
  "appEnabled": true,
  "maintenanceMode": false
}
```

Los valores no guardados salen con esos valores por defecto.

## POST /api/admin/settings — Guardar ajustes

### Request

Uno o varios de estos campos, y ningún otro (lista blanca, F1/S8):

| Campo | Tipo |
|-------|------|
| `creditCostAnalysis` | entero 0–100 |
| `creditCostGeneration` | entero 0–100 |
| `appEnabled` | boolean |
| `maintenanceMode` | boolean |

```json
{ "maintenanceMode": true }
```

### Response — Success

```
Status: 200
```
```json
{ "success": true }
```

### Response — Errors

| Status | `code` | Condición |
|--------|--------|-----------|
| 400 | `VALIDATION_ERROR` | Clave desconocida, tipo o rango incorrecto, o cuerpo vacío. No se guarda nada. |
| 403 | `AUTHORIZATION_ERROR` | Sin token o sin rol admin |
| 500 | `INTERNAL_ERROR` | Fallo de la BD |
