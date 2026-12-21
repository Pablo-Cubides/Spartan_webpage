import { Redis } from "@upstash/redis";
import { enforceSimpleRateLimit } from "./requestRateLimit";

/**
 * Rate limit compartido entre instancias (Upstash Redis, ventana fija).
 *
 * En serverless cada instancia tiene su propio Map, así que enforceSimpleRateLimit solo limita dentro de una
 * instancia. Este limitador cuenta en Redis. Si faltan UPSTASH_REDIS_REST_URL/TOKEN, o Redis falla, NO se cierra
 * para todos: se degrada al Map en memoria y se registra un aviso (F1/S3).
 */

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: number;
  backend: "redis" | "memory";
}

type CounterStore = {
  incr(key: string): Promise<number>;
  pexpire(key: string, milliseconds: number): Promise<unknown>;
};

let store: CounterStore | null | undefined;
let warnedMissingConfig = false;

function getStore(): CounterStore | null {
  if (store !== undefined) return store;
  const url = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (!url || !token) {
    if (!warnedMissingConfig) {
      warnedMissingConfig = true;
      console.warn(
        "[rateLimit] Faltan UPSTASH_REDIS_REST_URL/TOKEN: rate limit en memoria por instancia (no compartido).",
      );
    }
    store = null;
    return store;
  }
  store = new Redis({ url, token }) as unknown as CounterStore;
  return store;
}

/** Solo para pruebas: sustituye el almacén de contadores (o null para forzar el Map en memoria). */
export function __setRateLimitStoreForTests(
  testStore: CounterStore | null | undefined,
): void {
  store = testStore;
}

export async function enforceDistributedRateLimit(
  key: string,
  limit: number,
  windowMs: number,
): Promise<RateLimitResult> {
  const redis = getStore();
  if (redis) {
    const now = Date.now();
    const windowIndex = Math.floor(now / windowMs);
    const resetAt = (windowIndex + 1) * windowMs;
    const redisKey = `rl:${key}:${windowIndex}`;
    try {
      const count = await redis.incr(redisKey);
      if (count === 1) {
        await redis.pexpire(redisKey, windowMs + 1000);
      }
      return {
        allowed: count <= limit,
        remaining: Math.max(0, limit - count),
        resetAt,
        backend: "redis",
      };
    } catch (error) {
      console.warn(
        "[rateLimit] Upstash falló; se usa el límite en memoria para esta petición:",
        error instanceof Error ? error.message : "error desconocido",
      );
    }
  }
  return { ...enforceSimpleRateLimit(key, limit, windowMs), backend: "memory" };
}
