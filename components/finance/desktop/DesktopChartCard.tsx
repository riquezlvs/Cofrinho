"use client";

import React from "react";
import { formatCurrencyBRL } from "@/lib/desktopAnalytics";

export interface DesktopChartCardProps {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}

export function DesktopChartCard({
  title,
  subtitle,
  action,
  className = "",
  children,
}: DesktopChartCardProps) {
  return (
    <section
      className={`desktop-glass-panel rounded-2xl p-5 flex flex-col min-w-0 ${className}`}
    >
      <div className="flex items-start justify-between gap-3 mb-4 shrink-0">
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-white tracking-tight truncate">
            {title}
          </h2>
          {subtitle && (
            <p className="text-xs text-zinc-400 mt-0.5 truncate">{subtitle}</p>
          )}
        </div>
        {action && <div className="shrink-0 flex items-center gap-2">{action}</div>}
      </div>
      <div className="flex-1 min-h-0 flex flex-col">{children}</div>
    </section>
  );
}

interface TooltipEntry {
  name?: string;
  value?: number | string;
  color?: string;
  dataKey?: string;
}

export interface DesktopChartTooltipProps {
  active?: boolean;
  payload?: TooltipEntry[];
  label?: string;
  isPrivacyHidden?: boolean;
  labelFormatter?: (label: string) => string;
}

export function DesktopChartTooltip({
  active,
  payload,
  label,
  isPrivacyHidden = false,
  labelFormatter,
}: DesktopChartTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;

  const displayLabel = labelFormatter && label ? labelFormatter(String(label)) : label;

  return (
    <div className="rounded-xl bg-[#0e0e14]/95 backdrop-blur-xl border border-white/15 px-3.5 py-2.5 shadow-2xl text-xs min-w-[160px]">
      {displayLabel && (
        <div className="font-bold text-zinc-200 pb-1.5 mb-1.5 border-b border-white/10">
          {displayLabel}
        </div>
      )}
      <div className="space-y-1">
        {payload.map((entry, index) => {
          const rawVal = Number(entry.value ?? 0);
          if (Number.isNaN(rawVal)) return null;
          return (
            <div
              key={`${entry.dataKey || entry.name || index}`}
              className="flex items-center justify-between gap-4"
            >
              <span className="flex items-center gap-1.5 text-zinc-300">
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: entry.color || "#ccff00" }}
                />
                <span className="truncate max-w-[130px]">{entry.name}</span>
              </span>
              <span
                className={`font-bold text-white tabular-nums ${
                  isPrivacyHidden ? "balance-blur" : ""
                }`}
              >
                {isPrivacyHidden ? "R$ ••••" : formatCurrencyBRL(rawVal)}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
