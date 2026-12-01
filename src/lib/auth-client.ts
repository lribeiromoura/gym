'use client';

import { createAuthClient } from 'better-auth/react';
import type { AuthUserSummary } from '@/types/sync';

export type AuthErrorContext = 'login' | 'signup' | 'password' | 'session';

export interface AuthErrorLike {
  code?: string;
  message?: string;
  status?: number;
}

export type AuthUserResult =
  | { ok: true; user: AuthUserSummary }
  | { ok: false; error: string; status?: number; code?: string };

export type AuthActionResult =
  | { ok: true }
  | { ok: false; error: string; status?: number; code?: string };

export type SessionCheckResult =
  | { status: 'authenticated'; user: AuthUserSummary }
  | { status: 'unauthenticated' }
  | { status: 'offline' };

const RATE_LIMIT_MESSAGE =
  'Muitas tentativas em sequência. Aguarde alguns instantes e tente novamente.';
const NETWORK_ERROR_MESSAGE =
  'Sem conexão com o servidor. Verifique sua internet e tente novamente.';
const SERVER_ERROR_MESSAGE =
  'Erro no servidor. Tente novamente em instantes.';
const GENERIC_LOGIN_ERROR_MESSAGE = 'E-mail ou senha inválidos.';

/**
 * Instância cliente do Better Auth configurada para cookies `httpOnly` na mesma origem.
 */
export const authClient = createAuthClient({
  baseURL:
    typeof window !== 'undefined'
      ? window.location.origin
      : process.env.NEXT_PUBLIC_BETTER_AUTH_URL || 'http://localhost:3000',
});

function isRateLimitError(error: AuthErrorLike): boolean {
  if (error.status === 429) return true;
  const code = (error.code ?? '').toUpperCase();
  const message = (error.message ?? '').toLowerCase();
  return (
    code.includes('RATE_LIMIT') ||
    code.includes('TOO_MANY_REQUESTS') ||
    message.includes('rate limit') ||
    message.includes('too many requests') ||
    message.includes('muitas tentativas')
  );
}

function isNetworkError(error: AuthErrorLike): boolean {
  if (error.status === 0) return true;
  if (error.status !== undefined && error.status >= 400) return false;

  const code = (error.code ?? '').toUpperCase();
  const message = (error.message ?? '').toLowerCase();

  return (
    code.includes('NETWORK') ||
    code.includes('FETCH') ||
    code.includes('OFFLINE') ||
    message.includes('failed to fetch') ||
    message.includes('networkerror') ||
    message.includes('network request failed') ||
    message.includes('load failed') ||
    message.includes('err_network') ||
    message.includes('econnrefused') ||
    message.includes('offline') ||
    message.includes('sem conexão') ||
    message.includes('timeout') ||
    message.includes('aborted')
  );
}

function toAuthErrorLike(err: unknown): AuthErrorLike {
  if (typeof err === 'object' && err !== null) {
    const record = err as Record<string, unknown>;
    const nestedError =
      typeof record.error === 'object' && record.error !== null
        ? (record.error as Record<string, unknown>)
        : null;

    const status =
      typeof record.status === 'number'
        ? record.status
        : typeof nestedError?.status === 'number'
          ? nestedError.status
          : err instanceof TypeError
            ? 0
            : undefined;

    const code =
      typeof record.code === 'string'
        ? record.code
        : typeof nestedError?.code === 'string'
          ? nestedError.code
          : undefined;

    const message =
      typeof record.message === 'string'
        ? record.message
        : typeof nestedError?.message === 'string'
          ? nestedError.message
          : err instanceof Error
            ? err.message
            : undefined;

    return { status, code, message };
  }

  if (typeof err === 'string') {
    return { message: err };
  }

  return { status: 0 };
}

/**
 * Converte códigos/status de erro do Better Auth ou falhas de rede em mensagens pt-BR.
 * Em contexto de login, aplica regra estrita anti-enumeração (FR-001).
 */
