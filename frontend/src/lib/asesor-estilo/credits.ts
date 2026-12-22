import { APP_CONFIG } from './config/app.config';
import { CreditError } from './errors';
import { reserveCredits, refundReservation } from '../server/credits';
import { prisma } from '../server/prisma';

/**
 * CREDIT SYSTEM - Integrated with Triarvon Platform
 */

/**
 * Gets the cost of a specific action.
 */
export function getActionCost(action: 'analyze' | 'generate' | 'edit'): number {
  switch (action) {
    case 'analyze':
      return APP_CONFIG.credits.COST_PER_ANALYSIS;
    case 'generate':
      return APP_CONFIG.credits.COST_PER_GENERATION;
    case 'edit':
      return APP_CONFIG.credits.COST_PER_GENERATION;
    default:
      return 0;
  }
}

export type AsesorAction = 'analyze' | 'generate' | 'edit';

/** A credit reservation made before calling the AI (P2, F2). null when the action is free. */
export type CreditReservation = { usageId: number; userId: number; cost: number; action: AsesorAction } | null;

/**
 * Reserve the cost of an action BEFORE calling the AI (P2, F2).
 * The discount is atomic: with concurrent requests only as many pass as the balance allows.
 * Throws CreditError (402) when there is no session, no user or not enough credits.
 */
export async function reserveForAction(
  uid: string | undefined, // Firebase UID
  action: AsesorAction,
  metadata?: Record<string, string | number | boolean>
): Promise<CreditReservation> {
  const cost = getActionCost(action);
  if (cost === 0 || !APP_CONFIG.credits.ENFORCE_CREDITS) return null;

  if (!uid) {
    throw new CreditError('You must log in to use this function.', cost, 0);
  }

  const user = await prisma.user.findUnique({ where: { uid }, select: { id: true } });
  if (!user) {
    throw new CreditError('User not found.', cost, 0);
  }

  const usageId = await reserveCredits(user.id, cost, action, { action, ...(metadata ?? {}) });
  if (usageId === null) {
    const fresh = await prisma.user.findUnique({ where: { id: user.id }, select: { credits: true } });
    const available = fresh?.credits ?? 0;
    throw new CreditError(`Insufficient credits. Required: ${cost}, Available: ${available}`, cost, available);
  }
  return { usageId, userId: user.id, cost, action };
}

/**
 * Give back a reservation when the AI did not deliver a result (P2, F2). Never throws: a failed refund is
 * logged with the reservation id for manual review, and the original error still reaches the client.
 */
export async function refundAction(reservation: CreditReservation, reason: string): Promise<void> {
  if (!reservation) return;
  try {
    await refundReservation(reservation.usageId, reason);
  } catch (error) {
    console.error('[Credits] Refund failed for reservation', reservation.usageId, error);
  }
}

// Legacy/Unused functions kept for compatibility if needed, but stubbed
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function checkCredits(_sessionId: string): Promise<number> {
  return 0; 
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function addCredits(_sessionId: string, _amount: number): Promise<{ ok: boolean; newBalance: number }> {
  return { ok: false, newBalance: 0 };
}
