// Coach Triarvon - Credits Management (F2, pagos-f2-diseno.md P2 + P3)
//
// Cada mensaje se reserva ANTES de llamar a la IA, en este orden:
//   1. Bienvenida: welcome_remaining > 0 (solo con email verificado). Una sola vez por cuenta: no se renueva.
//   2. Mensajes ya pagados: paid_left > 0.
//   3. Crédito nuevo: credits >= 1 baja 1 y paid_left += MESSAGES_PER_CREDIT - 1 (1 crédito = 5 mensajes).
// Si la IA falla, se devuelve UN mensaje al fondo del que salió (refundCoachMessage).
//
// La reserva corre en una transacción que bloquea la fila de CoachFreeMessages del usuario (el UPDATE inicial),
// así que las peticiones simultáneas del mismo usuario se atienden una detrás de otra: con 1 crédito y 6 mensajes
// a la vez pasan exactamente 5.

import { prisma } from '../server/prisma';
import { COACH_SETTINGS } from './config/coaches.config';

export const WELCOME_MESSAGES = 10;

export type CoachReservationKind = 'welcome' | 'paid' | 'credit';
export type CoachReservation = { kind: CoachReservationKind; userId: number };
export type CoachReserveResult =
    | { ok: true; reservation: CoachReservation }
    | { ok: false; reason: 'EMAIL_NOT_VERIFIED' | 'INSUFFICIENT_CREDITS' };

function getCurrentMonthYear(): string {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export async function reserveCoachMessage(userId: number, emailVerified: boolean): Promise<CoachReserveResult> {
    return prisma.$transaction(async (tx): Promise<CoachReserveResult> => {
        // La fila nace la primera vez que el usuario usa el coach, con welcome_remaining = 10 (DEFAULT de la BD).
        // skipDuplicates = INSERT … ON CONFLICT DO NOTHING: seguro con peticiones simultáneas.
        await tx.coachFreeMessages.createMany({
            data: [{ user_id: userId, monthYear: getCurrentMonthYear() }],
            skipDuplicates: true,
        });

        // Bloquea la fila hasta el final de la transacción y lee el estado actual
        const row = await tx.coachFreeMessages.update({
            where: { user_id: userId },
            data: { updated_at: new Date() },
            select: { welcome_remaining: true, paid_left: true },
        });

        if (emailVerified && row.welcome_remaining > 0) {
            await tx.coachFreeMessages.update({
                where: { user_id: userId },
                data: { welcome_remaining: { decrement: 1 } },
            });
            return { ok: true, reservation: { kind: 'welcome', userId } };
        }

        if (row.paid_left > 0) {
            await tx.coachFreeMessages.update({
                where: { user_id: userId },
                data: { paid_left: { decrement: 1 } },
            });
            return { ok: true, reservation: { kind: 'paid', userId } };
        }

        const claimed = await tx.user.updateMany({
            where: { id: userId, credits: { gte: 1 } },
            data: { credits: { decrement: 1 } },
        });
        if (claimed.count === 1) {
            const extra = COACH_SETTINGS.MESSAGES_PER_CREDIT - 1;
            await tx.coachFreeMessages.update({
                where: { user_id: userId },
                data: { paid_left: { increment: extra } },
            });
            const user = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { credits: true } });
            await tx.creditUsage.create({
                data: {
                    user_id: userId,
                    amount: 1,
                    operation: 'coach_messages',
                    description: `1 credit = ${COACH_SETTINGS.MESSAGES_PER_CREDIT} coach messages`,
                    balance_after: user.credits,
                    metadata: { messages: COACH_SETTINGS.MESSAGES_PER_CREDIT },
                },
            });
            return { ok: true, reservation: { kind: 'credit', userId } };
        }

        // Sin verificar y sin saldo: 403 para que la pantalla muestre el aviso de verificación, no «compra créditos»
        return { ok: false, reason: emailVerified ? 'INSUFFICIENT_CREDITS' : 'EMAIL_NOT_VERIFIED' };
    });
}

/**
 * Devuelve UN mensaje al fondo del que salió cuando la IA no respondió.
 * En 'credit' no se devuelve el crédito: queda como un mensaje pagado más (mismo valor) y así no hay que
 * restar paid_left mientras otras peticiones lo usan. Nunca lanza: un fallo se registra para revisión manual.
 */
export async function refundCoachMessage(reservation: CoachReservation): Promise<void> {
    try {
        await prisma.coachFreeMessages.updateMany({
            where: { user_id: reservation.userId },
            data: reservation.kind === 'welcome'
                ? { welcome_remaining: { increment: 1 } }
                : { paid_left: { increment: 1 } },
        });
    } catch (error) {
        console.error('[Coach Triarvon] Refund failed for user', reservation.userId, reservation.kind, error);
    }
}

// Get user's credit status for display
export async function getCreditStatus(userId: number): Promise<{
    credits: number;
    welcomeRemaining: number;
    paidLeft: number;
    messagesRemaining: number;
}> {
    const [user, row] = await Promise.all([
        prisma.user.findUnique({ where: { id: userId }, select: { credits: true } }),
        prisma.coachFreeMessages.findUnique({
            where: { user_id: userId },
            select: { welcome_remaining: true, paid_left: true },
        }),
    ]);

    const credits = user?.credits ?? 0;
    // Sin fila todavía: la bienvenida aún no se ha empezado a usar
    const welcomeRemaining = row ? row.welcome_remaining : WELCOME_MESSAGES;
    const paidLeft = row?.paid_left ?? 0;

    return {
        credits,
        welcomeRemaining,
        paidLeft,
        messagesRemaining: welcomeRemaining + paidLeft + credits * COACH_SETTINGS.MESSAGES_PER_CREDIT,
    };
}
