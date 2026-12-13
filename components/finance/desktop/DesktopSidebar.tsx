"use client";

import React from "react";
import {
  Activity,
  Bell,
  ChevronLeft,
  ChevronRight,
  Clock,
  CreditCard,
  Landmark,
  LayoutDashboard,
  PiggyBank,
  Plane,
  ReceiptText,
  Repeat,
  Settings,
  Sparkles,
  TrendingUp,
  Users,
} from "lucide-react";
import { DESKTOP_SECTIONS, DesktopNavSection } from "./types";

const SECTION_ICONS: Record<DesktopNavSection, React.ComponentType<{ className?: string }>> = {
  overview: LayoutDashboard,
  extrato: ReceiptText,
  fluxo: Activity,
  contas: Landmark,
  cartoes: CreditCard,
  investimentos: TrendingUp,
  simulador: Clock,
  assinaturas: Repeat,
  pessoas: Users,
  viagens: Plane,
  wrapped: Sparkles,
  configuracoes: Settings,
};

const GROUP_TITLES: Record<"principal" | "patrimonio" | "planejamento", string> = {
  principal: "Principal",
  patrimonio: "Patrimônio & Crédito",
  planejamento: "Planejamento",
};

export interface DesktopSidebarProps {
  activeSection: DesktopNavSection;
  onSelectSection: (section: DesktopNavSection) => void;
  isCollapsed: boolean;
  onToggleCollapse: () => void;
  userName: string;
  userAvatarUrl?: string | null;
  alertsCount: number;
  onOpenAlerts: () => void;
  onOpenSettings: () => void;
}

