'use client';

import * as React from 'react';
import {
  AlertCircle,
  CloudUpload,
  Download,
  HardDrive,
  Info,
  Loader2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from '@/components/ui/responsive-dialog';
import { cn } from '@/lib/utils';
import type {
  CloudSummaryCounts,
  CloudSummaryResponse,
  LocalMigrationSummary,
} from '@/types/sync';

export interface LocalMigrationModalProps {
  open: boolean;
  localSummary: LocalMigrationSummary;
  cloudSummary: CloudSummaryResponse | null;
  isSubmitting: boolean;
  errorMessage?: string | null;
  onDownloadSafetyBackup: () => void;
  onChooseMerge: () => void;
  onChooseReplaceCloud: () => void;
  onChooseDiscardLocal: () => void;
}

const SUMMARY_FIELDS: ReadonlyArray<{
  key: keyof CloudSummaryCounts;
  label: string;
}> = [
  { key: 'workoutHistory', label: 'Treinos' },
  { key: 'routines', label: 'Rotinas' },
  { key: 'folders', label: 'Pastas' },
  { key: 'customExercises', label: 'Exercícios customizados' },
  { key: 'measurements', label: 'Medidas' },
  { key: 'progressPhotos', label: 'Fotos' },
  { key: 'customFoods', label: 'Alimentos customizados' },
  { key: 'foodLogs', label: 'Registros de refeições' },
  { key: 'savedMeals', label: 'Refeições salvas' },
  { key: 'waterDays', label: 'Dias de hidratação' },
];

function getTotalCount(counts: CloudSummaryCounts): number {
  return SUMMARY_FIELDS.reduce((total, field) => total + counts[field.key], 0);
}

/**
 * Assistente obrigatório para decidir o destino dos dados locais pré-existentes
 * após login/cadastro (FR-008). Impede fechamento acidental até escolha explícita.
 */
export function LocalMigrationModal({
  open,
  localSummary,
  cloudSummary,
  isSubmitting,
  errorMessage,
  onDownloadSafetyBackup,
  onChooseMerge,
  onChooseReplaceCloud,
  onChooseDiscardLocal,
}: LocalMigrationModalProps) {
  const hasCloudData = Boolean(cloudSummary?.hasCloudData);
  const totalLocalItems = getTotalCount(localSummary);
  const totalCloudItems = cloudSummary ? getTotalCount(cloudSummary.counts) : 0;
  const normalizedError = errorMessage?.trim() || null;

  return (
    <ResponsiveDialog open={open} onOpenChange={() => {}}>
      <ResponsiveDialogContent
        showCloseButton={false}
        className="max-w-xl"
      >
        <ResponsiveDialogHeader className="pr-5">
          <div className="flex items-center gap-2.5">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
              <CloudUpload className="size-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <ResponsiveDialogTitle>
                Dados locais encontrados neste dispositivo
              </ResponsiveDialogTitle>
              <ResponsiveDialogDescription className="mt-0.5">
                Escolha como deseja tratar seus {totalLocalItems}{' '}
                {totalLocalItems === 1 ? 'registro local' : 'registros locais'}{' '}
                antes de continuar.
              </ResponsiveDialogDescription>
            </div>
          </div>
        </ResponsiveDialogHeader>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {normalizedError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-2xl border border-destructive/40 bg-destructive/10 p-3.5 text-xs text-destructive"
            >
              <AlertCircle
                className="mt-0.5 size-4 shrink-0"
                aria-hidden="true"
              />
              <div className="space-y-1">
                <p className="font-bold">Não foi possível concluir a operação</p>
                <p className="text-foreground/90">{normalizedError}</p>
                <p className="text-muted-foreground">
                  Seus dados locais permanecem intactos neste dispositivo para
                  que você possa tentar novamente.
                </p>
              </div>
            </div>
          )}

          {hasCloudData && (
            <div className="flex items-start gap-2.5 rounded-2xl border border-primary/30 bg-accent/60 p-3.5 text-xs text-foreground">
              <Info
                className="mt-0.5 size-4 shrink-0 text-primary"
                aria-hidden="true"
              />
              <div className="space-y-1.5 leading-relaxed">
                <p className="font-bold">
                  Sua conta na nuvem já possui dados salvos
                  {totalCloudItems > 0
                    ? ` (${totalCloudItems} ${
                        totalCloudItems === 1 ? 'registro' : 'registros'
                      })`
                    : ''}
                  .
                </p>
                <p className="text-muted-foreground">
                  <strong className="text-foreground">Mesclar</strong> combina
                  todas as listas sem duplicar registros, preserva suas
                  preferências e metas já salvas na nuvem e mantém o maior
                  consumo de água do dia.
                </p>
              </div>
            </div>
          )}

          <section aria-labelledby="local-migration-summary-heading">
            <div className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-muted-foreground">
              <HardDrive className="size-3.5" aria-hidden="true" />
              <h3 id="local-migration-summary-heading">
                Resumo encontrado no dispositivo
              </h3>
            </div>

            <dl className="grid grid-cols-2 gap-2">
              {SUMMARY_FIELDS.map(({ key, label }) => {
                const count = localSummary[key];
                const hasItems = count > 0;
                return (
                  <div
                    key={key}
                    className={cn(
                      'flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs',
                      hasItems
                        ? 'border-border bg-secondary/70 text-foreground'
                        : 'border-border/60 bg-secondary/25 text-muted-foreground'
                    )}
                  >
                    <dt className="truncate">{label}</dt>
                    <dd
                      className={cn(
                        'shrink-0 font-extrabold tabular-nums',
                        hasItems ? 'text-primary' : 'text-muted-foreground'
                      )}
                    >
                      {count}
                    </dd>
                  </div>
                );
              })}
            </dl>
          </section>

          <div className="rounded-2xl border border-border bg-secondary/40 p-3.5">
            <p className="mb-2.5 text-xs text-muted-foreground">
              Antes de decidir, você pode salvar uma cópia de segurança em JSON
              no seu aparelho.
            </p>
            <Button
              type="button"
              variant="outline"
              onClick={onDownloadSafetyBackup}
              disabled={isSubmitting}
              className="w-full border-primary/35 bg-card hover:bg-secondary"
            >
              <Download
                className="size-4 text-primary"
                aria-hidden="true"
              />
              <span>Baixar backup JSON de segurança</span>
            </Button>
          </div>
        </div>

        <ResponsiveDialogFooter className="flex-col gap-2.5 sm:flex-col sm:justify-stretch">
          {isSubmitting && (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center justify-center gap-2 text-xs font-semibold text-muted-foreground"
            >
              <Loader2
                className="size-4 animate-spin text-primary"
                aria-hidden="true"
              />
              <span>Processando dados...</span>
            </div>
          )}

          {hasCloudData ? (
            <>
              <Button
                type="button"
                variant="default"
                onClick={onChooseMerge}
                disabled={isSubmitting}
                className="w-full"
              >
                Mesclar locais com a nuvem (Recomendado)
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={onChooseReplaceCloud}
                disabled={isSubmitting}
                className="w-full"
              >
                Substituir nuvem pelos locais
              </Button>
              <Button
                type="button"
                variant="destructive-outline"
                onClick={onChooseDiscardLocal}
                disabled={isSubmitting}
                className="w-full"
              >
                Descartar locais e usar a nuvem
              </Button>
            </>
          ) : (
            <>
              <Button
                type="button"
                variant="default"
                onClick={onChooseMerge}
                disabled={isSubmitting}
                className="w-full"
              >
                Enviar meus dados para a nuvem
              </Button>
              <Button
                type="button"
                variant="destructive-outline"
                onClick={onChooseDiscardLocal}
                disabled={isSubmitting}
                className="w-full"
              >
                Descartar dados locais
              </Button>
            </>
          )}
        </ResponsiveDialogFooter>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
