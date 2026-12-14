import { NextResponse } from "next/server";
import { prisma } from "@/lib/server/prisma";
import { withErrorHandler } from "@/lib/api/error-handler";
import { copToUsdCents } from "@/lib/server/stripe";
import { APP_CONFIG } from "@/lib/asesor-estilo/config/app.config";

const getHandler = async () => {
  const packages = await prisma.creditPackage.findMany({
    where: { is_active: true },
    orderBy: { created_at: "desc" },
  });
  return NextResponse.json({
    packages: packages.map((pack) => ({
      ...pack,
      usdCents: copToUsdCents(pack.price),
    })),
    costs: {
      analysis: APP_CONFIG.credits.COST_PER_ANALYSIS,
      generation: APP_CONFIG.credits.COST_PER_GENERATION,
    },
  });
};

export const GET = withErrorHandler(getHandler);
