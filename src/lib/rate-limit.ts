export interface RateLimitConfig {
  windowMs: number;
  maxRequests: number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
  resetAt: number;
}

const globalForRateLimit = globalThis as unknown as {
  rateLimitStore?: Map<string, number[]>;
};

function getRateLimitStore(): Map<string, number[]> {
  if (!globalForRateLimit.rateLimitStore) {
    globalForRateLimit.rateLimitStore = new Map<string, number[]>();
  }
  return globalForRateLimit.rateLimitStore;
}

const MAX_STORE_KEYS = 10_000;

export function resetRateLimitStore(): void {
  const store = getRateLimitStore();
  store.clear();
}

export const RATE_LIMIT_PRESETS: Record<string, RateLimitConfig> = {
  syncPull: { windowMs: 60_000, maxRequests: 60 },
  syncPush: { windowMs: 60_000, maxRequests: 60 },
  syncMigrate: { windowMs: 60_000, maxRequests: 10 },
  photoUpload: { windowMs: 60_000, maxRequests: 20 },
};

export function checkRateLimit(
  key: string,
  config: RateLimitConfig,
  now: number = Date.now()
): RateLimitResult {
  const store = getRateLimitStore();

  // Prune map size if exceeding max keys
  if (store.size >= MAX_STORE_KEYS && !store.has(key)) {
    for (const [k, timestamps] of store.entries()) {
      const valid = timestamps.filter((t) => now - t < config.windowMs);
      if (valid.length === 0) {
        store.delete(k);
      } else if (store.size >= MAX_STORE_KEYS) {
        store.delete(k);
        break;
      }
    }
  }

  let timestamps = store.get(key) || [];

  // Prune timestamps older than windowMs
  const windowStart = now - config.windowMs;
  timestamps = timestamps.filter((t) => t > windowStart);

  if (timestamps.length >= config.maxRequests) {
    const oldest = timestamps[0];
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((oldest + config.windowMs - now) / 1000)
    );
    const resetAt = oldest + config.windowMs;
    store.set(key, timestamps);
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds,
      resetAt,
    };
  }

  timestamps.push(now);
  store.set(key, timestamps);

  const remaining = Math.max(0, config.maxRequests - timestamps.length);
  const resetAt = timestamps.length > 0 ? timestamps[0] + config.windowMs : now + config.windowMs;

  return {
    allowed: true,
    remaining,
    retryAfterSeconds: 0,
    resetAt,
  };
}

export function rateLimitExceededResponse(
  retryAfterSeconds: number,
  message?: string
): Response {
  const defaultMsg =
    'Muitas requisições. Aguarde alguns segundos e tente novamente.';
  return new Response(
    JSON.stringify({ error: message || defaultMsg }),
    {
      status: 429,
      headers: {
        'Content-Type': 'application/json',
        'Retry-After': String(retryAfterSeconds),
      },
    }
  );
}
