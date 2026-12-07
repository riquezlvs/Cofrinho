"use client";

import React, { useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { Landmark, Loader2, CheckCircle2, AlertCircle, RefreshCw } from "lucide-react";

const PluggyConnect = dynamic(
  () => import("react-pluggy-connect").then((mod) => mod.PluggyConnect),
  { ssr: false }
);

interface ConnectBankButtonProps {
  onConnected?: () => void;
}

export function ConnectBankButton({ onConnected }: ConnectBankButtonProps) {
  const router = useRouter();
  const [connectToken, setConnectToken] = useState<string | null>(null);
  const [status, setStatus] = useState<"idle" | "loading" | "syncing" | "success" | "error">("idle");
  const [message, setMessage] = useState<string | null>(null);

  const handleManualSync = async () => {
    setStatus("syncing");
    setMessage(null);
    try {
      const res = await fetch("/api/open-finance/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshFromBank: true }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        syncedConnections?: number;
        transactionsCount?: number;
        error?: string;
      };
      if (!res.ok) {
        setStatus("error");
        setMessage(data.error ?? "Erro ao sincronizar Open Finance.");
        return;
      }
      if (!data.syncedConnections) {
        setStatus("error");
        setMessage("Nenhum banco conectado via Open Finance para sincronizar.");
        return;
      }
      setStatus("success");
      setMessage(
        `Sincronizado! ${data.transactionsCount ?? 0} lançamentos verificados.`
      );
      router.refresh();
      onConnected?.();
    } catch {
      setStatus("error");
      setMessage("Erro de rede ao sincronizar Open Finance.");
    }
  };

  const handleConnect = async () => {
    setStatus("loading");
    setMessage(null);

    try {
      const res = await fetch("/api/open-finance/connect-token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = (await res.json()) as { accessToken?: string; error?: string };

      if (!res.ok || !data.accessToken) {
        setStatus("error");
        setMessage(
          data.error ?? "Não foi possível iniciar a conexão Open Finance."
        );
        return;
      }

      setConnectToken(data.accessToken);
      setStatus("idle");
    } catch {
      setStatus("error");
      setMessage("Erro de rede ao conectar com Open Finance.");
    }
  };

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={() => void handleConnect()}
        disabled={status === "loading" || status === "syncing"}
        className="w-full flex items-center justify-center gap-2 px-4 py-3.5 rounded-full liquid-glass-btn-accent font-semibold text-sm disabled:opacity-50 cursor-pointer"
      >
        {status === "loading" ? (
          <Loader2 className="w-4 h-4 animate-spin" />
        ) : (
          <Landmark className="w-4 h-4" />
        )}
        {status === "loading"
          ? "Conectando ao Open Finance..."
          : "Conectar banco via Open Finance"}
      </button>

      <button
        type="button"
        onClick={() => void handleManualSync()}
        disabled={status === "loading" || status === "syncing"}
        className="w-full flex items-center justify-center gap-2 px-4 py-3 rounded-full liquid-glass-btn text-zinc-200 font-medium text-xs disabled:opacity-50 cursor-pointer"
      >
        <RefreshCw className={`w-3.5 h-3.5 ${status === "syncing" ? "animate-spin" : ""}`} />
        {status === "syncing" ? "Sincronizando compras..." : "Sincronizar Open Finance agora"}
      </button>

      {connectToken && (
        <PluggyConnect
          connectToken={connectToken}
          includeSandbox={process.env.NODE_ENV !== "production"}
          onSuccess={async (itemData) => {
            setConnectToken(null);
            setStatus("loading");
            try {
              const syncRes = await fetch("/api/open-finance/sync", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  itemId: itemData.item.id,
                  institutionName: itemData.item.connector?.name,
                }),
              });
              const syncData = (await syncRes.json().catch(() => ({}))) as {
                error?: string;
              };
              if (syncRes.ok) {
                setStatus("success");
                setMessage("Banco conectado e sincronizado com sucesso!");
                router.refresh();
                onConnected?.();
              } else {
                setStatus("error");
                setMessage(
                  syncData.error ||
                    "Conectado, mas houve erro ao sincronizar dados."
                );
              }
            } catch {
              setStatus("error");
              setMessage("Erro ao enviar dados para sincronização.");
            }
          }}
          onError={(error) => {
            setConnectToken(null);
            setStatus("error");
            setMessage(error.message || "Falha na conexão com o banco.");
          }}
          onClose={() => {
            setConnectToken(null);
          }}
        />
      )}

      {message && (
        <div
          className={`flex items-center gap-2 text-xs px-3.5 py-2.5 rounded-2xl border ${
            status === "error"
              ? "bg-rose-500/15 border-rose-500/35 text-rose-300"
              : "bg-[#ccff00]/10 border-[#ccff00]/30 text-[#ccff00]"
          }`}
        >
          {status === "error" ? (
            <AlertCircle className="w-4 h-4 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          )}
          <span>{message}</span>
        </div>
      )}
    </div>
  );
}
