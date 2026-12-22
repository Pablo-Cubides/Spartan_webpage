import { NextResponse } from 'next/server';
import { verifyIdToken } from '@/lib/server/firebaseAdmin';
import { analyzeClothingWithGemini } from '@/lib/asesor-estilo/ai/gemini';
import { appendLog } from '@/lib/asesor-estilo/ai/logger';
import { enforceRateLimit, getRequestIdentifier } from '@/lib/asesor-estilo/rate-limit';
import { reserveForAction, refundAction, type CreditReservation } from '@/lib/asesor-estilo/credits';
import { validateImageUrl } from '@/lib/asesor-estilo/validation/image';
import { getCached, setCached, generateAnalysisCacheKey } from '@/lib/asesor-estilo/cache';
import { getImageBuffer, calculateImageHash } from '@/lib/asesor-estilo/validation/image';
import { extractErrorInfo } from '@/lib/asesor-estilo/errors';
import { APP_CONFIG } from '@/lib/asesor-estilo/config/app.config';

export async function POST(req: Request): Promise<Response> {
    const startTime = Date.now();

    try {
        // Parse request body
        const { imageUrl, locale } = await req.json();

        const auth = req.headers.get('authorization') || '';
        let userId: string | undefined;
        let emailVerified = false;

        if (auth.startsWith('Bearer ')) {
            try {
                const idToken = auth.split('Bearer ')[1];
                const decoded = await verifyIdToken(idToken);
                userId = decoded.uid;
                emailVerified = !!decoded.email_verified;
            } catch {
                // ignore invalid token
            }
        }

        // P2 (F2): sin sesión, 401 antes de cualquier otra cosa (validar, caché o IA)
        if (!userId) {
            return NextResponse.json(
                { error: 'UNAUTHENTICATED', message: 'Debes iniciar sesión para usar esta herramienta.' },
                { status: 401 }
            );
        }

        if (!imageUrl) {
            return NextResponse.json(
                { error: 'MISSING_IMAGE_URL', message: 'imageUrl is required' },
                { status: 400 }
            );
        }

        const effectiveLocale = locale || 'es';
        const effectiveSessionId = userId || getRequestIdentifier(req);

        await appendLog({
            phase: 'api.analyze-clothing.received',
            imageUrl: APP_CONFIG.compliance.PRIVACY_MODE ? '[redacted]' : imageUrl,
            locale: effectiveLocale,
            sessionId: effectiveSessionId,
            timestamp: Date.now(),
        });

        // 1. Rate limiting
        await enforceRateLimit(effectiveSessionId, 'analyze');

        // 2. Validate image
        const validation = await validateImageUrl(imageUrl);
        if (!validation.valid) {
            return NextResponse.json(
                {
                    error: 'INVALID_IMAGE',
                    message: validation.error,
                    details: validation.details,
                },
                { status: 400 }
            );
        }

        // 3. Email verificado antes de la caché y del cobro (D19: el cliente muestra el aviso de verificación)
        if (!emailVerified) {
            return NextResponse.json(
                {
                    error: 'EMAIL_NOT_VERIFIED',
                    message: 'Debes verificar tu email para usar esta herramienta.',
                },
                { status: 403 }
            );
        }

        // 4. Caché por usuario (D14): un acierto del mismo usuario sale gratis; otro usuario con la misma foto paga
        const imageBuffer = await getImageBuffer(imageUrl);
        const imageHash = calculateImageHash(imageBuffer);
        const cacheKey = generateAnalysisCacheKey(`clothing_${userId}:${imageHash}`, effectiveLocale);

        const cached = await getCached(cacheKey);
        if (cached) {
            await appendLog({
                phase: 'api.analyze-clothing.cache_hit',
                imageHash: imageHash.substring(0, 16),
                durationMs: Date.now() - startTime,
                timestamp: Date.now(),
            });

            return NextResponse.json({
                analysis: cached,
                workingUrl: imageUrl,
                cached: true,
            });
        }

        // 5. Reserva antes de la IA (P2): con peticiones simultáneas solo pasan las que cubre el saldo
        const reservation: CreditReservation = await reserveForAction(userId, 'analyze', { route: 'analyze-clothing' });
        let delivered = false;
        try {
            // 6. Análisis de ROPA. Si la IA falla lanza AnalysisUnavailableError (D18): 503 y sin cobro
            const analysis = await analyzeClothingWithGemini(imageUrl, effectiveLocale);

            await setCached(cacheKey, analysis);

            await appendLog({
                phase: 'api.analyze-clothing.result',
                imageUrl: APP_CONFIG.compliance.PRIVACY_MODE ? '[redacted]' : imageUrl,
                success: true,
                bodyOk: analysis.bodyOk,
                bodyType: analysis.bodyType,
                currentStyle: analysis.currentStyle,
                durationMs: Date.now() - startTime,
                timestamp: Date.now(),
            });

            delivered = true;
            return NextResponse.json({
                analysis,
                workingUrl: imageUrl,
                cached: false,
            });
        } finally {
            // Sin resultado entregado (error o excepción), se devuelve el crédito reservado
            if (!delivered) await refundAction(reservation, 'analyze-clothing: no result delivered');
        }

    } catch (error: unknown) {
        // Extract error information
        const errorInfo = extractErrorInfo(error);

        // Log error
        await appendLog({
            phase: 'api.analyze-clothing.error',
            error: errorInfo.message,
            code: errorInfo.code,
            statusCode: errorInfo.statusCode,
            durationMs: Date.now() - startTime,
            timestamp: Date.now(),
        });

        // Return error response
        return NextResponse.json(
            {
                error: errorInfo.code,
                message: errorInfo.message,
                ...errorInfo.details,
            },
            { status: errorInfo.statusCode }
        );
    }
}
