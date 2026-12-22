// Coach Triarvon - Chat API
// Main chat endpoint for Layer 1 AI responses

import { NextResponse, NextRequest } from "next/server";
import { prisma } from "@/lib/server/prisma";
import { verifyIdToken } from "@/lib/server/firebaseAdmin";
import {
  withErrorHandler,
  AuthenticationError,
  NotFoundError,
} from "@/lib/api/error-handler";
import {
  getChatResponse,
  runStrategistAnalysis,
  type TriarvonProfileContext,
  type ChatMessage,
} from "@/lib/coach-triarvon/gemini";
import {
  reserveCoachMessage,
  refundCoachMessage,
  getCreditStatus,
} from "@/lib/coach-triarvon/credits";
import {
  encryptMessage,
  decryptMessage,
} from "@/lib/coach-triarvon/encryption";
import { checkMessageSafety } from "@/lib/coach-triarvon/safety";
import {
  COACH_SETTINGS,
  type CoachType,
  COACHES,
} from "@/lib/coach-triarvon/config/coaches.config";
import { enforceDistributedRateLimit } from "@/lib/security/distributedRateLimit";
import { runAfterResponse } from "@/lib/server/background";

const handler = async (request: NextRequest) => {
  const auth = request.headers.get("authorization") || "";
  if (!auth.startsWith("Bearer ")) {
    throw new AuthenticationError("Missing or invalid authorization header");
  }

  const idToken = auth.split("Bearer ")[1];
  let decoded;
  try {
    decoded = await verifyIdToken(idToken);
  } catch {
    throw new AuthenticationError("Invalid or expired token");
  }

  const user = await prisma.user.findUnique({
    where: { uid: decoded.uid },
    include: {
      triarvonProfile: true,
    },
  });

  if (!user) {
    throw new NotFoundError("User");
  }

  // Límite de mensajes por usuario, compartido entre instancias (F1/S3)
  const rate = await enforceDistributedRateLimit(
    `coach:chat:${user.id}`,
    COACH_SETTINGS.RATE_LIMIT_MESSAGES,
    COACH_SETTINGS.RATE_LIMIT_WINDOW_MS,
  );
  if (!rate.allowed) {
    const retryAfter = Math.max(
      1,
      Math.ceil((rate.resetAt - Date.now()) / 1000),
    );
    return NextResponse.json(
      {
        error: "RATE_LIMITED",
        message: "Demasiados mensajes seguidos. Espera un momento.",
      },
      { status: 429, headers: { "Retry-After": String(retryAfter) } },
    );
  }

  if (!user.triarvonProfile?.onboardingDone) {
    return NextResponse.json(
      {
        error: "ONBOARDING_REQUIRED",
        message: "Please complete onboarding first",
      },
      { status: 400 },
    );
  }

  const body = await request.json();
  const { coachType, message } = body;

  // Validate coach type
  if (!coachType || !(coachType in COACHES)) {
    return NextResponse.json({ error: "Invalid coach type" }, { status: 400 });
  }

  // Check if this coach is enabled for the user
  if (!user.triarvonProfile.enabledCoaches.includes(coachType)) {
    return NextResponse.json(
      {
        error: "COACH_NOT_ENABLED",
        message: "This coach is not available for you yet",
      },
      { status: 403 },
    );
  }

  if (!message || typeof message !== "string" || message.trim().length === 0) {
    return NextResponse.json({ error: "Message is required" }, { status: 400 });
  }

  if (message.length > COACH_SETTINGS.MAX_MESSAGE_CHARS) {
    return NextResponse.json(
      {
        error: "MESSAGE_TOO_LONG",
        message: `El mensaje no puede pasar de ${COACH_SETTINGS.MAX_MESSAGE_CHARS} caracteres.`,
      },
      { status: 400 },
    );
  }

  // Safety check (no llama a la IA: no cobra ni reserva nada)
  const safetyResult = checkMessageSafety(message);
  if (!safetyResult.isSafe && safetyResult.response) {
    // Return safety response without consuming credits
    return NextResponse.json({
      success: true,
      response: safetyResult.response,
      safetyTriggered: true,
    });
  }

  // P2 + P3 (F2): reserva del mensaje ANTES de la IA: bienvenida (con email verificado), mensajes pagados o crédito
  const reserved = await reserveCoachMessage(user.id, decoded.email_verified === true);
  if (!reserved.ok) {
    if (reserved.reason === "EMAIL_NOT_VERIFIED") {
      return NextResponse.json(
        {
          error: "EMAIL_NOT_VERIFIED",
          message:
            "Verifica tu correo para recibir tus 10 mensajes de bienvenida.",
        },
        { status: 403 },
      );
    }
    return NextResponse.json(
      {
        error: "INSUFFICIENT_CREDITS",
        message: "No credits available. Please buy more credits.",
      },
      { status: 402 },
    );
  }
  let delivered = false;
  try {

    // Get or create conversation
    let conversation = await prisma.coachConversation.findUnique({
      where: {
        profile_id_coachType: {
          profile_id: user.triarvonProfile.id,
          coachType: coachType as CoachType,
        },
      },
      include: {
        messages: {
          orderBy: { created_at: "asc" },
          take: 50, // Limit context window
        },
      },
    });

    if (!conversation) {
      conversation = await prisma.coachConversation.create({
        data: {
          profile_id: user.triarvonProfile.id,
          coachType: coachType as CoachType,
        },
        include: {
          messages: true,
        },
      });
    }

    // Build chat history
    const chatHistory: ChatMessage[] = conversation.messages.map((m) => ({
      role: m.role as "user" | "assistant" | "system",
      content: decryptMessage(m.content),
    }));

    // Add current message
    chatHistory.push({ role: "user", content: message });

    // Build profile context
    const profileContext: TriarvonProfileContext = {
      mainGoal: user.triarvonProfile.mainGoal,
      subGoals: user.triarvonProfile.subGoals,
      levels: user.triarvonProfile.levels as Record<string, string> | undefined,
      restrictions: user.triarvonProfile.restrictions as
        Record<string, string> | undefined,
      preferences: user.triarvonProfile.preferences as
        Record<string, boolean> | undefined,
      currentFocuses: user.triarvonProfile.currentFocuses,
    };

    // Get strategist guidance if available
    const strategistGuidance = user.triarvonProfile.strategistPlan as
      Record<string, unknown> | undefined;

    // Get AI response
    const aiResponse = await getChatResponse(
      coachType as CoachType,
      chatHistory,
      profileContext,
      strategistGuidance,
    );

    // Store messages (encrypted)
    await prisma.coachMessage.createMany({
      data: [
        {
          conversationId: conversation.id,
          role: "user",
          content: encryptMessage(message),
        },
        {
          conversationId: conversation.id,
          role: "assistant",
          content: encryptMessage(aiResponse),
        },
      ],
    });

    // Update message count
    const newMessageCount = conversation.messageCount + 2;
    await prisma.coachConversation.update({
      where: { id: conversation.id },
      data: { messageCount: newMessageCount },
    });

    // Check if we should trigger Layer 2 (strategist)
    if (
      newMessageCount >= COACH_SETTINGS.STRATEGIST_THRESHOLD &&
      newMessageCount % COACH_SETTINGS.STRATEGIST_THRESHOLD === 0
    ) {
      // Estratega en segundo plano: after() mantiene viva la función serverless hasta que termine, sin retrasar la
      // respuesta (antes se lanzaba sin await y Vercel podía cortarla al responder, F1/S14)
      const profileId = user.triarvonProfile.id;
      runAfterResponse(
        () =>
          triggerStrategist(profileId, coachType as CoachType, profileContext),
        "strategist",
      );
    }

    delivered = true;
    const status = await getCreditStatus(user.id).catch(() => null);
    return NextResponse.json({
      success: true,
      response: aiResponse,
      credits: {
        remaining: status?.credits,
        creditConsumed: reserved.reservation.kind === "credit",
        source: reserved.reservation.kind,
        welcomeRemaining: status?.welcomeRemaining,
        messagesRemaining: status?.messagesRemaining,
      },
    });
  } finally {
    // La IA no respondió (o falló guardar la conversación): se devuelve el mensaje reservado
    if (!delivered) await refundCoachMessage(reserved.reservation);
  }
};

// Background task to run strategist analysis
async function triggerStrategist(
  profileId: number,
  coachType: CoachType,
  profileContext: TriarvonProfileContext,
) {
  try {
    // Get conversation summary
    const conversation = await prisma.coachConversation.findUnique({
      where: {
        profile_id_coachType: {
          profile_id: profileId,
          coachType,
        },
      },
      include: {
        messages: {
          orderBy: { created_at: "desc" },
          take: 30,
        },
      },
    });

    if (!conversation) return;

    // Decrypt and summarize messages
    const messageTexts = conversation.messages
      .reverse()
      .map((m) => `${m.role}: ${decryptMessage(m.content)}`)
      .join("\n");

    // Run strategist
    const guidance = await runStrategistAnalysis(
      messageTexts,
      profileContext,
      coachType,
    );

    // Update profile with new guidance
    await prisma.triarvonProfile.update({
      where: { id: profileId },
      data: {
        strategistPlan: guidance,
      },
    });
  } catch (error) {
    console.error("[Coach Triarvon] Strategist error:", error);
  }
}

export const POST = withErrorHandler(handler);
