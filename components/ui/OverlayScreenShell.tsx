"use client";

import React, { useEffect } from "react";
import { ArrowLeft, Eye, EyeOff } from "lucide-react";
import { Portal } from "@/components/ui/Portal";

export interface OverlayScreenShellProps {
  isOpen: boolean;
  onClose: () => void;
  ariaLabel: string;
  isPrivacyHidden?: boolean;
  onTogglePrivacy?: () => void;
  centerSlot?: React.ReactNode;
  rightSlot?: React.ReactNode;
  ambientVariant?: "aurora" | "emerald" | "neutral" | "none";
  zIndexClass?: string;
  desktopMaxWidthClass?: string;
  inline?: boolean;
  children: React.ReactNode;
}

/**
 * Shell padrão para telas de detalhe em overlay seguindo o template
 * OLED Dark + Liquid Glass + Aurora Mesh do Cofrinho.
 * Suporta renderização inline no canvas desktop ou modal amplo em telas >= 768px.
 */
export function OverlayScreenShell({
  isOpen,
  onClose,
  ariaLabel,
  isPrivacyHidden,
  onTogglePrivacy,
  centerSlot,
  rightSlot,
  ambientVariant = "aurora",
  zIndexClass = "z-[100]",
  desktopMaxWidthClass = "md:max-w-4xl lg:max-w-5xl",
  inline = false,
  children,
}: OverlayScreenShellProps) {
  useEffect(() => {
    if (!isOpen || inline) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, inline, onClose]);

  if (!isOpen && !inline) return null;

  if (inline) {
    return (
      <section
        className="w-full min-h-[calc(100vh-5rem)] flex flex-col relative text-white"
        aria-label={ariaLabel}
      >
        {(centerSlot || rightSlot) && (
          <div className="flex items-center justify-between gap-3 px-1 pb-4">
            <div className="flex items-center gap-3 min-w-0">{centerSlot}</div>
            <div className="flex items-center gap-2 shrink-0">{rightSlot}</div>
          </div>
        )}
        <div className="flex-1 flex flex-col min-h-0">{children}</div>
      </section>
    );
  }

  return (
    <Portal>
      <div
        className={`fixed inset-0 ${zIndexClass} flex justify-center bg-black/80 backdrop-blur-md animate-in fade-in duration-200 md:p-6`}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            onClose();
          }
        }}
      >
        <div
          className={`w-full max-w-full sm:max-w-[440px] ${desktopMaxWidthClass} h-full sm:h-[calc(100vh-3rem)] sm:my-6 md:my-0 bg-black text-white flex flex-col relative sm:rounded-[44px] md:rounded-3xl sm:border sm:border-zinc-800/80 overflow-hidden shadow-2xl`}
        >
          {/* Ambient Aurora Glow */}
          {ambientVariant !== "none" && (
            <div className="absolute inset-0 pointer-events-none overflow-hidden z-0">
              {ambientVariant === "aurora" && (
                <>
                  <div className="absolute -top-[120px] -left-[90px] w-[320px] h-[320px] bg-gradient-to-br from-indigo-600/45 via-purple-600/35 to-pink-600/35 rounded-full blur-[85px]" />
                  <div className="absolute -top-[120px] -right-[70px] w-[300px] h-[300px] bg-gradient-to-bl from-rose-500/45 via-orange-500/25 to-amber-500/20 rounded-full blur-[85px]" />
                  <div className="absolute bottom-12 left-[10%] w-[280px] h-[220px] bg-gradient-to-t from-purple-900/25 via-indigo-800/15 to-transparent rounded-full blur-[85px]" />
                </>
              )}
              {ambientVariant === "emerald" && (
                <>
                  <div className="absolute -top-[100px] left-[12%] w-[320px] h-[280px] bg-gradient-to-b from-lime-500/20 via-emerald-600/15 to-transparent rounded-full blur-[90px]" />
                  <div className="absolute bottom-12 right-[5%] w-[280px] h-[240px] bg-gradient-to-t from-emerald-900/20 via-zinc-900/25 to-transparent rounded-full blur-[85px]" />
                </>
              )}
              {ambientVariant === "neutral" && (
                <>
                  <div className="absolute -top-[110px] left-[15%] w-[320px] h-[280px] bg-gradient-to-b from-indigo-500/20 via-zinc-700/15 to-transparent rounded-full blur-[90px]" />
                  <div className="absolute bottom-10 right-[10%] w-[260px] h-[220px] bg-gradient-to-t from-zinc-800/30 to-transparent rounded-full blur-[80px]" />
                </>
              )}
            </div>
          )}

          {/* Header padrão */}
          <header className="relative z-10 px-4 sm:px-5 pt-4 pb-3 flex items-center justify-between gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              aria-label="Voltar"
              className={`w-11 h-11 rounded-full flex items-center justify-center text-white cursor-pointer shrink-0 transition-colors ${
                ambientVariant === "none"
                  ? "bg-white/10 hover:bg-white/15"
                  : "liquid-glass-btn"
              }`}
            >
              <ArrowLeft className="w-5 h-5" />
            </button>

            {centerSlot && (
              <div className="flex items-center justify-center min-w-0">
                {centerSlot}
              </div>
            )}

            <div className="flex items-center gap-2 shrink-0">
              {onTogglePrivacy && (
                <button
                  type="button"
                  onClick={onTogglePrivacy}
                  aria-label={isPrivacyHidden ? "Mostrar valores" : "Ocultar valores"}
                  className={`w-11 h-11 rounded-full flex items-center justify-center text-white cursor-pointer transition-colors ${
                    ambientVariant === "none"
                      ? "bg-white/10 hover:bg-white/15"
                      : "liquid-glass-btn"
                  }`}
                >
                  {isPrivacyHidden ? (
                    <EyeOff className="w-5 h-5" />
                  ) : (
                    <Eye className="w-5 h-5" />
                  )}
                </button>
              )}
              {rightSlot}
            </div>
          </header>

          {/* Conteúdo */}
          <div className="relative z-10 flex-1 flex flex-col min-h-0 overflow-hidden">
            {children}
          </div>
        </div>
      </div>
    </Portal>
  );
}
