import { betterAuth } from 'better-auth';
import { NextResponse } from 'next/server';
import { getDbPool, isDatabaseConfigured } from '@/lib/db';
import type { AuthUserSummary } from '@/types/sync';

const SESSION_EXPIRES_IN_SECONDS = 60 * 60 * 24 * 30; // 30 dias (FR-001)
const SESSION_UPDATE_AGE_SECONDS = 60 * 60 * 24; // Renovação automática a cada 24h

type BetterAuthInstance = ReturnType<typeof createBetterAuthInstance>;

function createBetterAuthInstance() {
  const secret =
    process.env.BETTER_AUTH_SECRET?.trim() ||
    'ironpulse-dev-secret-change-in-production-min-32-chars';

  if (
    !process.env.BETTER_AUTH_SECRET?.trim() &&
    process.env.NODE_ENV === 'production'
  ) {
    console.warn(
      '[IronPulse Auth] BETTER_AUTH_SECRET não configurada; configure um segredo forte no servidor.'
    );
  }

  const baseURL =
    process.env.BETTER_AUTH_URL?.trim() ||
    process.env.NEXT_PUBLIC_BETTER_AUTH_URL?.trim() ||
    (process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : undefined) ||
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : undefined) ||
    'http://localhost:3000';

  const trustedOrigins = Array.from(
    new Set(
      [
        baseURL,
        process.env.BETTER_AUTH_URL?.trim(),
        process.env.NEXT_PUBLIC_BETTER_AUTH_URL?.trim(),
        process.env.VERCEL_PROJECT_PRODUCTION_URL
          ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
          : undefined,
        process.env.VERCEL_URL
          ? `https://${process.env.VERCEL_URL}`
          : undefined,
        ...(process.env.BETTER_AUTH_TRUSTED_ORIGINS?.split(',').map((s) =>
          s.trim()
        ) ?? []),
      ].filter((origin): origin is string => Boolean(origin))
    )
  );

  return betterAuth({
    database: getDbPool(),
    secret,
    baseURL,
    trustedOrigins,
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      requireEmailVerification: false,
    },
    session: {
      expiresIn: SESSION_EXPIRES_IN_SECONDS,
      updateAge: SESSION_UPDATE_AGE_SECONDS,
      cookieCache: {
        enabled: true,
        maxAge: 300,
      },
    },
    rateLimit: {
      enabled: true,
      window: 60,
      max: 100,
      storage: 'database',
      customRules: {
        '/sign-in/email': { window: 60, max: 5 },
        '/sign-up/email': { window: 300, max: 5 },
        '/change-password': { window: 60, max: 5 },
      },
    },
  });
}

const globalForAuth = globalThis as unknown as {
  ironpulseAuth?: BetterAuthInstance;
};

export function getAuth(): BetterAuthInstance {
  if (!globalForAuth.ironpulseAuth) {
    globalForAuth.ironpulseAuth = createBetterAuthInstance();
  }
  return globalForAuth.ironpulseAuth;
}

export interface VerifiedServerSession {
  user: AuthUserSummary;
  sessionId: string;
}

export async function getServerSession(
  reqHeaders: Headers
): Promise<VerifiedServerSession | null> {
  if (!isDatabaseConfigured()) {
    return null;
  }
  try {
    const auth = getAuth();
    const result = await auth.api.getSession({
      headers: reqHeaders,
    });
    if (!result?.user?.id || !result?.session?.id) {
      return null;
    }
    return {
      user: {
        id: result.user.id,
        email: result.user.email,
        name: result.user.name || 'Atleta',
      },
      sessionId: result.session.id,
    };
  } catch {
    return null;
  }
}

export function unauthorizedResponse() {
  return NextResponse.json(
    { error: 'Sessão inválida ou expirada. Faça login novamente.' },
    { status: 401 }
  );
}

export function databaseUnavailableResponse() {
  return NextResponse.json(
    { error: 'Serviço de nuvem não configurado no servidor.' },
    { status: 503 }
  );
}
