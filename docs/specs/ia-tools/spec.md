---
version: "1.5"
status: active
owner: engineering
last_changed: "2026-12-22"
---

# Spec: IA Tools — Coach Triarvon y Asesor de Estilo

## Problem

Los usuarios de Triarvon Club necesitan orientación personalizada en áreas de desarrollo masculino (cuerpo, estilo, mentalidad, productividad). El acceso a coaches humanos es costoso e inaccesible para la mayoría. Las herramientas IA genéricas no conocen el contexto ni los objetivos específicos del usuario.

## Goal

Proveer herramientas IA especializadas que:
1. Conocen el perfil, objetivos y restricciones de cada usuario (onboarding obligatorio).
2. Mantienen contexto de conversación por especialidad.
3. Operan con un sistema de créditos para controlar el costo de inferencia.
4. Protegen la privacidad del usuario cifrando todos los mensajes en reposo.

## Scope

### In
- **Coach Triarvon**: 5 coaches especializados (general, cuerpo, estilo, mentalidad, productividad)
- **Cuota gratuita mensual** por usuario + sistema de créditos de pago
- **Onboarding** de perfil obligatorio antes de acceder a coaches
- **Asesor de Estilo**: análisis de imagen de ropa/outfit con IA visual
- **Asesor de Forma de Cara**: análisis facial con recomendaciones de estilo
- Cifrado de mensajes en reposo (AES-256)

### Out
- Voz/audio (texto únicamente por ahora)
- Generación de imágenes (solo análisis)
- Entrenadores humanos en la plataforma
- Exportación del historial de conversaciones

## Coach Triarvon — Acceptance Criteria

- Un usuario nuevo no puede acceder a ningún coach hasta completar el onboarding de perfil. {@test: frontend/tests/asesor-estilo/config.test.ts}
- El onboarding captura: `mainGoal`, `subGoals`, `levels` (cuerpo/estilo/mentalidad/productividad), `restrictions` (tiempo, presupuesto), `preferences` (gym, home, etc.). {@test: frontend/tests/asesor-estilo/config.test.ts}
- Al completar onboarding, se habilita el coach `general` por defecto. Los demás coaches se habilitan progresivamente en `enabledCoaches`. {@test: frontend/tests/asesor-estilo/config.test.ts}
- Cada coach mantiene su propio hilo de conversación (`CoachConversation` único por `[profile_id, coachType]`). {@test: frontend/tests/asesor-estilo/config.test.ts}
- El sistema verifica la cuota gratuita mensual antes de cada mensaje. Si se agota, descuenta 1 crédito. {@test: frontend/tests/asesor-estilo/config.test.ts}
- Si el usuario no tiene créditos ni cuota gratuita, el mensaje es rechazado con `402`. {@test: frontend/tests/asesor-estilo/config.test.ts}
- Todos los mensajes se almacenan cifrados. El contenido nunca se persiste en texto plano. {@test: frontend/tests/asesor-estilo/config.test.ts}
- La clave de cifrado de los mensajes se deriva una sola vez por proceso (no en cada mensaje), con la misma derivación: los mensajes ya guardados se siguen descifrando. {@test: frontend/tests/security/f1b-backend.test.ts}
- El "Estratega" (Layer 2) analiza el perfil periódicamente y actualiza `strategistPlan` para orientar a los coaches de Layer 1. {@test: frontend/tests/asesor-estilo/config.test.ts}
- El estratega se lanza después de enviar la respuesta con `after()` de `next/server` (helper `runAfterResponse`): la función no termina antes de que acabe, y sus errores no afectan al chat. {@test: frontend/tests/security/f1b-backend.test.ts}
- Los mensajes que violen las reglas de seguridad son rechazados antes de llegar al modelo IA. {@test: frontend/tests/asesor-estilo/config.test.ts}
- Un mensaje de más de `COACH_SETTINGS.MAX_MESSAGE_CHARS` (2000) caracteres se rechaza con `400 MESSAGE_TOO_LONG` sin llamar a la IA. {@test: frontend/tests/security/f1-backend.test.ts}
- Cada usuario puede enviar como máximo `RATE_LIMIT_MESSAGES` (15) mensajes por minuto; el contador es compartido entre instancias (Upstash). Pasado el límite: `429` con `Retry-After`, sin llamar a la IA. Sin Upstash, o si falla, se usa un límite en memoria por instancia (no se bloquea a todos). {@test: frontend/tests/security/f1-backend.test.ts}
- Las instrucciones del coach (y del onboarding, el estratega y el informe de comunidad) van en `systemInstruction`; el texto del usuario llega al modelo tal cual. Modelo por defecto: `gemini-3.5-flash-lite` (`GEMINI_COACH_MODEL` lo sustituye). {@test: frontend/tests/security/f1-backend.test.ts}
- El informe de comunidad (`POST /herramientas/couch_triarvono/api/reports`, solo admin) usa solo cifras agregadas por tipo de coach (usuarios, conversaciones, mensajes): no lee ni descifra mensajes, no incluye ids de usuario y no se envía a ningún servicio externo. {@test: frontend/tests/privacy/a2-a4.test.ts}
- Los registros de las herramientas (`appendLog`) no guardan datos personales: ni prompts, instrucciones, cuerpos o textos del usuario, ni email, nombre, alias, uid o ids; de las URL solo el host. Se escriben fuera del repositorio (`AI_LOG_DIR`, por defecto el directorio temporal del sistema). {@test: frontend/tests/privacy/a2-a4.test.ts}

