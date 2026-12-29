'use client';

import * as React from 'react';
import {
  AlertTriangle,
  Cloud,
  CloudOff,
  HardDrive,
  RefreshCw,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { AppAccessMode, SyncStatus } from '@/types/sync';

export interface SyncStatusIndicatorProps {
  mode: AppAccessMode;
  status: SyncStatus;
  pendingCount: number;
  lastSyncedAt?: string | null;
  lastError?: string | null;
  compact?: boolean;
  onSyncNow?: () => void;
  onOpenAuth?: () => void;
  className?: string;
}

type ResolvedSyncState =
  | 'local'
  | 'syncing'
  | 'synced'
  | 'offline_pending'
  | 'error';

function resolveSyncState(
  mode: AppAccessMode,
  status: SyncStatus
): ResolvedSyncState {
  if (mode === 'guest' || mode === 'uninitialized' || status === 'local') {
    return 'local';
  }
  return status;
}

function isSessionExpiredError(lastError?: string | null): boolean {
  if (!lastError) return false;
  const normalized = lastError.toLowerCase();
  return (
    normalized.includes('sessão') ||
    normalized.includes('sessao') ||
    normalized.includes('expir') ||
    normalized.includes('401') ||
    normalized.includes('unauth') ||
    normalized.includes('autentic')
  );
}

function formatLastSyncedAt(isoDate?: string | null): string | null {
  if (!isoDate) return null;
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return null;

  try {
    return new Intl.DateTimeFormat('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
    }).format(parsed);
  } catch {
    return null;
  }
}