export function mapAuthErrorToPtBr(
  error: AuthErrorLike | null | undefined,
  context: AuthErrorContext
): string {
  const normalized = error ?? {};

  if (isRateLimitError(normalized)) {
    return RATE_LIMIT_MESSAGE;
  }

  if (isNetworkError(normalized)) {
    return NETWORK_ERROR_MESSAGE;
  }

  if (typeof normalized.status === 'number' && normalized.status >= 500) {
    return SERVER_ERROR_MESSAGE;
  }

  const code = (normalized.code ?? '').toUpperCase();
  const message = (normalized.message ?? '').toLowerCase();

  if (context === 'login') {
    return GENERIC_LOGIN_ERROR_MESSAGE;
  }

  if (context === 'signup') {
    if (
      code.includes('USER_ALREADY_EXISTS') ||
      code.includes('EMAIL_ALREADY_EXISTS') ||
      message.includes('already exists') ||
      message.includes('use another email') ||
      message.includes('duplicate')
    ) {
      return 'Não foi possível criar a conta com este e-mail. Tente entrar ou use outro e-mail.';
    }

    if (
      code === 'PASSWORD_TOO_SHORT' ||
      message.includes('too short') ||
      message.includes('at least 8') ||
      message.includes('minimum') ||
      message.includes('8 characters')
    ) {
      return 'A senha deve ter no mínimo 8 caracteres.';
    }

    if (code === 'PASSWORD_TOO_LONG' || message.includes('too long')) {
      return 'A senha excede o tamanho máximo permitido.';
    }

    if (
      code === 'INVALID_EMAIL' ||
      message.includes('invalid email') ||
      message.includes('valid email')
    ) {
      return 'Informe um endereço de e-mail válido.';
    }

    return 'Não foi possível criar a conta. Verifique os dados e tente novamente.';
  }

  if (context === 'password') {
    if (
      code === 'INVALID_PASSWORD' ||
      code === 'INVALID_EMAIL_OR_PASSWORD' ||
      message.includes('invalid password') ||
      message.includes('incorrect') ||
      message.includes('wrong password')
    ) {
      return 'Senha atual incorreta.';
    }

    if (
      code === 'PASSWORD_TOO_SHORT' ||
      message.includes('too short') ||
      message.includes('at least 8') ||
      message.includes('minimum') ||
      message.includes('8 characters')
    ) {
      return 'A nova senha deve ter no mínimo 8 caracteres.';
    }

    if (code === 'PASSWORD_TOO_LONG' || message.includes('too long')) {
      return 'A nova senha excede o tamanho máximo permitido.';
    }

    if (
      normalized.status === 401 ||
      code === 'UNAUTHORIZED' ||
      code === 'SESSION_EXPIRED' ||
      code === 'SESSION_NOT_FRESH'
    ) {
      return 'Sua sessão expirou. Entre novamente para alterar a senha.';
    }

    return 'Não foi possível alterar a senha. Tente novamente.';
  }

  if (
    normalized.status === 401 ||
    code === 'UNAUTHORIZED' ||
    code === 'SESSION_EXPIRED' ||
    code === 'FAILED_TO_GET_SESSION'
  ) {
    return 'Sua sessão expirou. Entre novamente para continuar.';
  }

  return 'Não foi possível validar sua sessão. Tente novamente.';
}

/**
 * Autentica um usuário existente com e-mail e senha.
 */
export async function signInWithEmail(
  email: string,
  password: string
): Promise<AuthUserResult> {
  try {
    const result = await authClient.signIn.email({
      email: email.trim(),
      password,
    });

    if (result.error) {
      return {
        ok: false,
        error: mapAuthErrorToPtBr(result.error, 'login'),
        status: result.error.status,
        code: result.error.code,
      };
    }

    const user = result.data?.user;
    if (!user?.id || !user.email) {
      return {
        ok: false,
        error: mapAuthErrorToPtBr(null, 'login'),
      };
    }

    return {
      ok: true,
      user: {
        id: user.id,
        email: user.email,
        name: user.name ?? '',
      },
    };
  } catch (err) {
    const errorInfo = toAuthErrorLike(err);
    return {
      ok: false,
      error: mapAuthErrorToPtBr(errorInfo, 'login'),
      status: errorInfo.status,
      code: errorInfo.code,
    };
  }
}

/**
 * Cria uma nova conta com nome, e-mail e senha, iniciando sessão imediata.
 */
