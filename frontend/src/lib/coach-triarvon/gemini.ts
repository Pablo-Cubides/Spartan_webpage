// Coach Triarvon - Gemini Client
// Handles AI chat completions using Google Gemini

import { GoogleGenerativeAI } from "@google/generative-ai";
import { COACHES, type CoachType } from "./config/coaches.config";

let geminiClient: GoogleGenerativeAI | null = null;

function getGeminiClient(): GoogleGenerativeAI {
  if (!geminiClient) {
    // Use dedicated coach key, fallback to general key
    const apiKey =
      process.env.GEMINI_API_KEY_COACH || process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error(
        "GEMINI_API_KEY_COACH or GEMINI_API_KEY environment variable is required",
      );
    }
    geminiClient = new GoogleGenerativeAI(apiKey);
  }
  return geminiClient;
}

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface TriarvonProfileContext {
  mainGoal?: string | null;
  subGoals?: string[];
  levels?: Record<string, string>;
  restrictions?: Record<string, string>;
  preferences?: Record<string, boolean>;
  currentFocuses?: string[];
}

// Build the full context for a coach including user profile
function buildSystemPrompt(
  coachType: CoachType,
  profile?: TriarvonProfileContext,
): string {
  const coach = COACHES[coachType];
  let systemPrompt = coach.systemPrompt;

  if (profile) {
    systemPrompt += `\n\n--- PERFIL DEL USUARIO ---
Objetivo principal: ${profile.mainGoal || "No definido"}
Sub-objetivos: ${profile.subGoals?.join(", ") || "No definidos"}
Niveles: ${profile.levels ? JSON.stringify(profile.levels) : "No definidos"}
Restricciones: ${profile.restrictions ? JSON.stringify(profile.restrictions) : "Ninguna conocida"}
Preferencias: ${profile.preferences ? JSON.stringify(profile.preferences) : "No definidas"}
Focos actuales: ${profile.currentFocuses?.join(", ") || "No definidos"}
--- FIN DEL PERFIL ---`;
  }

  return systemPrompt;
}

// Modelo por defecto: gemini-3.5-flash-lite. gemini-2.5-flash está retirado y Google ya desviaba sus peticiones a
// 3.5-flash-lite (coordinacion/pagos-economia.md §3, F6). GEMINI_COACH_MODEL lo sustituye sin desplegar código.
export const GEMINI_MODEL =
  process.env.GEMINI_COACH_MODEL || "gemini-3.5-flash-lite";
const MAX_OUTPUT_TOKENS = 500;
const STRATEGIST_MAX_TOKENS = 2000;

type GeminiTurn = { role: "user" | "model"; parts: { text: string }[] };

/**
 * El SDK de Gemini exige que el historial empiece por "user" y que los papeles se alternen. Con mensajes simultáneos
 * del mismo usuario la conversación guardada puede quedar intercalada (dos "user" seguidos) o, al cortar a los últimos
 * N, empezar por una respuesta del modelo; antes eso daba «First content should be with role 'user'» y un 500.
 * Se quitan las respuestas del modelo del principio y se fusionan los mensajes seguidos del mismo papel. Modifica el array.
 */
export function normalizeGeminiHistory(history: GeminiTurn[]): GeminiTurn[] {
  while (history.length > 0 && history[0].role === "model") history.shift();
  for (let i = history.length - 1; i > 0; i--) {
    if (history[i].role === history[i - 1].role) {
      history[i - 1] = {
        role: history[i - 1].role,
        parts: [
          {
            text: `${history[i - 1].parts.map((p) => p.text).join("\n\n")}\n\n${history[i].parts.map((p) => p.text).join("\n\n")}`,
          },
        ],
      };
      history.splice(i, 1);
    }
  }
  return history;
}

