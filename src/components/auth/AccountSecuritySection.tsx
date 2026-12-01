'use client';

import * as React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  KeyRound,
  Loader2,
  LogOut,
  ShieldCheck,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
  changeUserPassword,
  revokeOtherUserSessions,
} from '@/lib/auth-client';
import { cn } from '@/lib/utils';

export interface AccountSecuritySectionProps {
  /** Classes adicionais para o contêiner da seção. */
  className?: string;
  /** Permite iniciar o formulário de alteração de senha expandido. */
  defaultExpanded?: boolean;
}

interface InlineFeedback {
  type: 'success' | 'error';
  message: string;
}

const MIN_PASSWORD_LENGTH = 8;

function validatePasswordFields(
  currentPassword: string,
  newPassword: string,
  confirmPassword: string
): string | null {
  if (currentPassword.length === 0) {
    return 'Informe sua senha atual.';
  }
  if (newPassword.length < MIN_PASSWORD_LENGTH) {
    return 'A nova senha deve ter no mínimo 8 caracteres.';
  }
  if (newPassword !== confirmPassword) {
    return 'A confirmação da nova senha não confere.';
  }
  return null;
}

function FeedbackBanner({ feedback }: { feedback: InlineFeedback }) {
  const isError = feedback.type === 'error';
  return (
    <div
      role={isError ? 'alert' : 'status'}
      aria-live="polite"
      className={cn(
        'flex items-start gap-2 rounded-xl border p-3 text-xs leading-relaxed',
        isError
          ? 'border-destructive/40 bg-destructive/10 text-red-700 dark:text-red-300'
          : 'border-success/40 bg-success/10 text-emerald-800 dark:text-emerald-300'
      )}
    >
      {isError ? (
        <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      ) : (
        <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      )}
      <span>{feedback.message}</span>
    </div>
  );
}

/**
 * Seção de segurança da conta autenticada (FR-014):
 * permite alterar a senha exigindo a senha atual e encerrar sessões em outros dispositivos.
 */
