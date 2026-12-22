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

export type PurchaseReversalStatus = "refunded" | "charged_back";

export type PurchaseReversalResult = {
  /** true only for the single call that moved a completed purchase out of "completed". */
  reversed: boolean;
  /** Credits actually removed from the user's balance. */
  deducted: number;
  /** Credits of this purchase that the user had already spent (not recoverable). */
  shortfall: number;
};

/**
 * Reverse the credits of a MercadoPago purchase after a refund or chargeback.
 *
 * Policy (Pagos, 2026-12-14):
 * - Only a purchase in "completed" gives credits back; the move completed → refunded/charged_back
 *   is claimed atomically, so retries and concurrent notifications deduct once.
 * - The user's row is locked and at most min(balance, credits_received) is removed: the balance
 *   never goes negative. Credits already spent are recorded as `shortfall` in CreditUsage.metadata
 *   for manual review (the purchase is still closed; there is no carried debt).
 * - A purchase that never completed (pending/failed) is closed with the new status and no balance change.
 * - refunded/charged_back are terminal: a later "approved" notification cannot reopen them.
 */
export async function reversePurchaseCredits(
  purchaseId: number,
  newStatus: PurchaseReversalStatus,
  paymentId: string,
): Promise<PurchaseReversalResult> {
  return prisma.$transaction(async (tx) => {
    const purchase = await tx.purchase.findUnique({
      where: { id: purchaseId },
      select: { user_id: true, credits_received: true },
    });
    if (!purchase) return { reversed: false, deducted: 0, shortfall: 0 };

    const claimed = await tx.purchase.updateMany({
      where: { id: purchaseId, status: "completed" },
      data: { status: newStatus, payment_id: paymentId },
    });
    if (claimed.count !== 1) {
      await tx.purchase.updateMany({
        where: { id: purchaseId, status: { in: ["pending", "failed"] } },
        data: { status: newStatus, payment_id: paymentId },
      });
      return { reversed: false, deducted: 0, shortfall: 0 };
    }

    const rows = await tx.$queryRaw<{ credits: number }[]>`
      SELECT credits FROM "User" WHERE id = ${purchase.user_id} FOR UPDATE`;
    const balance = Math.max(rows[0]?.credits ?? 0, 0);
    const deducted = Math.min(balance, purchase.credits_received);
    const shortfall = purchase.credits_received - deducted;

    const updated = await tx.user.update({
      where: { id: purchase.user_id },
      data: { credits: { decrement: deducted } },
      select: { credits: true },
    });

    await tx.creditUsage.create({
      data: {
        user_id: purchase.user_id,
        amount: deducted,
        operation:
          newStatus === "refunded" ? "purchase_refund" : "purchase_chargeback",
        description: `Reversed ${deducted} of ${purchase.credits_received} credit(s) of purchase ${purchaseId} (${newStatus})`,
        balance_after: updated.credits,
        metadata: {
          purchase_id: purchaseId,
          payment_id: paymentId,
          status: newStatus,
          credits_received: purchase.credits_received,
          deducted,
          shortfall,
        },
      },
    });

    return { reversed: true, deducted, shortfall };
  });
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
