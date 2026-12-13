"use client";

import React from "react";
import { formatCurrencyBRL } from "@/lib/desktopAnalytics";

export interface ChartLegendItem {
  key: string;
  label: string;
  color: string;
  variant?: "bar" | "line" | "dashed";
}

export interface ChartLegendProps {
  items: ChartLegendItem[];
  hiddenKeys?: Set<string>;
  onToggleKey?: (key: string) => void;
  className?: string;
}

export function ChartLegend({
  items,
  hiddenKeys,
  onToggleKey,
  className = "",
}: ChartLegendProps) {
  return (
    <div className={`flex flex-wrap items-center gap-x-4 gap-y-1.5 ${className}`}>
      {items.map((item) => {
        const isHidden = hiddenKeys?.has(item.key) ?? false;
        const interactive = Boolean(onToggleKey);
        return (
          <button
            key={item.key}
            type="button"
            disabled={!interactive}
            onClick={() => onToggleKey?.(item.key)}
            className={`inline-flex items-center gap-1.5 text-[11px] font-medium transition-opacity ${
              interactive ? "cursor-pointer hover:text-white" : "cursor-default"
            } ${isHidden ? "opacity-40 line-through text-zinc-500" : "text-zinc-300"}`}
            title={
              interactive
                ? isHidden
                  ? `Mostrar ${item.label}`
                  : `Ocultar ${item.label}`
                : undefined
            }
          >
            {item.variant === "dashed" ? (
              <span
                className="w-3.5 border-t-2 border-dashed inline-block shrink-0"
                style={{ borderColor: item.color }}
              />
            ) : item.variant === "line" ? (
              <span
                className="w-3.5 h-0.5 rounded-full inline-block shrink-0"
                style={{ backgroundColor: item.color }}
              />
            ) : (
              <span
                className="w-2.5 h-2.5 rounded-[3px] inline-block shrink-0"
                style={{ backgroundColor: item.color }}
              />
            )}
            <span>{item.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export interface DesktopChartCardProps {
  title: string;
  subtitle?: string;
  summary?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}

export function DesktopChartCard({
  title,
  subtitle,
  summary,
  action,
  className = "",
  children,
}: DesktopChartCardProps) {
  return (
    <section
      className={`desktop-glass-panel rounded-2xl p-5 flex flex-col min-w-0 ${className}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3 mb-3 shrink-0">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-bold text-white tracking-tight truncate">
              {title}
            </h2>
            {summary}
          </div>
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
  payload?: Record<string, unknown>;
}

export interface DesktopChartTooltipProps {
  active?: boolean;
  payload?: TooltipEntry[];
  label?: string;
  isPrivacyHidden?: boolean;
  hideZeroRows?: boolean;
  labelFormatter?: (label: string, payload?: Record<string, unknown>) => string;
  footerRenderer?: (payload: Record<string, unknown>) => {
    label: string;
    value: number;
    showSign?: boolean;
    tone?: "positive" | "negative" | "neutral";
  } | null;
}

export function DesktopChartTooltip({
  active,
  payload,
  label,
  isPrivacyHidden = false,
  hideZeroRows = true,
  labelFormatter,
  footerRenderer,
}: DesktopChartTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;

  const firstRowPayload = payload[0]?.payload;
  const autoFullLabel =
    typeof firstRowPayload?.fullLabel === "string" && firstRowPayload.fullLabel
      ? firstRowPayload.fullLabel
      : label;
  const displayLabel = labelFormatter
    ? labelFormatter(String(label ?? ""), firstRowPayload)
    : autoFullLabel;

  const validEntries = payload.filter((entry) => {
    const num = Number(entry.value);
    return entry.value !== null && entry.value !== undefined && !Number.isNaN(num);
  });

  const nonZeroEntries = hideZeroRows
    ? validEntries.filter((e) => Math.abs(Number(e.value)) > 0.004)
    : validEntries;
  const entriesToRender = nonZeroEntries.length > 0 ? nonZeroEntries : validEntries.slice(0, 1);

  const footer =
    footerRenderer && firstRowPayload ? footerRenderer(firstRowPayload) : null;

  return (
    <div className="rounded-xl bg-[#0e0e14]/95 backdrop-blur-xl border border-white/15 px-3.5 py-2.5 shadow-2xl text-xs min-w-[175px]">
      {displayLabel && (
        <div className="font-bold text-zinc-200 pb-1.5 mb-1.5 border-b border-white/10">
          {displayLabel}
        </div>
      )}
      <div className="space-y-1">
        {entriesToRender.map((entry, index) => {
          const rawVal = Number(entry.value ?? 0);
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
                <span className="truncate max-w-[140px]">{entry.name}</span>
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

      {footer && (
        <div className="mt-2 pt-1.5 border-t border-white/10 flex items-center justify-between gap-4">
          <span className="text-[11px] text-zinc-400 font-medium">{footer.label}</span>
          <span
            className={`font-extrabold tabular-nums ${
              footer.tone === "positive"
                ? "text-emerald-400"
                : footer.tone === "negative"
                ? "text-rose-400"
                : "text-[#ccff00]"
            } ${isPrivacyHidden ? "balance-blur" : ""}`}
          >
            {isPrivacyHidden
              ? "R$ ••••"
              : formatCurrencyBRL(footer.value, footer.showSign)}
          </span>
        </div>
      )}
    </div>
  );
}