export function AccountSecuritySection({
  className,
  defaultExpanded = false,
}: AccountSecuritySectionProps) {
  const baseId = React.useId();
  const headingId = `${baseId}-heading`;
  const passwordFormId = `${baseId}-password-form`;
  const currentPasswordId = `${baseId}-current-password`;
  const newPasswordId = `${baseId}-new-password`;
  const confirmPasswordId = `${baseId}-confirm-password`;
  const revokeSwitchId = `${baseId}-revoke-other-sessions`;

  const [isPasswordFormOpen, setIsPasswordFormOpen] =
    React.useState(defaultExpanded);
  const [currentPassword, setCurrentPassword] = React.useState('');
  const [newPassword, setNewPassword] = React.useState('');
  const [confirmPassword, setConfirmPassword] = React.useState('');
  const [revokeOtherSessions, setRevokeOtherSessions] = React.useState(true);
  const [isChangingPassword, setIsChangingPassword] = React.useState(false);
  const [passwordFeedback, setPasswordFeedback] =
    React.useState<InlineFeedback | null>(null);

  const [isRevokeConfirmOpen, setIsRevokeConfirmOpen] = React.useState(false);
  const [isRevokingSessions, setIsRevokingSessions] = React.useState(false);
  const [sessionFeedback, setSessionFeedback] =
    React.useState<InlineFeedback | null>(null);

  const handleTogglePasswordForm = () => {
    setIsPasswordFormOpen((prev) => !prev);
    setPasswordFeedback(null);
  };

  const handleChangePassword = async (
    event: React.FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();
    if (isChangingPassword) return;

    const validationError = validatePasswordFields(
      currentPassword,
      newPassword,
      confirmPassword
    );
    if (validationError) {
      setPasswordFeedback({ type: 'error', message: validationError });
      toast.error(validationError);
      return;
    }

    setIsChangingPassword(true);
    setPasswordFeedback(null);

    try {
      const result = await changeUserPassword(
        currentPassword,
        newPassword,
        revokeOtherSessions
      );

      if (result.ok) {
        const successMessage = revokeOtherSessions
          ? 'Senha alterada com sucesso. Outros aparelhos foram desconectados.'
          : 'Senha alterada com sucesso.';
        setCurrentPassword('');
        setNewPassword('');
        setConfirmPassword('');
        setPasswordFeedback({ type: 'success', message: successMessage });
        toast.success(successMessage);
      } else {
        setPasswordFeedback({ type: 'error', message: result.error });
        toast.error(result.error);
      }
    } finally {
      setIsChangingPassword(false);
    }
  };

  const handleRevokeOtherSessions = async () => {
    if (isRevokingSessions) return;

    setIsRevokeConfirmOpen(false);
    setIsRevokingSessions(true);
    setSessionFeedback(null);

    try {
      const result = await revokeOtherUserSessions();
      if (result.ok) {
        const successMessage =
          'Todos os outros dispositivos foram desconectados.';
        setSessionFeedback({ type: 'success', message: successMessage });
        toast.success(successMessage);
      } else {
        setSessionFeedback({ type: 'error', message: result.error });
        toast.error(result.error);
      }
    } finally {
      setIsRevokingSessions(false);
    }
  };

  return (
    <section
      aria-labelledby={headingId}
      className={cn(
        'space-y-3 rounded-2xl border border-border bg-secondary/35 p-4',
        className
      )}
    >
      <div className="space-y-1">
        <div className="flex items-center gap-2">
          <ShieldCheck
            className="size-4 shrink-0 text-primary"
            aria-hidden="true"
          />
          <h4
            id={headingId}
            className="text-sm font-extrabold tracking-tight text-foreground"
          >
            Segurança da conta
          </h4>
        </div>
        <p className="text-xs leading-relaxed text-muted-foreground">
          Atualize sua senha ou encerre sessões abertas em outros aparelhos.
        </p>
      </div>

      <div className="space-y-3">
        <Button
          type="button"
          variant="outline"
          onClick={handleTogglePasswordForm}
          aria-expanded={isPasswordFormOpen}
          aria-controls={passwordFormId}
          disabled={isChangingPassword}
          className="w-full justify-between"
        >
          <span className="flex items-center gap-2">
            <KeyRound
              className="size-4 shrink-0 text-primary"
              aria-hidden="true"
            />
            <span>Alterar senha</span>
          </span>
          {isPasswordFormOpen ? (
            <ChevronUp className="size-4 shrink-0" aria-hidden="true" />
          ) : (
            <ChevronDown className="size-4 shrink-0" aria-hidden="true" />
          )}
        </Button>

        {isPasswordFormOpen && (
          <form
            id={passwordFormId}
            onSubmit={handleChangePassword}
            noValidate
            className="space-y-3 rounded-xl border border-border bg-card/80 p-3.5"
          >
            <div className="space-y-1.5">
              <Label htmlFor={currentPasswordId}>Senha atual</Label>
              <Input
                id={currentPasswordId}
                name="currentPassword"
                type="password"
                value={currentPassword}
                onChange={(event) => {
                  setCurrentPassword(event.target.value);
                  if (passwordFeedback) setPasswordFeedback(null);
                }}
                autoComplete="current-password"
                placeholder="Digite sua senha atual"
                required
                disabled={isChangingPassword}
                aria-invalid={
                  passwordFeedback?.type === 'error' &&
                  currentPassword.length === 0
                    ? true
                    : undefined
                }
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor={newPasswordId}>Nova senha</Label>
              <Input
                id={newPasswordId}
                name="newPassword"
                type="password"
                value={newPassword}
                onChange={(event) => {
                  setNewPassword(event.target.value);
                  if (passwordFeedback) setPasswordFeedback(null);
                }}
                autoComplete="new-password"
                placeholder="Mínimo de 8 caracteres"
                minLength={MIN_PASSWORD_LENGTH}
                required
                disabled={isChangingPassword}
                aria-invalid={
                  passwordFeedback?.type === 'error' &&
                  newPassword.length < MIN_PASSWORD_LENGTH
                    ? true
                    : undefined
                }
              />
              <p className="text-xs text-muted-foreground">
                Use pelo menos 8 caracteres para proteger sua conta.
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor={confirmPasswordId}>Confirmar nova senha</Label>
              <Input
                id={confirmPasswordId}
                name="confirmPassword"
                type="password"
                value={confirmPassword}
                onChange={(event) => {
                  setConfirmPassword(event.target.value);
                  if (passwordFeedback) setPasswordFeedback(null);
                }}
                autoComplete="new-password"
                placeholder="Repita a nova senha"
                minLength={MIN_PASSWORD_LENGTH}
                required
                disabled={isChangingPassword}
                aria-invalid={
                  passwordFeedback?.type === 'error' &&
                  newPassword !== confirmPassword
                    ? true
                    : undefined
                }
              />
            </div>

            <div className="flex min-h-11 items-center justify-between gap-3 rounded-xl border border-border bg-secondary/50 px-3.5 py-2">
              <Label
                htmlFor={revokeSwitchId}
                className="flex-1 cursor-pointer normal-case tracking-normal text-sm font-medium text-foreground"
              >
                Desconectar outros aparelhos ao trocar a senha
              </Label>
              <Switch
                id={revokeSwitchId}
                checked={revokeOtherSessions}
                onCheckedChange={setRevokeOtherSessions}
                disabled={isChangingPassword}
              />
            </div>

            {passwordFeedback && <FeedbackBanner feedback={passwordFeedback} />}

            <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="ghost"
                onClick={handleTogglePasswordForm}
                disabled={isChangingPassword}
                className="sm:order-1"
              >
                Fechar
              </Button>
              <Button
                type="submit"
                disabled={isChangingPassword}
                className="sm:order-2"
              >
                {isChangingPassword ? (
                  <>
                    <Loader2
                      className="size-4 animate-spin"
                      aria-hidden="true"
                    />
                    <span>Salvando nova senha...</span>
                  </>
                ) : (
                  <span>Salvar nova senha</span>
                )}
              </Button>
            </div>
          </form>
        )}

        <div className="space-y-2 border-t border-border/80 pt-3">
          <Button
            type="button"
            variant="destructive-outline"
            onClick={() => setIsRevokeConfirmOpen(true)}
            disabled={isRevokingSessions || isChangingPassword}
            className="w-full"
          >
            {isRevokingSessions ? (
              <>
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                <span>Desconectando outros dispositivos...</span>
              </>
            ) : (
              <>
                <LogOut className="size-4 shrink-0" aria-hidden="true" />
                <span>Sair de todos os outros dispositivos</span>
              </>
            )}
          </Button>

          {sessionFeedback && <FeedbackBanner feedback={sessionFeedback} />}
        </div>
      </div>

      <ConfirmDialog
        open={isRevokeConfirmOpen}
        onOpenChange={setIsRevokeConfirmOpen}
        title="Sair de todos os outros dispositivos?"
        description="Todas as sessões ativas em outros celulares ou navegadores serão encerradas imediatamente. Este aparelho continuará conectado."
        confirmLabel="Sair dos outros dispositivos"
        cancelLabel="Cancelar"
        variant="destructive"
        onConfirm={handleRevokeOtherSessions}
      />
    </section>
  );
}
