"use client";

import React from "react";

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

export interface SegmentedControlProps<T extends string> {
  options: SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
  size?: "sm" | "md";
  variant?: "glass" | "solid";
}

/**
 * Controle segmentado padrão em formato pill.
 */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  className = "",
  size = "md",
  variant = "glass",
}: SegmentedControlProps<T>) {
  const paddingClass = size === "sm" ? "py-1.5 text-xs" : "py-2 text-xs sm:text-sm";
  const surfaceClass =
    variant === "solid"
      ? "bg-zinc-900/90 border border-white/[0.08]"
      : "liquid-glass";

  return (
    <div
      className={`w-full p-1 rounded-full ${surfaceClass} grid gap-1 ${className}`}
      style={{
        gridTemplateColumns: `repeat(${Math.max(1, options.length)}, minmax(0, 1fr))`,
      }}
      role="tablist"
    >
      {options.map((option) => {
        const isActive = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(option.value)}
            className={`${paddingClass} rounded-full transition-all cursor-pointer truncate px-2 ${
              isActive
                ? "bg-white text-black font-semibold shadow-sm"
                : "text-zinc-400 hover:text-white font-medium"
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
