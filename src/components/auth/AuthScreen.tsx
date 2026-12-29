'use client';

import * as React from 'react';
import {
  AlertCircle,
  Eye,
  EyeOff,
  HardDrive,
  Loader2,
  Share2,
} from 'lucide-react';
import {
  signInWithEmail,
  signUpWithEmail,
} from '@/lib/auth-client';
import type { AuthUserSummary } from '@/types/sync';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

export interface AuthScreenProps {
  onAuthenticated: (user: AuthUserSummary) => void | Promise<void>;
  onContinueLocal: () => void;
  hasPendingShare?: boolean;
}

type AuthTab = 'login' | 'signup';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface PasswordFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  visible: boolean;
  onToggleVisible: () => void;
  autoComplete: 'current-password' | 'new-password';
  placeholder: string;
  disabled: boolean;
  minLength?: number;
  describedBy?: string;
}

function PasswordField({
  id,
  label,
  value,
  onChange,
  visible,
  onToggleVisible,
  autoComplete,
  placeholder,
  disabled,
  minLength,
  describedBy,
}: PasswordFieldProps) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <div className="relative">
        <Input
          id={id}
          name="password"
          type={visible ? 'text' : 'password'}
          minLength={minLength}
          autoComplete={autoComplete}
          aria-describedby={describedBy}
          placeholder={placeholder}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          required
          className="min-h-11 text-base pr-12"
        />
        <button
          type="button"
          onClick={onToggleVisible}
          disabled={disabled}
          aria-label={visible ? 'Ocultar senha' : 'Mostrar senha'}
          aria-pressed={visible}
          className="absolute right-1 top-1/2 -translate-y-1/2 inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
        >
          {visible ? (
            <EyeOff className="size-4" aria-hidden="true" />
          ) : (
            <Eye className="size-4" aria-hidden="true" />
          )}
        </button>
      </div>
    </div>
  );
}

function FormErrorAlert({ message }: { message: string }) {
  return (
    <div
      role="alert"
      aria-live="assertive"
      className="flex items-start gap-2.5 rounded-xl border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive"
    >
      <AlertCircle className="size-4 shrink-0 mt-0.5" aria-hidden="true" />
      <span>{message}</span>
    </div>
  );
}

/**
 * Tela inicial de autenticação do IronPulse com login, criação de conta
 * e opção explícita de continuar no modo local sem cadastro.
 */