export function DesktopSidebar({
  activeSection,
  onSelectSection,
  isCollapsed,
  onToggleCollapse,
  userName,
  userAvatarUrl,
  alertsCount,
  onOpenAlerts,
  onOpenSettings,
}: DesktopSidebarProps) {
  const [avatarError, setAvatarError] = React.useState(false);

  const groups: Array<"principal" | "patrimonio" | "planejamento"> = [
    "principal",
    "patrimonio",
    "planejamento",
  ];

  return (
    <aside
      aria-label="Navegação principal"
      className={`h-screen sticky top-0 shrink-0 bg-[#08080b]/95 backdrop-blur-2xl border-r border-white/[0.08] flex flex-col justify-between transition-[width] duration-200 z-30 select-none ${
        isCollapsed ? "w-[74px]" : "w-[244px]"
      }`}
    >
      {/* Brand + Collapse Toggle */}
      <div className="flex flex-col min-h-0 flex-1">
        <div
          className={`h-16 px-4 border-b border-white/[0.06] flex items-center shrink-0 ${
            isCollapsed ? "justify-center" : "justify-between"
          }`}
        >
          <button
            type="button"
            onClick={() => onSelectSection("overview")}
            className="flex items-center gap-2.5 cursor-pointer group min-w-0"
            title="Cofrinho — Visão Geral"
          >
            <div className="w-9 h-9 rounded-xl bg-[#ccff00]/15 border border-[#ccff00]/40 flex items-center justify-center shrink-0 shadow-[0_0_20px_rgba(204,255,0,0.16)] group-hover:scale-105 transition-transform">
              <PiggyBank className="w-5 h-5 text-[#ccff00]" />
            </div>
            {!isCollapsed && (
              <div className="flex flex-col text-left min-w-0">
                <span className="text-sm font-extrabold tracking-tight text-white leading-none">
                  Cofrinho
                </span>
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[#ccff00]/85 mt-1">
                  Desktop Studio
                </span>
              </div>
            )}
          </button>

          {!isCollapsed && (
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label="Recolher barra lateral"
              title="Recolher barra lateral"
              className="w-7 h-7 rounded-lg hover:bg-white/[0.08] flex items-center justify-center text-zinc-400 hover:text-white cursor-pointer transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Navigation Groups */}
        <nav className="flex-1 overflow-y-auto px-2.5 py-4 space-y-5">
          {groups.map((group) => {
            const items = DESKTOP_SECTIONS.filter((s) => s.group === group);
            return (
              <div key={group} className="space-y-1">
                {!isCollapsed && (
                  <div className="px-2.5 pb-1 text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                    {GROUP_TITLES[group]}
                  </div>
                )}
                {items.map((item) => {
                  const Icon = SECTION_ICONS[item.id];
                  const isActive = activeSection === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onSelectSection(item.id)}
                      title={
                        isCollapsed
                          ? `${item.label}${item.shortcut ? ` (${item.shortcut})` : ""}`
                          : undefined
                      }
                      className={`w-full flex items-center gap-3 rounded-xl transition-all cursor-pointer ${
                        isCollapsed ? "justify-center px-0 py-2.5" : "px-3 py-2"
                      } ${
                        isActive
                          ? "bg-[#ccff00]/14 text-[#ccff00] border border-[#ccff00]/30 shadow-[0_0_16px_rgba(204,255,0,0.08)]"
                          : "text-zinc-400 hover:text-white hover:bg-white/[0.05] border border-transparent"
                      }`}
                    >
                      <Icon
                        className={`w-[18px] h-[18px] shrink-0 ${
                          isActive ? "text-[#ccff00]" : "text-zinc-400"
                        }`}
                      />
                      {!isCollapsed && (
                        <>
                          <span className="text-[13px] font-semibold truncate flex-1 text-left">
                            {item.label}
                          </span>
                          {item.shortcut && (
                            <kbd className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/[0.05] border border-white/[0.08] text-zinc-500">
                              {item.shortcut}
                            </kbd>
                          )}
                        </>
                      )}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </nav>
      </div>

      {/* Footer: Alerts, Settings, Profile, Expand */}
      <div className="p-2.5 border-t border-white/[0.06] space-y-1.5 shrink-0">
        {isCollapsed && (
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label="Expandir barra lateral"
            title="Expandir barra lateral"
            className="w-full py-2 rounded-xl hover:bg-white/[0.06] flex items-center justify-center text-zinc-400 hover:text-white cursor-pointer transition-colors"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        )}

        <button
          type="button"
          data-alerts-trigger="true"
          onClick={onOpenAlerts}
          title={isCollapsed ? `Alertas preditivos (${alertsCount})` : undefined}
          className={`w-full flex items-center gap-3 rounded-xl text-zinc-400 hover:text-white hover:bg-white/[0.05] transition-colors cursor-pointer ${
            isCollapsed ? "justify-center py-2.5" : "px-3 py-2"
          }`}
        >
          <div className="relative shrink-0">
            <Bell className="w-[18px] h-[18px]" />
            {alertsCount > 0 && (
              <span className="absolute -top-1.5 -right-1.5 min-w-[15px] h-[15px] px-1 rounded-full bg-[#ccff00] text-black text-[9px] font-black flex items-center justify-center">
                {alertsCount > 9 ? "9+" : alertsCount}
              </span>
            )}
          </div>
          {!isCollapsed && (
            <>
              <span className="text-[13px] font-medium flex-1 text-left">
                Alertas Preditivos
              </span>
              {alertsCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-[#ccff00]/15 text-[#ccff00] text-[10px] font-bold tabular-nums">
                  {alertsCount}
                </span>
              )}
            </>
          )}
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          title={isCollapsed ? "Configurações e Segurança" : undefined}
          className={`w-full flex items-center gap-3 rounded-xl transition-all cursor-pointer ${
            isCollapsed ? "justify-center py-2.5" : "px-3 py-2"
          } ${
            activeSection === "configuracoes"
              ? "bg-[#ccff00]/14 text-[#ccff00] border border-[#ccff00]/30 shadow-[0_0_16px_rgba(204,255,0,0.08)]"
              : "text-zinc-400 hover:text-white hover:bg-white/[0.05] border border-transparent"
          }`}
        >
          <Settings
            className={`w-[18px] h-[18px] shrink-0 ${
              activeSection === "configuracoes" ? "text-[#ccff00]" : "text-zinc-400"
            }`}
          />
          {!isCollapsed && (
            <span className="text-[13px] font-semibold flex-1 text-left">
              Configurações
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          className={`w-full flex items-center gap-2.5 rounded-xl bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.06] transition-colors cursor-pointer ${
            isCollapsed ? "justify-center p-1.5" : "p-2"
          }`}
          title={userName}
        >
          <div className="w-8 h-8 rounded-full overflow-hidden border border-white/15 shrink-0 bg-gradient-to-tr from-indigo-900 via-purple-700 to-pink-500 flex items-center justify-center text-xs font-bold text-white">
            {userAvatarUrl && !avatarError ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={userAvatarUrl}
                alt={userName}
                onError={() => setAvatarError(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              "🐺"
            )}
          </div>
          {!isCollapsed && (
            <div className="min-w-0 flex-1 text-left">
              <div className="text-xs font-bold text-white truncate">{userName}</div>
              <div className="text-[10px] text-emerald-400 flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                Conta conectada
              </div>
            </div>
          )}
        </button>
      </div>
    </aside>
  );
}