## Asesor de Estilo — Acceptance Criteria

- El usuario puede subir una imagen de ropa/outfit (JPEG, PNG, WEBP, max 10 MB). {@test: frontend/tests/asesor-estilo/config.test.ts}
- La subida comprueba el tipo real por los primeros bytes (JPEG, PNG, WebP), no por el `type` que manda el navegador: cualquier otro contenido → `415` sin llegar al almacenamiento; la extensión del archivo sale del tipo detectado. {@test: frontend/tests/security/f1b-backend.test.ts}
- Modelo por defecto del análisis: `gemini-3.5-flash-lite` (`GEMINI_MODEL` lo sustituye; `gemini-2.5-flash` está retirado). {@test: frontend/tests/security/f1b-backend.test.ts}
- El sistema analiza la imagen con IA visual y devuelve recomendaciones de estilo. {@test: frontend/tests/asesor-estilo/config.test.ts}
- El análisis cuesta créditos (N créditos por análisis). {@test: frontend/tests/asesor-estilo/config.test.ts}
- El usuario puede iterar sobre el análisis con texto adicional. {@test: frontend/tests/asesor-estilo/config.test.ts}
- `iterate` exige email verificado con el mismo criterio que `analyze`: con sesión y email sin verificar responde `403 EMAIL_NOT_VERIFIED` antes de gastar créditos. {@test: frontend/tests/security/f1-backend.test.ts}
- Las 3 herramientas (`/herramientas/asesor-forma-cara`, `/herramientas/asesor-estilo`, `/herramientas/coach-triarvon`) pintan en el servidor un bloque «Guías relacionadas» con 2 o 3 enlaces a artículos del blog, en el orden de `TOOL_GUIDES` (`frontend/src/lib/blog/related-guides.ts`, donde se suman artículos); un artículo no publicado no se enlaza y, sin ninguno, no hay bloque. {@test: frontend/tests/seo/related-guides.test.ts}
- Las imágenes se almacenan en Cloudinary con fallback local. {@test: frontend/tests/asesor-estilo/config.test.ts}
- El análisis respeta moderación de contenido (no imágenes inapropiadas). {@test: frontend/tests/asesor-estilo/config.test.ts}

## Coach Types

| `coachType` | Especialidad | Habilitado por defecto |
|-------------|-------------|----------------------|
| `general` | Estratega — coordina todos los demás | Sí (post-onboarding) |
| `cuerpo` | Entrenamiento, nutrición, físico | No (progresivo) |
| `estilo` | Moda, presencia, imagen personal | No (progresivo) |
| `mentalidad` | Psicología, mindset, disciplina | No (progresivo) |
| `productividad` | Gestión del tiempo, hábitos, enfoque | No (progresivo) |

