"use client";

import React, { useEffect } from "react";
import { X } from "lucide-react";
import { Portal } from "@/components/ui/Portal";

export interface BottomSheetModalProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  headerLeft?: React.ReactNode;
  ariaLabel?: string;
  maxHeightClass?: string;
  desktopMaxWidthClass?: string;
  zIndexClass?: string;
  noPadding?: boolean;
  children: React.ReactNode;
}

/**
 * Bottom sheet / modal padrão do Cofrinho com superfície Liquid Glass.
 * No mobile (< 768px) atua como bottom sheet; no desktop (>= 768px) como dialog centralizado amplo.
 */
export function BottomSheetModal({
  isOpen,
  onClose,
  title,
  subtitle,
  headerLeft,
  ariaLabel,
  maxHeightClass = "max-h-[88vh]",
  desktopMaxWidthClass = "md:max-w-xl",
  zIndexClass = "z-[110]",
  noPadding = false,
  children,
}: BottomSheetModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const hasHeader = Boolean(title || headerLeft);

  return (
    <Portal>
      <div
        className={`fixed inset-0 ${zIndexClass} flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-md sm:p-4 animate-in fade-in duration-200`}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel || title || "Modal"}
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            onClose();
          }
        }}
      >
        <div
          className={`w-full max-w-[460px] ${desktopMaxWidthClass} ${maxHeightClass} liquid-glass-sheet rounded-t-[32px] sm:rounded-[32px] md:rounded-2xl text-white flex flex-col overflow-hidden shadow-2xl`}
        >
          {/* Handle bar (apenas mobile) */}
          <div className="w-10 h-1 rounded-full bg-white/20 mx-auto mt-2.5 mb-1 shrink-0 md:hidden" />

          {hasHeader && (
            <div className="flex items-center justify-between px-5 pt-2 pb-3 border-b border-white/[0.08] shrink-0">
              {headerLeft ? (
                headerLeft
              ) : (
                <div className="min-w-0">
                  <h2 className="text-base font-bold text-white truncate">
                    {title}
                  </h2>
                  {subtitle && (
                    <p className="text-xs text-zinc-400 truncate mt-0.5">
                      {subtitle}
                    </p>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={onClose}
                aria-label="Fechar"
                className="w-9 h-9 rounded-full liquid-glass-btn flex items-center justify-center text-zinc-300 hover:text-white cursor-pointer shrink-0 ml-3"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          <div
            className={`flex-1 flex flex-col min-h-0 overflow-y-auto ${
              noPadding ? "" : "p-5"
            }`}
          >
            {children}
          </div>
        </div>
      </div>
    </Portal>
  );
}
