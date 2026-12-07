"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  KeyRound,
  Loader2,
  LogOut,
  ShieldCheck,
} from "lucide-react";

interface MfaFactorSummary {
  id: string;
  friendlyName: string | null;
  factorType: string;
  status: string;
}

export interface MfaChallengeFormProps {
  nextPath?: string;
  userEmail?: string;
}

export function MfaChallengeForm({
  nextPath = "/",
  userEmail = "",
}: MfaChallengeFormProps) {
  const router = useRouter();
  const [factors, setFactors] = useState<MfaFactorSummary[]>([]);
  const [selectedFactorId, setSelectedFactorId] = useState<string>("");
  const [code, setCode] = useState("");
  const [loadingFactors, setLoadingFactors] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/auth/mfa")
      .then(async (res) => {
        if (!res.ok) {
          throw new Error("Não foi possível carregar os fatores 2FA.");
        }
        return res.json() as Promise<{ factors?: MfaFactorSummary[] }>;
      })
      .then((data) => {
        if (!active) return;
        const verified = (data.factors ?? []).filter(
          (f) => f.factorType === "totp" && f.status === "verified"
        );
        setFactors(verified);
        if (verified[0]) {
          setSelectedFactorId(verified[0].id);
        }
      })
      .catch(() => {
        if (active) {
          setError("Não foi possível carregar seu autenticador 2FA.");
        }
      })
      .finally(() => {
        if (active) setLoadingFactors(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanedCode = code.replace(/\D/g, "").slice(0, 6);
    if (cleanedCode.length !== 6) {
      setError("Informe os 6 dígitos do aplicativo autenticador.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/mfa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "verify",
          factorId: selectedFactorId || undefined,
          code: cleanedCode,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        error?: string;
      };

      if (!res.ok || !data.success) {
        setError(data.error || "Código inválido ou expirado.");
        return;
      }

      router.push(nextPath || "/");
      router.refresh();
    } catch {
      setError("Erro de conexão ao verificar código 2FA.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope: "local" }),
      });
      router.push("/login");
      router.refresh();
    } finally {
      setLoggingOut(false);
    }
  };

  return (
    <main className="w-full max-w-full sm:max-w-[440px] min-h-screen sm:min-h-[calc(100dvh-3rem)] bg-black text-white flex flex-col justify-center relative px-5 py-10 sm:my-6 sm:rounded-[44px] sm:border sm:border-zinc-800/80 sm:overflow-hidden selection:bg-lime-400 selection:text-black">
      {/* Aura sutil */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden">
        <div className="absolute -top-[120px] -right-[90px] w-[320px] h-[320px] bg-gradient-to-bl from-lime-400/20 via-emerald-500/15 to-transparent rounded-full blur-[90px]" />
        <div className="absolute -bottom-[100px] -left-[80px] w-[300px] h-[300px] bg-gradient-to-tr from-indigo-600/25 via-purple-600/20 to-transparent rounded-full blur-[90px]" />
      </div>

      <div className="relative z-10 flex flex-col gap-5">
        <div className="flex flex-col items-center text-center gap-3">
          <div className="w-16 h-16 rounded-[22px] liquid-glass flex items-center justify-center shadow-xl border border-white/20">
            <KeyRound className="w-7 h-7 text-[#ccff00]" />
          </div>
          <div>
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full liquid-glass-pill text-[11px] font-semibold text-[#ccff00] mb-2">
              <ShieldCheck className="w-3.5 h-3.5" />
              Verificação em Duas Etapas
            </div>
            <h1 className="text-2xl font-extrabold tracking-tight text-white">
              Confirme seu código 2FA
            </h1>
            <p className="text-sm text-zinc-400 mt-1">
              Abra seu aplicativo autenticador e digite o código de 6 dígitos
              {userEmail ? ` para ${userEmail}` : ""}.
            </p>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-[20px] bg-rose-500/15 border border-rose-500/35 px-4 py-3 text-xs font-medium text-rose-200"
          >
            {error}
          </div>
        )}

        <form
          onSubmit={handleVerify}
          className="liquid-glass-card rounded-[28px] p-6 flex flex-col gap-4"
        >
          {factors.length > 1 && (
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="mfa-factor"
                className="text-xs font-semibold text-zinc-300"
              >
                Autenticador
              </label>
              <select
                id="mfa-factor"
                value={selectedFactorId}
                onChange={(e) => setSelectedFactorId(e.target.value)}
                className="w-full h-11 px-4 rounded-2xl liquid-glass-input text-sm text-white bg-zinc-900"
              >
                {factors.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.friendlyName || "Cofrinho Authenticator"}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="mfa-code"
              className="text-xs font-semibold text-zinc-300 text-center"
            >
              Código de verificação (6 dígitos)
            </label>
            <input
              id="mfa-code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(e) =>
                setCode(e.target.value.replace(/\D/g, "").slice(0, 6))
              }
              placeholder="000000"
              autoFocus
              className="w-full h-14 px-4 rounded-2xl liquid-glass-input text-center text-2xl font-mono font-bold tracking-[0.35em] text-white placeholder:text-zinc-600"
            />
          </div>

          <button
            type="submit"
            disabled={loadingFactors || submitting || code.length !== 6}
            className="w-full h-12 rounded-full liquid-glass-btn-accent font-bold text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Verificando...
              </>
            ) : (
              <>
                Verificar e entrar
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleLogout}
            disabled={loggingOut}
            className="w-full h-11 rounded-full liquid-glass-btn text-xs font-semibold text-zinc-300 hover:text-white flex items-center justify-center gap-2 cursor-pointer"
          >
            {loggingOut ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <LogOut className="w-3.5 h-3.5" />
            )}
            Sair desta sessão
          </button>
        </form>
      </div>
    </main>
  );
}