export function AuthScreen({
  onAuthenticated,
  onContinueLocal,
  hasPendingShare = false,
}: AuthScreenProps) {
  const baseId = React.useId();

  const [activeTab, setActiveTab] = React.useState<AuthTab>('login');

  const [loginEmail, setLoginEmail] = React.useState('');
  const [loginPassword, setLoginPassword] = React.useState('');
  const [showLoginPassword, setShowLoginPassword] = React.useState(false);

  const [signUpName, setSignUpName] = React.useState('');
  const [signUpEmail, setSignUpEmail] = React.useState('');
  const [signUpPassword, setSignUpPassword] = React.useState('');
  const [showSignUpPassword, setShowSignUpPassword] = React.useState(false);

  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);

  const loginEmailId = `${baseId}-login-email`;
  const loginPasswordId = `${baseId}-login-password`;
  const signUpNameId = `${baseId}-signup-name`;
  const signUpEmailId = `${baseId}-signup-email`;
  const signUpPasswordId = `${baseId}-signup-password`;
  const signUpPasswordHintId = `${baseId}-signup-password-hint`;

  function handleTabChange(value: string) {
    if (value === 'login' || value === 'signup') {
      setActiveTab(value);
      setErrorMessage(null);
    }
  }

  async function handleLoginSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) return;

    const trimmedEmail = loginEmail.trim();
    if (!trimmedEmail || !loginPassword) {
      setErrorMessage('Informe seu e-mail e senha para entrar.');
      return;
    }

    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      const result = await signInWithEmail(trimmedEmail, loginPassword);
      if (!result.ok) {
        setErrorMessage(result.error);
        return;
      }

      await onAuthenticated(result.user);
    } catch {
      setErrorMessage('Não foi possível concluir o acesso. Tente novamente.');
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleSignUpSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) return;

    const trimmedName = signUpName.trim();
    const trimmedEmail = signUpEmail.trim();

    if (!trimmedName) {
      setErrorMessage('Informe seu nome para criar a conta.');
      return;
    }

    if (!EMAIL_PATTERN.test(trimmedEmail)) {
      setErrorMessage('Informe um endereço de e-mail válido.');
      return;
    }

    if (signUpPassword.length < 8) {
      setErrorMessage('A senha deve ter no mínimo 8 caracteres.');
      return;
    }

    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      const result = await signUpWithEmail(
        trimmedName,
        trimmedEmail,
        signUpPassword
      );
      if (!result.ok) {
        setErrorMessage(result.error);
        return;
      }

      await onAuthenticated(result.user);
    } catch {
      setErrorMessage('Não foi possível concluir o cadastro. Tente novamente.');
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="min-h-screen w-full bg-background text-foreground flex flex-col items-center justify-center px-4 py-8">
      <div className="w-full max-w-md space-y-5">
        {/* Branding IronPulse */}
        <header className="flex flex-col items-center text-center gap-2">
          <div className="flex items-center gap-3">
            <div
              aria-hidden="true"
              className="w-11 h-11 rounded-xl bg-primary flex items-center justify-center text-primary-foreground font-black text-base shadow-md shadow-primary/25"
            >
              IP
            </div>
            <div className="text-left">
              <h1 className="text-2xl font-black tracking-tight text-foreground leading-none">
                IRONPULSE
              </h1>
              <p className="text-xs uppercase tracking-wider text-blue-600 dark:text-blue-400 font-bold mt-1">
                Workout &amp; Nutrition Tracker
              </p>
            </div>
          </div>
        </header>

        {/* Banner de link compartilhado pendente */}
        {hasPendingShare && (
          <div
            role="status"
            aria-live="polite"
            className="flex items-start gap-3 rounded-2xl border border-primary/30 bg-primary/10 px-4 py-3 text-sm text-foreground"
          >
            <Share2
              className="size-5 shrink-0 text-primary mt-0.5"
              aria-hidden="true"
            />
            <div className="space-y-0.5">
              <p className="font-bold leading-snug">
                Treino ou rotina compartilhado pronto para importar
              </p>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Seu link compartilhado será importado automaticamente assim que
                você entrar na conta ou continuar no modo local.
              </p>
            </div>
          </div>
        )}

        {/* Cartão principal de autenticação */}
        <Card className="border-border bg-card">
          <CardHeader className="pb-4">
            <CardTitle className="text-lg">Acesse sua conta</CardTitle>
            <CardDescription className="text-sm text-muted-foreground">
              Sincronize seus treinos, rotinas e registros de nutrição na nuvem.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-5">
            <Tabs
              value={activeTab}
              onValueChange={handleTabChange}
              className="w-full"
            >
              <TabsList aria-label="Opções de acesso">
                <TabsTrigger value="login" disabled={isSubmitting}>
                  Entrar
                </TabsTrigger>
                <TabsTrigger value="signup" disabled={isSubmitting}>
                  Criar conta
                </TabsTrigger>
              </TabsList>

              <TabsContent value="login" className="mt-1">
                <form
                  onSubmit={handleLoginSubmit}
                  noValidate
                  className="space-y-4"
                >
                  <div className="space-y-2">
                    <Label htmlFor={loginEmailId}>E-mail</Label>
                    <Input
                      id={loginEmailId}
                      name="email"
                      type="email"
                      inputMode="email"
                      autoComplete="email"
                      placeholder="voce@exemplo.com"
                      value={loginEmail}
                      onChange={(e) => {
                        setLoginEmail(e.target.value);
                        if (errorMessage) setErrorMessage(null);
                      }}
                      disabled={isSubmitting}
                      required
                      className="min-h-11 text-base"
                    />
                  </div>

                  <PasswordField
                    id={loginPasswordId}
                    label="Senha"
                    value={loginPassword}
                    onChange={(value) => {
                      setLoginPassword(value);
                      if (errorMessage) setErrorMessage(null);
                    }}
                    visible={showLoginPassword}
                    onToggleVisible={() => setShowLoginPassword((prev) => !prev)}
                    autoComplete="current-password"
                    placeholder="Digite sua senha"
                    disabled={isSubmitting}
                  />

                  {errorMessage && activeTab === 'login' && (
                    <FormErrorAlert message={errorMessage} />
                  )}

                  <Button
                    type="submit"
                    size="lg"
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
                </form>
              </TabsContent>

              <TabsContent value="signup" className="mt-1">
                <form
                  onSubmit={handleSignUpSubmit}
                  noValidate
                  className="space-y-4"
                >
                  <div className="space-y-2">
                    <Label htmlFor={signUpNameId}>Nome</Label>
                    <Input
                      id={signUpNameId}
                      name="name"
                      type="text"
                      autoComplete="name"
                      placeholder="Seu nome"
                      value={signUpName}
                      onChange={(e) => {
                        setSignUpName(e.target.value);
                        if (errorMessage) setErrorMessage(null);
                      }}
                      disabled={isSubmitting}
                      required
                      className="min-h-11 text-base"
                    />
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor={signUpEmailId}>E-mail</Label>
                    <Input
                      id={signUpEmailId}
                      name="email"
                      type="email"
                      inputMode="email"
                      autoComplete="email"
                      placeholder="voce@exemplo.com"
                      value={signUpEmail}
                      onChange={(e) => {
                        setSignUpEmail(e.target.value);
                        if (errorMessage) setErrorMessage(null);
                      }}
                      disabled={isSubmitting}
                      required
                      className="min-h-11 text-base"
                    />
                  </div>

                  <div className="space-y-2">
                    <PasswordField
                      id={signUpPasswordId}
                      label="Senha"
                      value={signUpPassword}
                      onChange={(value) => {
                        setSignUpPassword(value);
                        if (errorMessage) setErrorMessage(null);
                      }}
                      visible={showSignUpPassword}
                      onToggleVisible={() =>
                        setShowSignUpPassword((prev) => !prev)
                      }
                      autoComplete="new-password"
                      placeholder="Mínimo de 8 caracteres"
                      disabled={isSubmitting}
                      minLength={8}
                      describedBy={signUpPasswordHintId}
                    />
                    <p
                      id={signUpPasswordHintId}
                      className="text-xs text-muted-foreground"
                    >
                      A senha deve conter no mínimo 8 caracteres.
                    </p>
                  </div>

                  {errorMessage && activeTab === 'signup' && (
                    <FormErrorAlert message={errorMessage} />
                  )}

                  <Button
                    type="submit"
                    size="lg"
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
                </form>
              </TabsContent>
            </Tabs>

            <div className="relative flex items-center py-1">
              <div className="grow border-t border-border" />
              <span className="mx-3 shrink-0 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                ou
              </span>
              <div className="grow border-t border-border" />
            </div>

            <div className="space-y-2">
              <Button
                type="button"
                variant="outline"
                size="lg"
                onClick={onContinueLocal}
                disabled={isSubmitting}
                className="w-full h-auto min-h-12 py-2.5 px-4 whitespace-normal text-center leading-snug"
              >
                <HardDrive className="size-4 shrink-0" aria-hidden="true" />
                <span>Continuar sem cadastro (modo local)</span>
              </Button>
              <p className="text-center text-xs text-muted-foreground leading-relaxed">
                Os dados ficam salvos apenas neste dispositivo. Você poderá
                criar uma conta depois para sincronizar na nuvem.
              </p>
            </div>
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
