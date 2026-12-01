'use client';

import * as React from 'react';
import {
  AlertCircle,
  CloudUpload,
  Eye,
  EyeOff,
  Loader2,
  ShieldAlert,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from '@/components/ui/responsive-dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { signInWithEmail, signUpWithEmail } from '@/lib/auth-client';
import { cn } from '@/lib/utils';
import type { AuthUserSummary } from '@/types/sync';

export type AuthDialogReason = 'upgrade_local' | 'reauthenticate';

type AuthTab = 'signup' | 'login';

export interface AuthDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  reason?: AuthDialogReason;
  defaultEmail?: string;
  onAuthenticated: (user: AuthUserSummary) => void | Promise<void>;
}

const MIN_PASSWORD_LENGTH = 8;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function getDefaultTab(reason: AuthDialogReason): AuthTab {
  return reason === 'reauthenticate' ? 'login' : 'signup';
}

function isValidEmail(email: string): boolean {
  return EMAIL_PATTERN.test(email.trim());
}

/**
 * Modal/Drawer responsivo de autenticação (criar conta e entrar) para o IronPulse.
 * Suporta migração de conta local (`upgrade_local`) e reautenticação de sessão expirada (`reauthenticate`).
 */
export function AuthDialog({
  open,
  onOpenChange,
  reason = 'upgrade_local',
  defaultEmail = '',
  onAuthenticated,
}: AuthDialogProps) {
  const [activeTab, setActiveTab] = React.useState<AuthTab>(() =>
    getDefaultTab(reason)
  );
  const [name, setName] = React.useState('');
  const [email, setEmail] = React.useState(() => defaultEmail.trim());
  const [password, setPassword] = React.useState('');
  const [showPassword, setShowPassword] = React.useState(false);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  const nameInputId = React.useId();
  const signupEmailInputId = React.useId();
  const signupPasswordInputId = React.useId();
  const signupPasswordHintId = React.useId();
  const loginEmailInputId = React.useId();
  const loginPasswordInputId = React.useId();
  const errorAlertId = React.useId();

  const prevOpenRef = React.useRef(open);
  const prevReasonRef = React.useRef(reason);
  const prevDefaultEmailRef = React.useRef(defaultEmail);

  React.useEffect(() => {
    const wasOpen = prevOpenRef.current;
    const reasonChanged = prevReasonRef.current !== reason;
    const defaultEmailChanged = prevDefaultEmailRef.current !== defaultEmail;

    prevOpenRef.current = open;
    prevReasonRef.current = reason;
    prevDefaultEmailRef.current = defaultEmail;

    if (open && !wasOpen) {
      setActiveTab(getDefaultTab(reason));
      setEmail(defaultEmail.trim());
      setName('');
      setPassword('');
      setShowPassword(false);
      setErrorMessage(null);
      return;
    }

    if (reasonChanged) {
      setActiveTab(getDefaultTab(reason));
      setErrorMessage(null);
    }

    if (defaultEmailChanged && defaultEmail.trim()) {
      setEmail(defaultEmail.trim());
    }
  }, [open, reason, defaultEmail]);

  const handleOpenChange = React.useCallback(
    (nextOpen: boolean) => {
      if (isSubmitting) return;
      onOpenChange(nextOpen);
    },
    [isSubmitting, onOpenChange]
  );

  const handleTabChange = React.useCallback(
    (value: string) => {
      if (isSubmitting) return;
      if (value === 'signup' || value === 'login') {
        setActiveTab(value);
        setErrorMessage(null);
        setPassword('');
      }
    },
    [isSubmitting]
  );

  const handleLoginSubmit = async (
    event: React.FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();
    if (isSubmitting) return;

    const trimmedEmail = email.trim();
    if (!isValidEmail(trimmedEmail)) {
      setErrorMessage('Informe um endereço de e-mail válido.');
      return;
    }

    if (password.length < MIN_PASSWORD_LENGTH) {
      setErrorMessage('A senha deve ter no mínimo 8 caracteres.');
      return;
    }

    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      const result = await signInWithEmail(trimmedEmail, password);
      if (!result.ok) {
        setErrorMessage(result.error);
        return;
      }

      await onAuthenticated(result.user);
      onOpenChange(false);
    } catch {
      setErrorMessage(
        'Não foi possível concluir a autenticação. Tente novamente.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSignupSubmit = async (
    event: React.FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();
    if (isSubmitting) return;

    const trimmedName = name.trim();
    const trimmedEmail = email.trim();

    if (!trimmedName) {
      setErrorMessage('Informe seu nome para criar a conta.');
      return;
    }

    if (!isValidEmail(trimmedEmail)) {
      setErrorMessage('Informe um endereço de e-mail válido.');
      return;
    }

    if (password.length < MIN_PASSWORD_LENGTH) {
      setErrorMessage('A senha deve ter no mínimo 8 caracteres.');
      return;
    }

    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      const result = await signUpWithEmail(trimmedName, trimmedEmail, password);
      if (!result.ok) {
        setErrorMessage(result.error);
        return;
      }

      await onAuthenticated(result.user);
      onOpenChange(false);
    } catch {
      setErrorMessage(
        'Não foi possível concluir o cadastro. Tente novamente.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const isReauthenticate = reason === 'reauthenticate';

  return (
    <ResponsiveDialog open={open} onOpenChange={handleOpenChange}>
      <ResponsiveDialogContent
        showCloseButton={!isSubmitting}
        className="max-w-md"
      >
        <ResponsiveDialogHeader>
          <div className="flex items-center gap-2.5">
            <span
              className={cn(
                'flex size-9 shrink-0 items-center justify-center rounded-xl',
                isReauthenticate
                  ? 'bg-warning/15 text-warning'
                  : 'bg-primary/15 text-primary'
              )}
            >
              {isReauthenticate ? (
                <ShieldAlert className="size-5" aria-hidden="true" />
              ) : (
                <CloudUpload className="size-5" aria-hidden="true" />
              )}
            </span>
            <div className="min-w-0">
              <ResponsiveDialogTitle>
                {isReauthenticate
                  ? 'Sua sessão expirou'
                  : 'Salvar e sincronizar na nuvem'}
              </ResponsiveDialogTitle>
              <ResponsiveDialogDescription className="mt-0.5">
                {isReauthenticate
                  ? 'Entre novamente para continuar sincronizando seus dados.'
                  : 'Crie uma conta ou entre para sincronizar seus dados com segurança.'}
              </ResponsiveDialogDescription>
            </div>
          </div>
        </ResponsiveDialogHeader>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {isReauthenticate ? (
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-2xl border border-warning/40 bg-warning/10 p-3.5 text-xs text-foreground"
            >
              <ShieldAlert
                className="mt-0.5 size-4 shrink-0 text-warning"
                aria-hidden="true"
              />
              <div className="space-y-1 leading-relaxed">
                <p className="font-bold">
                  Alterações offline preservadas localmente
                </p>
                <p className="text-muted-foreground">
                  Sua sessão expirou, mas todas as edições pendentes feitas
                  offline estão salvas com segurança neste dispositivo e serão
                  enviadas para a nuvem assim que você entrar.
                </p>
              </div>
            </div>
          ) : (
            <div className="flex items-start gap-2.5 rounded-2xl border border-primary/30 bg-accent/60 p-3.5 text-xs text-foreground">
              <CloudUpload
                className="mt-0.5 size-4 shrink-0 text-primary"
                aria-hidden="true"
              />
              <p className="leading-relaxed text-muted-foreground">
                Seus treinos, rotinas, medidas e registros de nutrição salvos
                neste dispositivo poderão ser migrados para a sua conta na nuvem
                logo após entrar ou criar sua conta.
              </p>
            </div>
          )}

          {errorMessage && (
            <div
              id={errorAlertId}
              role="alert"
              aria-live="assertive"
              className="flex items-start gap-2.5 rounded-2xl border border-destructive/40 bg-destructive/10 p-3.5 text-xs text-destructive"
            >
              <AlertCircle
                className="mt-0.5 size-4 shrink-0"
                aria-hidden="true"
              />
              <p className="font-semibold leading-relaxed">{errorMessage}</p>
            </div>
          )}

          <Tabs value={activeTab} onValueChange={handleTabChange}>
            <TabsList aria-label="Opções de autenticação">
              <TabsTrigger
                value="signup"
                disabled={isSubmitting}
                className="min-h-11"
              >
                Criar conta
              </TabsTrigger>
              <TabsTrigger
                value="login"
                disabled={isSubmitting}
                className="min-h-11"
              >
                Entrar
              </TabsTrigger>
            </TabsList>

            <TabsContent value="signup">
              <form
                onSubmit={handleSignupSubmit}
                noValidate
                className="space-y-4"
              >
                <div className="space-y-1.5">
                  <Label htmlFor={nameInputId}>Nome</Label>
                  <Input
                    id={nameInputId}
                    type="text"
                    autoComplete="name"
                    placeholder="Seu nome"
                    value={name}
                    onChange={(event) => {
                      setName(event.target.value);
                      if (errorMessage) setErrorMessage(null);
                    }}
                    disabled={isSubmitting}
                    aria-invalid={Boolean(errorMessage && !name.trim())}
                    aria-describedby={errorMessage ? errorAlertId : undefined}
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor={signupEmailInputId}>E-mail</Label>
                  <Input
                    id={signupEmailInputId}
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    placeholder="voce@exemplo.com"
                    value={email}
                    onChange={(event) => {
                      setEmail(event.target.value);
                      if (errorMessage) setErrorMessage(null);
                    }}
                    disabled={isSubmitting}
                    aria-invalid={Boolean(errorMessage)}
                    aria-describedby={errorMessage ? errorAlertId : undefined}
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor={signupPasswordInputId}>Senha</Label>
                  <div className="relative">
                    <Input
                      id={signupPasswordInputId}
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      minLength={MIN_PASSWORD_LENGTH}
                      placeholder="Mínimo de 8 caracteres"
                      value={password}
                      onChange={(event) => {
                        setPassword(event.target.value);
                        if (errorMessage) setErrorMessage(null);
                      }}
                      disabled={isSubmitting}
                      aria-invalid={Boolean(errorMessage)}
                      aria-describedby={
                        errorMessage
                          ? `${signupPasswordHintId} ${errorAlertId}`
                          : signupPasswordHintId
                      }
                      className="pr-12"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      disabled={isSubmitting}
                      aria-label={
                        showPassword ? 'Ocultar senha' : 'Mostrar senha'
                      }
                      className="absolute right-0 top-0 flex size-11 items-center justify-center rounded-r-xl text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 cursor-pointer"
                    >
                      {showPassword ? (
                        <EyeOff className="size-4" aria-hidden="true" />
                      ) : (
                        <Eye className="size-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                  <p
                    id={signupPasswordHintId}
                    className="text-xs text-muted-foreground"
                  >
                    A senha deve conter pelo menos {MIN_PASSWORD_LENGTH}{' '}
                    caracteres.
                  </p>
                </div>

                <div className="flex flex-col gap-2 pt-1">
                  <Button
                    type="submit"
                    disabled={isSubmitting}
                    className="w-full"
                  >
                    {isSubmitting ? (
                      <>
                        <Loader2
                          className="size-4 animate-spin"
                          aria-hidden="true"
                        />
                        Criando conta...
                      </>
                    ) : (
                      'Criar conta'
                    )}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={isSubmitting}
                    onClick={() => handleOpenChange(false)}
                    className="w-full"
                  >
                    Agora não
                  </Button>
                </div>
              </form>
            </TabsContent>

            <TabsContent value="login">
              <form
                onSubmit={handleLoginSubmit}
                noValidate
                className="space-y-4"
              >
                <div className="space-y-1.5">
                  <Label htmlFor={loginEmailInputId}>E-mail</Label>
                  <Input
                    id={loginEmailInputId}
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    placeholder="voce@exemplo.com"
                    value={email}
                    onChange={(event) => {
                      setEmail(event.target.value);
                      if (errorMessage) setErrorMessage(null);
                    }}
                    disabled={isSubmitting}
                    aria-invalid={Boolean(errorMessage)}
                    aria-describedby={errorMessage ? errorAlertId : undefined}
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor={loginPasswordInputId}>Senha</Label>
                  <div className="relative">
                    <Input
                      id={loginPasswordInputId}
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      minLength={MIN_PASSWORD_LENGTH}
                      placeholder="Digite sua senha"
                      value={password}
                      onChange={(event) => {
                        setPassword(event.target.value);
                        if (errorMessage) setErrorMessage(null);
                      }}
                      disabled={isSubmitting}
                      aria-invalid={Boolean(errorMessage)}
                      aria-describedby={errorMessage ? errorAlertId : undefined}
                      className="pr-12"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      disabled={isSubmitting}
                      aria-label={
                        showPassword ? 'Ocultar senha' : 'Mostrar senha'
                      }
                      className="absolute right-0 top-0 flex size-11 items-center justify-center rounded-r-xl text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 cursor-pointer"
                    >
                      {showPassword ? (
                        <EyeOff className="size-4" aria-hidden="true" />
                      ) : (
                        <Eye className="size-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                <div className="flex flex-col gap-2 pt-1">
                  <Button
                    type="submit"
                    disabled={isSubmitting}
                    className="w-full"
                  >
                    {isSubmitting ? (
                      <>
                        <Loader2
                          className="size-4 animate-spin"
                          aria-hidden="true"
                        />
                        Entrando...
                      </>
                    ) : (
                      'Entrar'
                    )}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={isSubmitting}
                    onClick={() => handleOpenChange(false)}
                    className="w-full"
                  >
                    {isReauthenticate ? 'Continuar offline' : 'Agora não'}
                  </Button>
                </div>
              </form>
            </TabsContent>
          </Tabs>
        </div>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