// Layer 1: Real-time coach responses
export async function getChatResponse(
  coachType: CoachType,
  messages: ChatMessage[],
  profile?: TriarvonProfileContext,
  strategistGuidance?: Record<string, unknown>,
): Promise<string> {
  let systemPrompt = buildSystemPrompt(coachType, profile);

  // Add strategist guidance if available (Layer 2 output)
  if (strategistGuidance) {
    systemPrompt += `\n\n--- GUÍA INTERNA (no mencionar al usuario) ---
${JSON.stringify(strategistGuidance, null, 2)}
--- FIN DE GUÍA ---`;
  }

  // Las instrucciones del coach van en systemInstruction, nunca dentro de un mensaje del usuario: así el texto del
  // usuario no se mezcla con ellas (antes se anteponían al primer mensaje, F1/S5).
  const client = getGeminiClient();
  const model = client.getGenerativeModel({
    model: GEMINI_MODEL,
    systemInstruction: systemPrompt,
  });

  // Gemini usa los roles 'user' y 'model'
  const geminiHistory: GeminiTurn[] = [];
  for (const msg of messages) {
    if (msg.role === "system") continue;
    geminiHistory.push({
      role: msg.role === "assistant" ? "model" : "user",
      parts: [{ text: msg.content }],
    });
  }

  normalizeGeminiHistory(geminiHistory);

  // If there's no user message yet, just return the first message
  if (geminiHistory.length === 0) {
    return COACHES[coachType].firstMessage;
  }

  // Get the last message (should be from user)
  const lastMessage = geminiHistory.pop();
  if (!lastMessage || lastMessage.role !== "user") {
    throw new Error("Last message must be from user");
  }

  // Start chat with history (excluding last message)
  const chat = model.startChat({
    history: geminiHistory,
    generationConfig: {
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      temperature: 0.7,
    },
  });

  // Send the last message
  const result = await chat.sendMessage(lastMessage.parts[0].text);
  const response = result.response.text();

  return (
    response || "Lo siento, no pude generar una respuesta. Intenta de nuevo."
  );
}

// Process onboarding message and generate profile
export async function processOnboardingMessage(message: string): Promise<{
  mainGoal: string;
  subGoals: string[];
  levels: Record<string, string>;
  restrictions: Record<string, string>;
  preferences: Record<string, boolean>;
  currentFocuses: string[];
  enabledCoaches: CoachType[];
  summaryResponse: string;
}> {
  const systemPrompt = `Eres un analizador de perfiles para el Triarvon Club. 
El usuario acaba de describir su vida ideal y qué quiere cambiar.
Tu tarea es extraer información estructurada de su mensaje.

Responde ÚNICAMENTE con un JSON válido con esta estructura:
{
  "mainGoal": "objetivo principal en una frase",
  "subGoals": ["sub-objetivo 1", "sub-objetivo 2", ...],
  "levels": {
    "body": "novice|intermediate|advanced",
    "style": "novice|intermediate|advanced",
    "mindset": "novice|intermediate|advanced",
    "productivity": "novice|intermediate|advanced"
  },
  "restrictions": {
    "time": "descripción del tiempo disponible",
    "budget": "low|medium|high",
    "injuries": "descripción de lesiones si hay",
    "other": "otras restricciones"
  },
  "preferences": {
    "gym": true/false,
    "homeWorkout": true/false,
    "formalStyle": true/false,
    "casualStyle": true/false
  },
  "currentFocuses": ["foco 1", "foco 2"],
  "enabledCoaches": ["general", y otros de: "cuerpo", "estilo", "mentalidad", "productividad"],
  "summaryResponse": "Respuesta breve (2-3 párrafos) resumiendo lo que entendiste y los focos principales. Tono motivador de hermano mayor."
}

Incluye "general" siempre en enabledCoaches. Solo incluye otros coaches si son relevantes para lo que menciona el usuario.
IMPORTANTE: Responde SOLO con el JSON, sin texto adicional ni markdown.`;

  const model = getGeminiClient().getGenerativeModel({
    model: GEMINI_MODEL,
    systemInstruction: systemPrompt,
  });
  const result = await model.generateContent({
    contents: [{ role: "user", parts: [{ text: message }] }],
    generationConfig: {
      maxOutputTokens: STRATEGIST_MAX_TOKENS,
      temperature: 0.3,
    },
  });

  const content = result.response.text();
  if (!content) {
    throw new Error("No response from AI");
  }

  try {
    // Try to extract JSON from the response (in case there's extra text)
    const jsonMatch = content.match(/\{[\s\S]*\}/);
    const jsonStr = jsonMatch ? jsonMatch[0] : content;
    const parsed = JSON.parse(jsonStr);

    return {
      mainGoal: parsed.mainGoal || "",
      subGoals: parsed.subGoals || [],
      levels: parsed.levels || {},
      restrictions: parsed.restrictions || {},
      preferences: parsed.preferences || {},
      currentFocuses: parsed.currentFocuses || [],
      enabledCoaches: parsed.enabledCoaches || ["general"],
      summaryResponse: parsed.summaryResponse || "Perfil creado exitosamente.",
    };
  } catch {
    // Sin el texto: sale del mensaje de onboarding del usuario (F3/A4)
    console.error(
      `Failed to parse Gemini onboarding response (${content.length} chars)`,
    );
    throw new Error("Failed to parse AI response as JSON");
  }
}