export async function signUpWithEmail(
  name: string,
  email: string,
  password: string
): Promise<AuthUserResult> {
  try {
    const result = await authClient.signUp.email({
      name: name.trim(),
      email: email.trim(),
      password,
    });

    if (result.error) {
      return {
        ok: false,
        error: mapAuthErrorToPtBr(result.error, 'signup'),
        status: result.error.status,
        code: result.error.code,
      };
    }

    const user = result.data?.user;
    if (!user?.id || !user.email) {
      return {
        ok: false,
        error: mapAuthErrorToPtBr(null, 'signup'),
      };
    }

    return {
      ok: true,
      user: {
        id: user.id,
        email: user.email,
        name: user.name ?? name.trim(),
      },
    };
  } catch (err) {
    const errorInfo = toAuthErrorLike(err);
    return {
      ok: false,
      error: mapAuthErrorToPtBr(errorInfo, 'signup'),
      status: errorInfo.status,
      code: errorInfo.code,
    };
  }
}

/**
 * Encerra a sessão atual do usuário no servidor e limpa o cookie de sessão.
 */
export async function signOutSession(): Promise<AuthActionResult> {
  try {
    const result = await authClient.signOut();

    if (result.error) {
      return {
        ok: false,
        error: mapAuthErrorToPtBr(result.error, 'session'),
        status: result.error.status,
        code: result.error.code,
      };
    }

    return { ok: true };
  } catch (err) {
    const errorInfo = toAuthErrorLike(err);
    return {
      ok: false,
      error: mapAuthErrorToPtBr(errorInfo, 'session'),
      status: errorInfo.status,
      code: errorInfo.code,
    };
  }
}

/**
 * Consulta a sessão ativa no servidor distinguindo explicitamente:
 * - `authenticated`: sessão válida retornada;
 * - `unauthenticated`: resposta explícita 401/403 ou sessão nula;
 * - `offline`: falha de rede ou indisponibilidade transitória (preserva cache offline).
 */
export async function fetchCurrentSession(): Promise<SessionCheckResult> {
  try {
    const result = await authClient.getSession({
      fetchOptions: { cache: 'no-store' },
    });

    if (result.error) {
      const status = result.error.status;
      if (status === 401 || status === 403) {
        return { status: 'unauthenticated' };
      }
      return { status: 'offline' };
    }

    const user = result.data?.user;
    if (!result.data || !user?.id || !user.email) {
      return { status: 'unauthenticated' };
    }

    return {
      status: 'authenticated',
      user: {
        id: user.id,
        email: user.email,
        name: user.name ?? '',
      },
    };
  } catch {
    return { status: 'offline' };
  }
}

/**
 * Altera a senha do usuário autenticado e opcionalmente encerra outras sessões.
 */
export async function changeUserPassword(
  currentPassword: string,
  newPassword: string,
  revokeOtherSessions: boolean
): Promise<AuthActionResult> {
  try {
    const result = await authClient.changePassword({
      currentPassword,
      newPassword,
      revokeOtherSessions,
    });

    if (result.error) {
      return {
        ok: false,
        error: mapAuthErrorToPtBr(result.error, 'password'),
        status: result.error.status,
        code: result.error.code,
      };
    }

    return { ok: true };
  } catch (err) {
    const errorInfo = toAuthErrorLike(err);
    return {
      ok: false,
      error: mapAuthErrorToPtBr(errorInfo, 'password'),
      status: errorInfo.status,
      code: errorInfo.code,
    };
  }
}

/**
 * Encerra todas as outras sessões ativas do usuário preservando a sessão atual.
 */
export async function revokeOtherUserSessions(): Promise<AuthActionResult> {
  try {
    const result = await authClient.revokeOtherSessions();

    if (result.error) {
      return {
        ok: false,
        error: mapAuthErrorToPtBr(result.error, 'session'),
        status: result.error.status,
        code: result.error.code,
      };
    }

    return { ok: true };
  } catch (err) {
    const errorInfo = toAuthErrorLike(err);
    return {
      ok: false,
      error: mapAuthErrorToPtBr(errorInfo, 'session'),
      status: errorInfo.status,
      code: errorInfo.code,
    };
  }
}
