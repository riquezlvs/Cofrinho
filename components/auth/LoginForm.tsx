"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  LogOut,
  Mail,
  ShieldCheck,
  Unlock,
} from "lucide-react";

export interface LoginFormProps {
  nextPath?: string;
  initialLockedNotice?: boolean;
  initialForbiddenNotice?: boolean;
  initialAccountLocked?: boolean;
  initialAccountEmail?: string;
  initialRequiresMfa?: boolean;
}

export function LoginForm({
  nextPath = "/",
  initialLockedNotice = false,
  initialForbiddenNotice = false,
  initialAccountLocked = false,
  initialAccountEmail = "",
  initialRequiresMfa = false,
}: LoginFormProps) {
  const router = useRouter();
  const [email, setEmail] = useState(initialAccountEmail);
  const [password, setPassword] = useState("");
  const [unlockPassword, setUnlockPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showUnlockPassword, setShowUnlockPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [unlockLoading, setUnlockLoading] = useState(false);
  const [error, setError] = useState<string | null>(
    initialForbiddenNotice
      ? "Este e-mail não está autorizado a acessar esta conta."
      : null
  );
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [accountLocked, setAccountLocked] = useState(initialAccountLocked);
  const [requiresMfaAfterUnlock, setRequiresMfaAfterUnlock] =
    useState(initialRequiresMfa);

  const navigateAfterAuth = (needsMfa: boolean) => {
    if (needsMfa) {
      const mfaTarget =
        nextPath && nextPath !== "/"
          ? `/auth/mfa?next=${encodeURIComponent(nextPath)}`
          : "/auth/mfa";
      router.push(mfaTarget);
      router.refresh();
      return;
    }
    router.push(nextPath || "/");
    router.refresh();
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setLoading(true);

    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), password }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        requiresMfa?: boolean;
        accountLocked?: boolean;
        error?: string;
      };

      if (!res.ok || !data.success) {
        setError(data.error || "Não foi possível entrar. Verifique seus dados.");
        return;
      }

      if (data.accountLocked) {
        setAccountLocked(true);
        setRequiresMfaAfterUnlock(Boolean(data.requiresMfa));
        setUnlockPassword(password);
        return;
      }

      navigateAfterAuth(Boolean(data.requiresMfa));
    } catch {
      setError("Erro de conexão ao tentar entrar. Tente novamente.");
    } finally {
      setLoading(false);
    }
  };

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setUnlockLoading(true);

    try {
      const res = await fetch("/api/security/panic", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "unlock",
          password: unlockPassword,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        locked?: boolean;
        error?: string;
        code?: string;
      };

      if (!res.ok || !data.success) {
        if (data.code === "MFA_REQUIRED") {
          navigateAfterAuth(true);
          return;
        }
        setError(data.error || "Não foi possível desbloquear a conta.");
        return;
      }

      setSuccessMsg("Conta desbloqueada com sucesso! Redirecionando...");
      setAccountLocked(false);
      navigateAfterAuth(requiresMfaAfterUnlock);
    } catch {
      setError("Erro de conexão ao tentar desbloquear a conta.");
    } finally {
      setUnlockLoading(false);
    }
  };

  const handleLogout = async () => {
    setLoading(true);
    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope: "local" }),
      });
      setAccountLocked(false);
      setUnlockPassword("");
      setPassword("");
      setSuccessMsg(null);
      setError(null);
      router.refresh();
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="w-full max-w-full sm:max-w-[440px] min-h-screen sm:min-h-[calc(100dvh-3rem)] bg-black text-white flex flex-col justify-center relative px-5 py-10 sm:my-6 sm:rounded-[44px] sm:border sm:border-zinc-800/80 sm:overflow-hidden selection:bg-lime-400 selection:text-black">
      {/* Aura sutil estilo Cofrinho */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden">
        <div className="absolute -top-[120px] -left-[90px] w-[320px] h-[320px] bg-gradient-to-br from-lime-400/20 via-emerald-500/15 to-transparent rounded-full blur-[90px]" />
        <div className="absolute -bottom-[100px] -right-[80px] w-[300px] h-[300px] bg-gradient-to-tl from-indigo-600/30 via-purple-600/20 to-transparent rounded-full blur-[90px]" />
      </div>

      <div className="relative z-10 flex flex-col gap-5">
        {/* Identidade visual Cofrinho */}
        <div className="flex flex-col items-center text-center gap-3">
          <div className="w-16 h-16 rounded-[22px] liquid-glass flex items-center justify-center shadow-xl border border-white/20">
            <span className="text-3xl select-none" aria-hidden="true">
              🐺
            </span>
          </div>
          <div>
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full liquid-glass-pill text-[11px] font-semibold text-[#ccff00] mb-2">
              <ShieldCheck className="w-3.5 h-3.5" />
              Acesso Protegido
            </div>
            <h1 className="text-2xl font-extrabold tracking-tight text-white">
              Cofrinho
            </h1>
            <p className="text-sm text-zinc-400 mt-1">
              Entre para gerenciar suas finanças com segurança
            </p>
          </div>
        </div>

        {/* Aviso de Modo Pânico quando redirecionado com ?locked=1 ou ?error=locked */}
        {(initialLockedNotice || accountLocked) && (
          <div
            role="alert"
            className="rounded-[24px] bg-rose-500/15 border border-rose-400/35 p-4 text-sm text-rose-100 flex items-start gap-3"
          >
            <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-bold text-rose-200">
                Conta travada pelo Modo Pânico
              </p>
              <p className="text-xs text-rose-200/85 leading-relaxed">
                {accountLocked
                  ? "Sua sessão está ativa em modo restrito. Confirme sua senha abaixo para desbloquear o acesso completo."
                  : "O bloqueio de emergência está ativo. Faça login com seu e-mail e senha para confirmar sua identidade e desbloquear a conta."}
              </p>
            </div>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-[20px] bg-rose-500/15 border border-rose-500/35 px-4 py-3 text-xs font-medium text-rose-200"
          >
            {error}
          </div>
        )}

        {successMsg && (
          <div
            role="status"
            className="rounded-[20px] bg-lime-400/15 border border-lime-400/35 px-4 py-3 text-xs font-medium text-[#ccff00]"
          >
            {successMsg}
          </div>
        )}

        {accountLocked ? (
          <form
            onSubmit={handleUnlock}
            className="liquid-glass-card rounded-[28px] p-6 flex flex-col gap-4"
          >
            <div>
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                <Unlock className="w-4 h-4 text-[#ccff00]" />
                Desbloquear conta
              </h2>
              {initialAccountEmail && (
                <p className="text-xs text-zinc-400 mt-1">
                  Sessão: {initialAccountEmail}
                </p>
              )}
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="unlock-password"
                className="text-xs font-semibold text-zinc-300"
              >
                Confirme sua senha atual
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-zinc-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="unlock-password"
                  type={showUnlockPassword ? "text" : "password"}
                  value={unlockPassword}
                  onChange={(e) => setUnlockPassword(e.target.value)}
                  required
                  minLength={6}
                  autoComplete="current-password"
                  placeholder="••••••••"
                  className="w-full h-12 pl-11 pr-11 rounded-2xl liquid-glass-input text-sm text-white placeholder:text-zinc-500"
                />
                <button
                  type="button"
                  onClick={() => setShowUnlockPassword((prev) => !prev)}
                  aria-label={
                    showUnlockPassword ? "Ocultar senha" : "Mostrar senha"
                  }
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 text-zinc-400 hover:text-white cursor-pointer"
                >
                  {showUnlockPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={unlockLoading || unlockPassword.length < 6}
              className="w-full h-12 rounded-full liquid-glass-btn-accent font-bold text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {unlockLoading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Desbloqueando...
                </>
              ) : (
                <>
                  <Unlock className="w-4 h-4" />
                  Desbloquear e continuar
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleLogout}
              disabled={loading}
              className="w-full h-11 rounded-full liquid-glass-btn text-xs font-semibold text-zinc-300 hover:text-white flex items-center justify-center gap-2 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Entrar com outra conta
            </button>
          </form>
        ) : (
          <form
            onSubmit={handleLogin}
            className="liquid-glass-card rounded-[28px] p-6 flex flex-col gap-4"
          >
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="login-email"
                className="text-xs font-semibold text-zinc-300"
              >
                E-mail
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-zinc-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="login-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  autoComplete="email"
                  inputMode="email"
                  placeholder="seu@email.com"
                  className="w-full h-12 pl-11 pr-4 rounded-2xl liquid-glass-input text-sm text-white placeholder:text-zinc-500"
                />
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="login-password"
                className="text-xs font-semibold text-zinc-300"
              >
                Senha
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-zinc-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="login-password"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  minLength={6}
                  autoComplete="current-password"
                  placeholder="••••••••"
                  className="w-full h-12 pl-11 pr-11 rounded-2xl liquid-glass-input text-sm text-white placeholder:text-zinc-500"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 text-zinc-400 hover:text-white cursor-pointer"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading || !email.trim() || password.length < 6}
              className="w-full h-12 mt-1 rounded-full liquid-glass-btn-accent font-bold text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Autenticando...
                </>
              ) : (
                <>
                  Entrar
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>
        )}

        <p className="text-center text-[11px] text-zinc-500 px-4 leading-relaxed">
          Sessões protegidas por criptografia, verificação de dispositivo e
          monitoramento de segurança.
        </p>
      </div>
    </main>
  );
}