export function SyncStatusIndicator({
  mode,
  status,
  pendingCount,
  lastSyncedAt,
  lastError,
  compact = false,
  onSyncNow,
  onOpenAuth,
  className,
}: SyncStatusIndicatorProps) {
  const resolvedState = resolveSyncState(mode, status);
  const safePendingCount = Math.max(0, pendingCount);
  const formattedTime = formatLastSyncedAt(lastSyncedAt);
  const errorTooltip =
    lastError?.trim() || 'Não foi possível sincronizar os dados.';
  const sessionExpired = isSessionExpiredError(lastError);
  const useAuthOnError = sessionExpired && (Boolean(onOpenAuth) || !onSyncNow);
  const errorActionLabel = useAuthOnError
    ? 'Entrar novamente'
    : 'Tentar novamente';
  const handleErrorAction = useAuthOnError ? onOpenAuth : onSyncNow;

  if (compact) {
    return (
      <div
        role="status"
        aria-live="polite"
        title={resolvedState === 'error' ? errorTooltip : undefined}
        className={cn(
          'inline-flex max-w-full items-center gap-1 sm:gap-1.5 rounded-full border border-border bg-card px-2 sm:px-2.5 py-1 text-xs font-semibold text-foreground shadow-xs',
          className
        )}
      >
        {resolvedState === 'local' && (
          <>
            <HardDrive
              className="size-3.5 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
            <span className="hidden sm:inline truncate text-muted-foreground">
              Modo local
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onOpenAuth}
              aria-label="Modo local — Salvar na nuvem"
              title="Modo local — Salvar na nuvem"
              className="h-7 min-h-7 rounded-full px-1.5 sm:px-2 text-[11px] font-bold text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300"
            >
              <span className="sm:hidden">Nuvem</span>
              <span className="hidden sm:inline">Salvar na nuvem</span>
            </Button>
          </>
        )}

        {resolvedState === 'syncing' && (
          <>
            <RefreshCw
              className="size-3.5 shrink-0 animate-spin text-blue-600 dark:text-blue-400"
              aria-hidden="true"
            />
            <span className="truncate text-foreground">Sincronizando...</span>
          </>
        )}

        {resolvedState === 'synced' && (
          <>
            <Cloud
              className="size-3.5 shrink-0 text-success"
              aria-hidden="true"
            />
            <span className="truncate text-foreground">Sincronizado</span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onSyncNow}
              aria-label="Sincronizar agora"
              title="Sincronizar agora"
              className="h-7 min-h-7 min-w-7 rounded-full px-1.5 text-muted-foreground hover:text-foreground"
            >
              <RefreshCw className="size-3.5" aria-hidden="true" />
              <span className="sr-only">Sincronizar agora</span>
            </Button>
          </>
        )}

        {resolvedState === 'offline_pending' && (
          <>
            <CloudOff
              className="size-3.5 shrink-0 text-warning"
              aria-hidden="true"
            />
            <span
              className="truncate text-warning"
              title={
                safePendingCount > 0
                  ? `Offline · ${safePendingCount} pendente(s)`
                  : 'Offline'
              }
            >
              {safePendingCount > 0
                ? `${safePendingCount} pendente(s)`
                : 'Offline'}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onSyncNow}
              aria-label="Sincronizar pendentes"
              title="Tentar sincronizar novamente"
              className="h-7 min-h-7 min-w-7 rounded-full px-1.5 text-warning hover:text-foreground"
            >
              <RefreshCw className="size-3.5" aria-hidden="true" />
              <span className="sr-only">Tentar novamente</span>
            </Button>
          </>
        )}

        {resolvedState === 'error' && (
          <>
            <AlertTriangle
              className="size-3.5 shrink-0 text-destructive"
              aria-hidden="true"
            />
            <span className="truncate text-destructive" title={errorTooltip}>
              Erro na sync
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleErrorAction}
              aria-label={errorActionLabel}
              title={errorTooltip}
              className="h-7 min-h-7 min-w-7 rounded-full px-1.5 text-destructive hover:text-destructive"
            >
              <RefreshCw className="size-3.5" aria-hidden="true" />
              <span className="sr-only">{errorActionLabel}</span>
            </Button>
          </>
        )}
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      title={resolvedState === 'error' ? errorTooltip : undefined}
      className={cn(
        'flex flex-col gap-2.5 rounded-2xl border border-border bg-card p-3.5 text-foreground shadow-xs',
        className
      )}
    >
      {resolvedState === 'local' && (
        <>
          <div className="flex items-start gap-2.5">
            <HardDrive
              className="mt-0.5 size-4 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-foreground">Modo local</p>
              <p className="text-xs text-muted-foreground">
                Dados salvos apenas neste dispositivo
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onOpenAuth}
            className="w-full justify-center text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300"
          >
            Salvar na nuvem
          </Button>
        </>
      )}

      {resolvedState === 'syncing' && (
        <div className="flex items-start gap-2.5">
          <RefreshCw
            className="mt-0.5 size-4 shrink-0 animate-spin text-blue-600 dark:text-blue-400"
            aria-hidden="true"
          />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold text-foreground">Sincronizando...</p>
            <p className="text-xs text-muted-foreground">
              {safePendingCount > 0
                ? `${safePendingCount} pendente(s) em envio`
                : 'Atualizando dados na nuvem'}
            </p>
          </div>
        </div>
      )}

      {resolvedState === 'synced' && (
        <>
          <div className="flex items-start gap-2.5">
            <Cloud
              className="mt-0.5 size-4 shrink-0 text-success"
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-foreground">Sincronizado</p>
              <p
                className="text-xs text-muted-foreground"
                suppressHydrationWarning
              >
                {formattedTime
                  ? `Última sync às ${formattedTime}`
                  : 'Backup em dia na nuvem'}
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onSyncNow}
            className="w-full justify-center text-muted-foreground hover:text-foreground"
          >
            <RefreshCw className="size-3.5" aria-hidden="true" />
            Sincronizar agora
          </Button>
        </>
      )}

      {resolvedState === 'offline_pending' && (
        <>
          <div className="flex items-start gap-2.5">
            <CloudOff
              className="mt-0.5 size-4 shrink-0 text-warning"
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <p className="text-xs font-bold text-foreground">Offline</p>
                {safePendingCount > 0 && (
                  <Badge variant="warning">
                    {safePendingCount} pendente(s)
                  </Badge>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                {safePendingCount > 0
                  ? 'Alterações aguardando conexão para sincronizar'
                  : 'Sem conexão com a internet no momento'}
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onSyncNow}
            className="w-full justify-center"
          >
            <RefreshCw className="size-3.5" aria-hidden="true" />
            Tentar novamente
          </Button>
        </>
      )}

      {resolvedState === 'error' && (
        <>
          <div className="flex items-start gap-2.5">
            <AlertTriangle
              className="mt-0.5 size-4 shrink-0 text-destructive"
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-destructive">Erro na sync</p>
              <p
                className="line-clamp-2 text-xs text-muted-foreground"
                title={errorTooltip}
              >
                {errorTooltip}
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="destructive-outline"
            size="sm"
            onClick={handleErrorAction}
            className="w-full justify-center"
          >
            {errorActionLabel}
          </Button>
        </>
      )}
    </div>
  );
}