// Layer 2: Strategist (background analysis)
export async function runStrategistAnalysis(
  conversationSummary: string,
  profile: TriarvonProfileContext,
  coachType: CoachType,
): Promise<{
  objectives: string[];
  suggestedHabits: string[];
  toneAdjustments: string;
  boundaries: string[];
}> {
  const systemPrompt = `Eres el Estratega Oculto del Triarvon Club.
Tu rol es analizar conversaciones y generar guías internas para los coaches.
Esta información NO se muestra al usuario, es para orientar al coach.

Analiza el resumen de conversación y el perfil, luego genera:
1. Lista de objetivos claros y priorizados para las próximas semanas
2. Hábitos o acciones concretas que el coach debe promover
3. Ajustes de tono si son necesarios
4. Fronteras: qué temas evitar o derivar

Responde SOLO con un JSON válido:
{
  "objectives": ["objetivo 1 (alta prioridad)", "objetivo 2", ...],
  "suggestedHabits": ["hábito concreto 1", "hábito concreto 2"],
  "toneAdjustments": "descripción de cómo ajustar el tono si es necesario",
  "boundaries": ["tema a evitar o derivar", ...]
}`;

  const model = getGeminiClient().getGenerativeModel({
    model: GEMINI_MODEL,
    systemInstruction: systemPrompt,
  });
  const result = await model.generateContent({
    contents: [
      {
        role: "user",
        parts: [
          {
            text: `Coach: ${coachType}\n\nPerfil:\n${JSON.stringify(profile)}\n\nResumen de conversación:\n${conversationSummary}`,
          },
        ],
      },
    ],
    generationConfig: {
      maxOutputTokens: STRATEGIST_MAX_TOKENS,
      temperature: 0.3,
    },
  });

  const content = result.response.text();
  if (!content) {
    throw new Error("No strategist response");
  }

  const jsonMatch = content.match(/\{[\s\S]*\}/);
  const jsonStr = jsonMatch ? jsonMatch[0] : content;
  return JSON.parse(jsonStr);
}

// Layer 3: Community Analytics (admin use)
export async function generateCommunityReport(
  anonymizedSummaries: string[],
): Promise<string> {
  const systemPrompt = `Eres el Analista de Comunidad del Triarvon Club.
Recibes resúmenes anonimizados de conversaciones de múltiples usuarios.
Tu tarea es identificar patrones y generar un reporte para el administrador.

Genera un reporte de texto con:
1. Top 5 temas de preocupación de la comunidad
2. Coaches más utilizados
3. Necesidades no cubiertas (ej: "muchos piden nutrición específica")
4. Sugerencias de mejora (ej: "Considerar crear un Coach de Nutrición")

El reporte debe ser legible y accionable para el administrador.`;

  const model = getGeminiClient().getGenerativeModel({
    model: GEMINI_MODEL,
    systemInstruction: systemPrompt,
  });
  const result = await model.generateContent({
    contents: [
      {
        role: "user",
        parts: [
          {
            text: `Resúmenes de conversaciones de ${anonymizedSummaries.length} usuarios:\n\n${anonymizedSummaries.join("\n\n---\n\n")}`,
          },
        ],
      },
    ],
    generationConfig: {
      maxOutputTokens: STRATEGIST_MAX_TOKENS,
      temperature: 0.5,
    },
  });

  return result.response.text() || "No se pudo generar el reporte.";
}