## Credit System

```
Free tier:   N mensajes/mes (N configurado en COACH_SETTINGS)
             Rastreado en CoachFreeMessages.count + monthYear
             Reset automático al detectar nuevo mes

Paid tier:   1 crédito por mensaje adicional
             Deducido de User.credits
             Compra de créditos via /api/credits/*

Asesor:      N créditos por análisis de imagen (configurable)
```

## API Contracts

- `POST /herramientas/couch_triarvono/api/chat` — ver `docs/specs/api-contracts/coach-chat.md`
- `GET  /herramientas/couch_triarvono/api/chat/history`
- `GET  /herramientas/couch_triarvono/api/coaches`
- `GET  /herramientas/couch_triarvono/api/profile`
- `POST /herramientas/couch_triarvono/api/welcome`
- `POST /api/asesor-estilo/upload`
- `POST /api/asesor-estilo/analyze`
- `POST /api/asesor-estilo/iterate`

## Implementation

| Spec requirement | Code location |
|-----------------|---------------|
| Onboarding check | `frontend/src/app/herramientas/couch_triarvono/api/chat/route.ts:39` |
| Credit gate | `frontend/src/lib/coach-triarvon/credits.ts:canSendMessage()` |
| Safety check | `frontend/src/lib/coach-triarvon/safety.ts:checkMessageSafety()` |
| AI response (Gemini) | `frontend/src/lib/coach-triarvon/gemini.ts:getChatResponse()` |
| Strategist Layer 2 | `frontend/src/lib/coach-triarvon/gemini.ts:runStrategistAnalysis()` |
| Message encryption | `frontend/src/lib/coach-triarvon/encryption.ts` |
| Coach config | `frontend/src/lib/coach-triarvon/config/coaches.config.ts` |
| Profile model | `frontend/prisma/schema.prisma:122` |
| Conversation model | `frontend/prisma/schema.prisma:142` |
| Message model | `frontend/prisma/schema.prisma:156` |
| Free msg tracking | `frontend/prisma/schema.prisma:167` |
| Asesor upload | `frontend/src/app/api/asesor-estilo/upload/route.ts` |
| Asesor analyze | `frontend/src/app/api/asesor-estilo/analyze/route.ts` |
| Image validation | `frontend/src/lib/asesor-estilo/validation/image.ts` |
| Asesor AI (Gemini) | `frontend/src/lib/asesor-estilo/ai/gemini.ts` |

## Constraints
- Privacidad: mensajes cifrados AES-256 en reposo. Clave via `COACH_ENCRYPTION_KEY`.
- Costo: cada mensaje de chat consume inferencia Gemini — el credit gate es la primera línea de control de costos.
- Moderación: todos los mensajes de usuario pasan por `checkMessageSafety()` antes de llegar al modelo.
- Escalabilidad: `CoachFreeMessages.monthYear` permite escalar sin crons de reset.

## Non-Functional Requirements
- Latencia: respuestas de chat < 5s p95. Asesor análisis < 10s p95.

## Test Scenarios

See `docs/specs/ia-tools/test-scenarios.md`.

## Definition of Done

- [x] Onboarding de perfil funcional — `TriarvonProfile` creado en DB
- [x] Chat con 5 tipos de coach — `CoachConversation` + `CoachMessage` en DB
- [x] Credit gate funcional — `CoachFreeMessages` + `User.credits`
- [x] Cifrado de mensajes — `encryption.ts`
- [x] Asesor de estilo upload + analyze funcional
- [x] ADR de arquitectura — `docs/adr/001-coach-system-schema.md`
- [x] Contratos de API — `docs/specs/api-contracts/coach-chat.md`
- [ ] Tests de integración — `frontend/tests/asesor-estilo/config.test.ts` (parcial)
- [ ] Runbook operacional del Coach (costos, debugging, rotación de claves)
