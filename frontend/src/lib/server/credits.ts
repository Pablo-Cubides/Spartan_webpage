import { prisma } from "./prisma";
import { Prisma } from "@prisma/client";

export async function hasSufficientCredits(
  userId: number,
  amount: number,
): Promise<boolean> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { credits: true },
  });
  return (user?.credits ?? 0) >= amount;
}

export async function consumeCredits(
  userId: number,
  amount: number,
  operation: string,
  metadata?: Prisma.InputJsonValue,
): Promise<boolean> {
  try {
    return await prisma.$transaction(async (tx) => {
      if (!Number.isInteger(amount) || amount <= 0) return false;
      const claimed = await tx.user.updateMany({
        where: { id: userId, credits: { gte: amount } },
        data: { credits: { decrement: amount } },
      });
      if (claimed.count !== 1) {
        return false;
      }

      // Decrement credits
      const updatedUser = await tx.user.findUniqueOrThrow({
        where: { id: userId },
        select: { credits: true },
      });

      // Log usage to CreditUsage table
      await tx.creditUsage.create({
        data: {
          user_id: userId,
          amount: amount,
          operation: operation,
          description: `Used ${amount} credit(s) for ${operation}`,
          balance_after: updatedUser.credits,
          metadata: metadata ?? undefined,
        },
      });

      return true;
    });
  } catch (error) {
    console.error("Error consuming credits:", error);
    return false;
  }
}
