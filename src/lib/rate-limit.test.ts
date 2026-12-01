import { describe, it, expect, beforeEach } from 'vitest';
import {
  checkRateLimit,
  resetRateLimitStore,
  RATE_LIMIT_PRESETS,
  rateLimitExceededResponse,
} from './rate-limit';

describe('Rate Limiter', () => {
  beforeEach(() => {
    resetRateLimitStore();
  });

  it('permite requisições dentro do limite', () => {
    const config = { windowMs: 1000, maxRequests: 2 };
    const now = 100000;

    const r1 = checkRateLimit('user-1', config, now);
    expect(r1.allowed).toBe(true);
    expect(r1.remaining).toBe(1);

    const r2 = checkRateLimit('user-1', config, now + 100);
    expect(r2.allowed).toBe(true);
    expect(r2.remaining).toBe(0);
  });

  it('bloqueia requisições acima do limite e calcula retryAfterSeconds', () => {
    const config = { windowMs: 1000, maxRequests: 1 };
    const now = 100000;

    const r1 = checkRateLimit('user-1', config, now);
    expect(r1.allowed).toBe(true);

    const r2 = checkRateLimit('user-1', config, now + 200);
    expect(r2.allowed).toBe(false);
    expect(r2.remaining).toBe(0);
    expect(r2.retryAfterSeconds).toBe(1);
    expect(r2.resetAt).toBe(now + 1000);
  });

  it('libera requisições após o término da janela temporal', () => {
    const config = { windowMs: 1000, maxRequests: 1 };
    const now = 100000;

    expect(checkRateLimit('user-1', config, now).allowed).toBe(true);
    expect(checkRateLimit('user-1', config, now + 500).allowed).toBe(false);

    // Após 1000ms da primeira requisição
    const r3 = checkRateLimit('user-1', config, now + 1100);
    expect(r3.allowed).toBe(true);
  });

  it('exporta presets corretos', () => {
    expect(RATE_LIMIT_PRESETS.syncPull).toEqual({ windowMs: 60_000, maxRequests: 60 });
    expect(RATE_LIMIT_PRESETS.syncPush).toEqual({ windowMs: 60_000, maxRequests: 60 });
    expect(RATE_LIMIT_PRESETS.syncMigrate).toEqual({ windowMs: 60_000, maxRequests: 10 });
    expect(RATE_LIMIT_PRESETS.photoUpload).toEqual({ windowMs: 60_000, maxRequests: 20 });
  });

  it('gera resposta de erro 429 correta', async () => {
    const res = rateLimitExceededResponse(5, 'Aguarde');
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('5');
    const data = await res.json();
    expect(data).toEqual({ error: 'Aguarde' });
  });
});
