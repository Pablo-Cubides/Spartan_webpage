// Coach Triarvon - Reports API (Admin Only)
// Layer 3: Community Analytics

import { NextResponse, NextRequest } from "next/server";
import { prisma } from "@/lib/server/prisma";
import { verifyIdToken } from "@/lib/server/firebaseAdmin";
import { withErrorHandler, AuthenticationError } from "@/lib/api/error-handler";
import { buildCommunityReport } from "@/lib/coach-triarvon/communityReport";
import { COACH_SETTINGS } from "@/lib/coach-triarvon/config/coaches.config";

// GET - Fetch existing reports
const getHandler = async (request: NextRequest) => {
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

  // Check if user is admin
  const user = await prisma.user.findUnique({
    where: { uid: decoded.uid },
    select: { role: true },
  });

  if (!user || user.role !== "admin") {
    return NextResponse.json(
      { error: "UNAUTHORIZED", message: "Admin access required" },
      { status: 403 },
    );
  }

  // Get existing reports
  const reports = await prisma.coachAnalytics.findMany({
    orderBy: { created_at: "desc" },
    take: 10,
  });

  return NextResponse.json({ reports });
};

// POST - Generate a new community report
const postHandler = async (request: NextRequest) => {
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

  // Check if user is admin
  const user = await prisma.user.findUnique({
    where: { uid: decoded.uid },
    select: { role: true },
  });

  if (!user || user.role !== "admin") {
    return NextResponse.json(
      { error: "UNAUTHORIZED", message: "Admin access required" },
      { status: 403 },
    );
  }

  // Check if we have enough data
  const conversationsWithMessages = await prisma.coachConversation.findMany({
    where: {
      messageCount: { gte: COACH_SETTINGS.ANALYTICS_MIN_MESSAGES },
    },
    // Sin mensajes (F3/A2): solo tipo de coach, número de mensajes y el usuario para contar usuarios distintos
    select: {
      coachType: true,
      messageCount: true,
      profile: {
        select: { user_id: true },
      },
    },
  });

  // Get unique users
  const uniqueUsers = new Set(
    conversationsWithMessages.map((c) => c.profile.user_id),
  );

  if (uniqueUsers.size < COACH_SETTINGS.ANALYTICS_MIN_USERS) {
    return NextResponse.json(
      {
        error: "INSUFFICIENT_DATA",
        message: `Need at least ${COACH_SETTINGS.ANALYTICS_MIN_USERS} users with ${COACH_SETTINGS.ANALYTICS_MIN_MESSAGES}+ messages. Currently have ${uniqueUsers.size} users.`,
      },
      { status: 400 },
    );
  }

  // Informe con cifras agregadas, sin texto de mensajes y sin enviar nada a servicios externos (F3/A2)
  const reportContent = buildCommunityReport(
    conversationsWithMessages.map((c) => ({
      coachType: c.coachType,
      messageCount: c.messageCount,
      userId: c.profile.user_id,
    })),
  );

  // Save report
  const report = await prisma.coachAnalytics.create({
    data: {
      reportDate: new Date(),
      reportType: "on_demand",
      content: reportContent,
      userCount: uniqueUsers.size,
      messageCount: conversationsWithMessages.reduce(
        (sum, c) => sum + c.messageCount,
        0,
      ),
    },
  });

  return NextResponse.json({
    success: true,
    report: {
      id: report.id,
      content: reportContent,
      userCount: report.userCount,
      messageCount: report.messageCount,
      createdAt: report.created_at,
    },
  });
};

export const GET = withErrorHandler(getHandler);
export const POST = withErrorHandler(postHandler);
