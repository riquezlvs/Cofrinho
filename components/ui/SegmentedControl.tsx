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
}

/**
 * Controle segmentado padrão em formato pill Liquid Glass.
 */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  className = "",
  size = "md",
}: SegmentedControlProps<T>) {
  const paddingClass = size === "sm" ? "py-1.5 text-xs" : "py-2 text-xs sm:text-sm";

  return (
    <div
      className={`w-full p-1 rounded-full liquid-glass grid gap-1 ${className}`}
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
