import React from "react";
import { FloatingCofrinhoDock } from "@/components/finance/FloatingCofrinhoDock";

export interface AppShellSkeletonProps {
  variant?: "home" | "extrato" | "fluxo";
}

/**
 * Skeleton unificado para as rotas principais (Home, Extrato, Fluxo de Caixa)
 * preservando exatamente o shell OLED Dark (#000000) de 460px e cantos de 44px.
 */
export function AppShellSkeleton({ variant = "home" }: AppShellSkeletonProps) {
  return (
    <>
      {/* Desktop & Tablet Skeleton (>= 768px) */}
      <div
        className="hidden md:flex w-full min-h-screen bg-[#050507] text-white"
        data-purpose={`cofrinho-${variant}-desktop-skeleton`}
      >
        <aside className="w-[72px] lg:w-[240px] border-r border-white/[0.07] p-4 flex flex-col gap-4 shrink-0">
          <div className="h-9 rounded-xl bg-zinc-900 animate-pulse" />
          <div className="space-y-2 mt-4">
            {Array.from({ length: 7 }).map((_, i) => (
              <div key={i} className="h-9 rounded-xl bg-zinc-900/80 animate-pulse" />
            ))}
          </div>
        </aside>
        <div className="flex-1 flex flex-col min-w-0">
          <div className="h-16 border-b border-white/[0.07] px-6 flex items-center justify-between">
            <div className="w-48 h-6 rounded-lg bg-zinc-900 animate-pulse" />
            <div className="flex items-center gap-3">
              <div className="w-56 h-9 rounded-xl bg-zinc-900 animate-pulse" />
              <div className="w-36 h-9 rounded-xl bg-[#ccff00]/25 animate-pulse" />
            </div>
          </div>
          <div className="p-6 space-y-6">
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="h-28 rounded-2xl bg-zinc-900/70 border border-white/[0.06] animate-pulse" />
              ))}
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-8 h-80 rounded-2xl bg-zinc-900/70 border border-white/[0.06] animate-pulse" />
              <div className="lg:col-span-4 h-80 rounded-2xl bg-zinc-900/70 border border-white/[0.06] animate-pulse" />
            </div>
          </div>
        </div>
      </div>

      {/* Mobile Skeleton (< 768px) */}
      <main
        className="md:hidden w-full max-w-full sm:max-w-[440px] min-h-screen bg-black text-white flex flex-col justify-between relative shadow-2xl sm:my-6 sm:rounded-[44px] sm:border sm:border-zinc-800/80 sm:overflow-clip"
        data-purpose={`cofrinho-${variant}-skeleton`}
      >
      {variant === "home" && (
        <>
          <div className="px-4 sm:px-5 py-3.5 flex items-center justify-between border-b border-white/[0.06]">
            <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-zinc-800 animate-pulse" />
            <div className="flex items-center gap-2">
              <div className="w-11 h-11 rounded-full bg-zinc-800 animate-pulse" />
              <div className="w-24 h-10 rounded-full bg-[#ccff00]/30 animate-pulse" />
            </div>
          </div>

          <div className="flex-1 px-4 sm:px-5 pt-4 space-y-6 pb-44">
            <div className="flex gap-2">
              <div className="w-20 h-9 rounded-full bg-zinc-800 animate-pulse" />
              <div className="w-20 h-9 rounded-full bg-zinc-800 animate-pulse" />
              <div className="w-24 h-9 rounded-full bg-zinc-800 animate-pulse" />
            </div>
            <div className="w-48 h-9 rounded-lg bg-zinc-800 animate-pulse" />
            <div className="h-48 rounded-[28px] bg-zinc-900/80 border border-white/5 animate-pulse" />
            <div className="h-56 rounded-[28px] bg-zinc-900/80 border border-white/5 animate-pulse" />
          </div>

          <FloatingCofrinhoDock activeTab="home" />
        </>
      )}

      {variant === "extrato" && (
        <>
          <div className="px-4 sm:px-5 pt-5 pb-3 flex items-center justify-between">
            <div className="w-11 h-11 rounded-full bg-zinc-800 animate-pulse" />
            <div className="w-11 h-11 rounded-full bg-[#ccff00]/30 animate-pulse" />
          </div>

          <div className="flex-1 px-4 sm:px-5 pt-3 space-y-4 pb-44">
            <div className="w-40 h-9 rounded-lg bg-zinc-800 animate-pulse" />
            <div className="w-full h-11 rounded-full bg-zinc-900 animate-pulse" />
            <div className="flex gap-2">
              <div className="w-20 h-9 rounded-full bg-zinc-800 animate-pulse" />
              <div className="w-24 h-9 rounded-full bg-zinc-800 animate-pulse" />
              <div className="w-20 h-9 rounded-full bg-zinc-800 animate-pulse" />
              <div className="w-28 h-9 rounded-full bg-zinc-800 animate-pulse" />
            </div>
            <div className="h-64 flex flex-col items-center justify-center space-y-3 pt-12">
              <div className="w-48 h-5 rounded-md bg-zinc-800 animate-pulse" />
              <div className="w-64 h-4 rounded-md bg-zinc-900 animate-pulse" />
            </div>
          </div>

          <FloatingCofrinhoDock activeTab="extrato" />
        </>
      )}

      {variant === "fluxo" && (
        <>
          <div className="px-4 sm:px-5 py-3.5 flex items-center justify-between border-b border-white/[0.06]">
            <div className="w-10 h-10 rounded-full bg-zinc-800 animate-pulse" />
            <div className="w-48 h-9 rounded-full bg-zinc-900 animate-pulse" />
            <div className="w-10 h-10 rounded-full bg-zinc-800 animate-pulse" />
          </div>

          <div className="flex-1 px-4 sm:px-5 pt-4 space-y-4 pb-20">
            <div className="w-40 h-4 rounded bg-zinc-800 animate-pulse" />
            <div className="w-56 h-10 rounded-lg bg-zinc-800 animate-pulse" />
            <div className="w-36 h-4 rounded bg-zinc-800 animate-pulse" />
            <div className="w-36 h-4 rounded bg-zinc-800 animate-pulse" />
            <div className="w-full h-24 rounded-[28px] bg-zinc-900/60 border border-white/5 animate-pulse mt-4" />
            <div className="w-full h-40 rounded-[28px] bg-zinc-900/60 border border-white/5 animate-pulse mt-6" />
          </div>
        </>
      )}
      </main>
    </>
  );
}
