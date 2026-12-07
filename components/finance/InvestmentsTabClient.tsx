"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowUpRight,
  Building2,
  Calendar,
  ChevronRight,
  Landmark,
  Loader2,
  PieChart,
  RefreshCw,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { BottomSheetModal } from "@/components/ui/BottomSheetModal";
import { ConnectBankButton } from "@/components/finance/ConnectBankButton";
import { detectBrand } from "@/lib/brands";
import type { OpenFinanceInvestmentItem } from "@/app/api/open-finance/investments/route";

interface InvestmentsTabClientProps {
  isPrivacyHidden: boolean;
}

type InvestmentFilterCategory =
  | "all"
  | "FIXED_INCOME"
  | "MUTUAL_FUND"
  | "EQUITY"
  | "COE"
  | "OTHER";

interface InvestmentsApiResponse {
  configured: boolean;
  connections: Array<{
    id: string;
    institution_name?: string | null;
    status?: string | null;
    last_sync_at?: string | null;
  }>;
  investments: OpenFinanceInvestmentItem[];
  errors?: string[];
  error?: string;
}

const TYPE_LABELS: Record<string, string> = {
  FIXED_INCOME: "Renda Fixa",
  MUTUAL_FUND: "Fundos",
  EQUITY: "Renda Variável",
  ETF: "ETF",
  COE: "COE",
  BANK: "Conta / Cofrinho",
  SECURITY: "Títulos",
  OTHER: "Outros",
};

const SUBTYPE_LABELS: Record<string, string> = {
  CDB: "CDB",
  LCI: "LCI",
  LCA: "LCA",
  LC: "LC",
  CRI: "CRI",
  CRA: "CRA",
  DEBENTURE: "Debênture",
  TESOURO_DIRETO: "Tesouro Direto",
  TREASURY: "Tesouro",
  SAVINGS_ACCOUNT: "Poupança",
  STOCK: "Ação",
  FII: "FII",
  REAL_ESTATE_FUND: "FII",
  BDR: "BDR",
  ETF: "ETF",
  MULTIMARKET_FUND: "Multimercado",
  FIXED_INCOME_FUND: "Fundo Renda Fixa",
  EQUITY_FUND: "Fundo de Ações",
  EXCHANGE_FUND: "Fundo Cambial",
  RETIREMENT: "Previdência",
  CRYPTOCURRENCY: "Cripto",
};

const STATUS_LABELS: Record<string, string> = {
  ACTIVE: "Ativo",
  PENDING: "Pendente",
  TOTAL_WITHDRAWAL: "Resgatado",
};

function formatCurrency(val: number): string {
  return val.toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatDateBr(dateStr?: string | null): string {
  if (!dateStr) return "—";
  const datePart = dateStr.split("T")[0];
  const parts = datePart.split("-");
  if (parts.length !== 3) return dateStr;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function formatPercent(val?: number | null): string | null {
  if (val === undefined || val === null || Number.isNaN(Number(val))) return null;
  return `${Number(val).toLocaleString("pt-BR", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}%`;
}

function getFilterCategory(type: string): InvestmentFilterCategory {
  const upper = (type || "").toUpperCase();
  if (upper === "FIXED_INCOME" || upper === "SECURITY" || upper === "BANK") {
    return "FIXED_INCOME";
  }
  if (upper === "MUTUAL_FUND") return "MUTUAL_FUND";
  if (upper === "EQUITY" || upper === "ETF") return "EQUITY";
  if (upper === "COE") return "COE";
  return "OTHER";
}

function formatTypeBadge(inv: OpenFinanceInvestmentItem): string {
  const typeLabel = TYPE_LABELS[inv.type] || inv.type || "Investimento";
  const subtypeLabel = inv.subtype
    ? SUBTYPE_LABELS[inv.subtype] || inv.subtype.replace(/_/g, " ")
    : null;
  if (subtypeLabel && subtypeLabel.toLowerCase() !== typeLabel.toLowerCase()) {
    return `${typeLabel} • ${subtypeLabel}`;
  }
  return typeLabel;
}

function formatRateSummary(inv: OpenFinanceInvestmentItem): string | null {
  if (inv.rate !== undefined && inv.rate !== null && inv.rateType) {
    return `${inv.rate}% ${inv.rateType}`;
  }
  if (inv.annualRate !== undefined && inv.annualRate !== null) {
    return `${formatPercent(inv.annualRate)} a.a.`;
  }
  if (inv.lastTwelveMonthsRate !== undefined && inv.lastTwelveMonthsRate !== null) {
    return `${formatPercent(inv.lastTwelveMonthsRate)} (12m)`;
  }
  return null;
}

async function fetchInvestmentsPayload(): Promise<InvestmentsApiResponse> {
  const res = await fetch("/api/open-finance/investments", {
    cache: "no-store",
  });
  const json = (await res.json()) as InvestmentsApiResponse;
  if (!res.ok) {
    throw new Error(json.error || "Erro ao carregar investimentos.");
  }
  return json;
}

export function InvestmentsTabClient({
  isPrivacyHidden,
}: InvestmentsTabClientProps) {
  const [data, setData] = useState<InvestmentsApiResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeFilter, setActiveFilter] = useState<InvestmentFilterCategory>("all");
  const [selectedInvestment, setSelectedInvestment] =
    useState<OpenFinanceInvestmentItem | null>(null);

  const loadInvestments = useCallback(async (isManualRefresh = false) => {
    if (isManualRefresh) {
      setIsRefreshing(true);
    } else {
      setIsLoading(true);
    }
    setError(null);
    try {
      const json = await fetchInvestmentsPayload();
      setData(json);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Não foi possível carregar os investimentos do Open Finance."
      );
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let active = true;

    async function loadInitial() {
      try {
        const json = await fetchInvestmentsPayload();
        if (active) {
          setData(json);
          setError(null);
        }
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : "Não foi possível carregar os investimentos do Open Finance."
          );
        }
      } finally {
        if (active) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
      }
    }

    void loadInitial();

    return () => {
      active = false;
    };
  }, []);

  const blurClass = isPrivacyHidden ? "balance-blur" : "";

  const investments = useMemo(() => data?.investments ?? [], [data?.investments]);

  const totalBalance = useMemo(
    () => investments.reduce((acc, inv) => acc + Number(inv.balance || 0), 0),
    [investments]
  );

  const totalProfit = useMemo(() => {
    let hasProfit = false;
    const sum = investments.reduce((acc, inv) => {
      if (typeof inv.amountProfit === "number" && !Number.isNaN(inv.amountProfit)) {
        hasProfit = true;
        return acc + inv.amountProfit;
      }
      return acc;
    }, 0);
    return hasProfit ? sum : null;
  }, [investments]);

  const institutionCount = useMemo(() => {
    const set = new Set(investments.map((inv) => inv.institutionName));
    return set.size;
  }, [investments]);

  const categoryCounts = useMemo(() => {
    const counts: Record<InvestmentFilterCategory, number> = {
      all: investments.length,
      FIXED_INCOME: 0,
      MUTUAL_FUND: 0,
      EQUITY: 0,
      COE: 0,
      OTHER: 0,
    };
    for (const inv of investments) {
      const cat = getFilterCategory(inv.type);
      counts[cat] += 1;
    }
    return counts;
  }, [investments]);

  const filteredInvestments = useMemo(() => {
    if (activeFilter === "all") return investments;
    return investments.filter((inv) => getFilterCategory(inv.type) === activeFilter);
  }, [investments, activeFilter]);

  if (isLoading) {
    return (
      <div className="w-full rounded-[30px] liquid-glass p-8 flex flex-col items-center justify-center gap-3 border border-white/10 shadow-2xl">
        <Loader2 className="w-7 h-7 text-lime-400 animate-spin" />
        <p className="text-xs text-zinc-400">
          Buscando investimentos do Open Finance...
        </p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="w-full rounded-[30px] liquid-glass p-6 flex flex-col items-center text-center gap-3 border border-rose-500/20 shadow-2xl">
        <div className="w-12 h-12 rounded-full bg-rose-500/10 border border-rose-500/20 flex items-center justify-center text-rose-400">
          <AlertCircle className="w-6 h-6" />
        </div>
        <div className="space-y-1">
          <h3 className="text-sm font-bold text-white">
            Erro ao carregar investimentos
          </h3>
          <p className="text-xs text-zinc-400 max-w-[280px]">{error}</p>
        </div>
        <button
          type="button"
          onClick={() => void loadInvestments(true)}
          className="liquid-glass-btn px-4 py-2 rounded-full text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Tentar novamente
        </button>
      </div>
    );
  }

  if (!data?.configured) {
    return (
      <div className="w-full rounded-[30px] liquid-glass p-8 text-center flex flex-col items-center justify-center gap-3 border border-white/10 shadow-2xl">
        <div className="w-14 h-14 rounded-full bg-white/5 border border-white/10 flex items-center justify-center text-zinc-400">
          <Landmark className="w-7 h-7" />
        </div>
        <div className="space-y-1">
          <h3 className="text-base font-bold text-white">
            Open Finance não configurado
          </h3>
          <p className="text-xs text-zinc-400 max-w-[280px] mx-auto">
            Configure as credenciais da Pluggy para importar seus investimentos automaticamente.
          </p>
        </div>
      </div>
    );
  }

  if (!data.connections.length) {
    return (
      <div className="w-full rounded-[30px] liquid-glass p-7 text-center flex flex-col items-center justify-center gap-4 border border-white/10 shadow-2xl">
        <div className="w-14 h-14 rounded-full bg-white/5 border border-white/10 flex items-center justify-center text-lime-400">
          <TrendingUp className="w-7 h-7 stroke-[2]" />
        </div>
        <div className="space-y-1">
          <h3 className="text-base font-bold text-white">
            Conecte seu banco ou corretora
          </h3>
          <p className="text-xs text-zinc-400 max-w-[280px] mx-auto">
            Conecte uma instituição via Open Finance para visualizar todos os seus investimentos aqui.
          </p>
        </div>
        <ConnectBankButton onConnected={() => void loadInvestments(true)} />
      </div>
    );
  }

  const allFilterOptions: Array<{ key: InvestmentFilterCategory; label: string }> = [
    { key: "all", label: `Todos (${categoryCounts.all})` },
    { key: "FIXED_INCOME", label: `Renda Fixa (${categoryCounts.FIXED_INCOME})` },
    { key: "MUTUAL_FUND", label: `Fundos (${categoryCounts.MUTUAL_FUND})` },
    { key: "EQUITY", label: `Renda Variável (${categoryCounts.EQUITY})` },
    { key: "COE", label: `COE (${categoryCounts.COE})` },
    { key: "OTHER", label: `Outros (${categoryCounts.OTHER})` },
  ];
  const filterOptions = allFilterOptions.filter(
    (opt) => opt.key === "all" || categoryCounts[opt.key] > 0
  );

  return (
    <div className="flex flex-col gap-4">
      {/* Card Resumo Patrimônio Investido */}
      <div className="w-full rounded-[30px] liquid-glass p-5 sm:p-6 border border-white/10 shadow-2xl flex flex-col gap-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
              <PieChart className="w-3.5 h-3.5 text-[#ccff00]" />
              Investimentos Open Finance
            </span>
            <p className={`text-3xl font-extrabold tracking-tight text-white tabular-nums mt-1 ${blurClass}`}>
              R$ {formatCurrency(totalBalance)}
            </p>
            <p className="text-xs text-zinc-400 mt-1">
              {investments.length}{" "}
              {investments.length === 1 ? "ativo" : "ativos"} em{" "}
              {institutionCount}{" "}
              {institutionCount === 1 ? "instituição" : "instituições"}
            </p>
          </div>

          <button
            type="button"
            disabled={isRefreshing}
            onClick={() => void loadInvestments(true)}
            aria-label="Atualizar investimentos"
            className="liquid-glass-btn px-3 py-2 rounded-full text-xs font-semibold text-zinc-200 flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${isRefreshing ? "animate-spin" : ""}`}
            />
            Atualizar
          </button>
        </div>

        {totalProfit !== null && (
          <div className="flex items-center justify-between pt-3 border-t border-white/[0.07]">
            <span className="text-xs text-zinc-400">Rendimento acumulado</span>
            <span
              className={`text-sm font-bold tabular-nums flex items-center gap-1 ${
                totalProfit >= 0 ? "text-emerald-400" : "text-rose-400"
              } ${blurClass}`}
            >
              {totalProfit >= 0 ? (
                <TrendingUp className="w-3.5 h-3.5" />
              ) : (
                <TrendingDown className="w-3.5 h-3.5" />
              )}
              {totalProfit >= 0 ? "+" : "-"}R${" "}
              {formatCurrency(Math.abs(totalProfit))}
            </span>
          </div>
        )}
      </div>

      {/* Aviso parcial caso alguma instituição tenha falhado */}
      {data.errors && data.errors.length > 0 && (
        <div className="rounded-2xl bg-amber-500/10 border border-amber-500/20 px-3.5 py-2.5 text-xs text-amber-200 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <div className="flex flex-col gap-0.5">
            {data.errors.map((errMsg, idx) => (
              <span key={idx}>{errMsg}</span>
            ))}
          </div>
        </div>
      )}

      {/* Sem investimentos encontrados nas conexões */}
      {investments.length === 0 ? (
        <div className="w-full rounded-[28px] liquid-glass p-7 text-center flex flex-col items-center gap-3 border border-white/10">
          <div className="w-12 h-12 rounded-full bg-white/5 border border-white/10 flex items-center justify-center text-zinc-400">
            <TrendingUp className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-white">
              Nenhum investimento retornado
            </h3>
            <p className="text-xs text-zinc-400 max-w-[270px] mx-auto">
              Suas instituições conectadas no Open Finance não retornaram ativos de investimento no momento.
            </p>
          </div>
        </div>
      ) : (
        <>
          {/* Filtros por classe de ativo */}
          {filterOptions.length > 2 && (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              {filterOptions.map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setActiveFilter(opt.key)}
                  className={`liquid-glass-pill liquid-glass-interactive px-3 py-1.5 rounded-full text-xs font-semibold shrink-0 cursor-pointer ${
                    activeFilter === opt.key ? "active" : "text-zinc-300"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}

          {/* Lista de todos os investimentos */}
          <div className="flex flex-col gap-2.5">
            {filteredInvestments.map((inv) => {
              const brand = detectBrand(inv.institutionName);
              const rateSummary = formatRateSummary(inv);
              const hasProfit =
                typeof inv.amountProfit === "number" &&
                !Number.isNaN(inv.amountProfit) &&
                inv.amountProfit !== 0;

              return (
                <div
                  key={`${inv.connectionId}-${inv.id}`}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedInvestment(inv)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setSelectedInvestment(inv);
                    }
                  }}
                  className="rounded-2xl liquid-glass-surface-subtle p-4 flex items-center justify-between gap-3 hover:bg-white/[0.06] active:scale-[0.99] transition-all cursor-pointer"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span
                        className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-md bg-white/[0.06] text-zinc-300"
                      >
                        <span
                          className="w-1.5 h-1.5 rounded-full shrink-0"
                          style={{ backgroundColor: brand?.color || "#a3e635" }}
                        />
                        {inv.institutionName}
                      </span>
                      <span className="text-[10px] font-medium px-2 py-0.5 rounded-md bg-lime-400/10 text-lime-300">
                        {formatTypeBadge(inv)}
                      </span>
                      {inv.status && inv.status !== "ACTIVE" && (
                        <span className="text-[10px] font-medium px-2 py-0.5 rounded-md bg-zinc-500/20 text-zinc-300">
                          {STATUS_LABELS[inv.status] || inv.status}
                        </span>
                      )}
                    </div>

                    <p className="text-sm font-bold text-white truncate mt-1.5">
                      {inv.name}
                      {inv.code ? (
                        <span className="ml-1.5 text-xs font-semibold text-zinc-400">
                          ({inv.code})
                        </span>
                      ) : null}
                    </p>

                    <div className="flex items-center gap-2 flex-wrap text-[11px] text-zinc-400 mt-0.5">
                      {rateSummary && (
                        <span className="text-sky-300 font-medium flex items-center gap-0.5">
                          <ArrowUpRight className="w-3 h-3" />
                          {rateSummary}
                        </span>
                      )}
                      {inv.dueDate && (
                        <span className="flex items-center gap-1">
                          <Calendar className="w-3 h-3" />
                          Venc: {formatDateBr(inv.dueDate)}
                        </span>
                      )}
                      {typeof inv.quantity === "number" && inv.quantity > 0 && (
                        <span>
                          Qtd:{" "}
                          {inv.quantity.toLocaleString("pt-BR", {
                            maximumFractionDigits: 4,
                          })}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <div className="text-right">
                      <p className={`text-sm font-extrabold text-white tabular-nums ${blurClass}`}>
                        R$ {formatCurrency(Number(inv.balance || 0))}
                      </p>
                      {hasProfit && (
                        <p
                          className={`text-[11px] font-semibold tabular-nums ${
                            (inv.amountProfit ?? 0) >= 0
                              ? "text-emerald-400"
                              : "text-rose-400"
                          } ${blurClass}`}
                        >
                          {(inv.amountProfit ?? 0) >= 0 ? "+" : "-"}R${" "}
                          {formatCurrency(Math.abs(inv.amountProfit ?? 0))}
                        </p>
                      )}
                    </div>
                    <ChevronRight className="w-4 h-4 text-zinc-500" />
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* Modal de detalhes do investimento */}
      <BottomSheetModal
        isOpen={Boolean(selectedInvestment)}
        onClose={() => setSelectedInvestment(null)}
        title={selectedInvestment?.name || "Detalhes do Investimento"}
        subtitle={
          selectedInvestment
            ? `${selectedInvestment.institutionName} • ${formatTypeBadge(selectedInvestment)}`
            : undefined
        }
      >
        {selectedInvestment && (
          <div className="flex flex-col gap-3">
            <div className="rounded-2xl liquid-glass-surface-subtle p-4 flex items-center justify-between">
              <div>
                <p className="text-[11px] uppercase tracking-wider text-zinc-400 font-semibold">
                  Saldo atual
                </p>
                <p className={`text-2xl font-extrabold text-white tabular-nums mt-0.5 ${blurClass}`}>
                  R$ {formatCurrency(Number(selectedInvestment.balance || 0))}
                </p>
              </div>
              {typeof selectedInvestment.amountProfit === "number" && (
                <div className="text-right">
                  <p className="text-[11px] uppercase tracking-wider text-zinc-400 font-semibold">
                    Rendimento
                  </p>
                  <p
                    className={`text-base font-bold tabular-nums mt-0.5 ${
                      selectedInvestment.amountProfit >= 0
                        ? "text-emerald-400"
                        : "text-rose-400"
                    } ${blurClass}`}
                  >
                    {selectedInvestment.amountProfit >= 0 ? "+" : "-"}R${" "}
                    {formatCurrency(Math.abs(selectedInvestment.amountProfit))}
                  </p>
                </div>
              )}
            </div>

            <div className="rounded-2xl liquid-glass-surface-subtle p-4 grid grid-cols-2 gap-3 text-xs">
              <div>
                <p className="text-zinc-400">Instituição</p>
                <p className="font-semibold text-white mt-0.5 flex items-center gap-1">
                  <Building2 className="w-3.5 h-3.5 text-zinc-400" />
                  {selectedInvestment.institutionName}
                </p>
              </div>
              <div>
                <p className="text-zinc-400">Status</p>
                <p className="font-semibold text-white mt-0.5">
                  {selectedInvestment.status
                    ? STATUS_LABELS[selectedInvestment.status] ||
                      selectedInvestment.status
                    : "Ativo"}
                </p>
              </div>
              {selectedInvestment.code && (
                <div>
                  <p className="text-zinc-400">Código / Ticker</p>
                  <p className="font-semibold text-white mt-0.5">
                    {selectedInvestment.code}
                  </p>
                </div>
              )}
              {selectedInvestment.isin && (
                <div>
                  <p className="text-zinc-400">ISIN</p>
                  <p className="font-semibold text-white mt-0.5">
                    {selectedInvestment.isin}
                  </p>
                </div>
              )}
              {typeof selectedInvestment.amountOriginal === "number" && (
                <div>
                  <p className="text-zinc-400">Valor aplicado</p>
                  <p className={`font-semibold text-white tabular-nums mt-0.5 ${blurClass}`}>
                    R$ {formatCurrency(selectedInvestment.amountOriginal)}
                  </p>
                </div>
              )}
              {typeof selectedInvestment.amountWithdrawal === "number" && (
                <div>
                  <p className="text-zinc-400">Valor líquido p/ resgate</p>
                  <p className={`font-semibold text-white tabular-nums mt-0.5 ${blurClass}`}>
                    R$ {formatCurrency(selectedInvestment.amountWithdrawal)}
                  </p>
                </div>
              )}
              {typeof selectedInvestment.quantity === "number" && (
                <div>
                  <p className="text-zinc-400">Quantidade</p>
                  <p className="font-semibold text-white tabular-nums mt-0.5">
                    {selectedInvestment.quantity.toLocaleString("pt-BR", {
                      maximumFractionDigits: 6,
                    })}
                  </p>
                </div>
              )}
              {typeof selectedInvestment.value === "number" && (
                <div>
                  <p className="text-zinc-400">Valor unitário</p>
                  <p className={`font-semibold text-white tabular-nums mt-0.5 ${blurClass}`}>
                    R$ {formatCurrency(selectedInvestment.value)}
                  </p>
                </div>
              )}
              {formatRateSummary(selectedInvestment) && (
                <div>
                  <p className="text-zinc-400">Rentabilidade / Taxa</p>
                  <p className="font-semibold text-sky-300 mt-0.5">
                    {formatRateSummary(selectedInvestment)}
                  </p>
                </div>
              )}
              {selectedInvestment.issuer && (
                <div>
                  <p className="text-zinc-400">Emissor</p>
                  <p className="font-semibold text-white mt-0.5">
                    {selectedInvestment.issuer}
                  </p>
                </div>
              )}
              {selectedInvestment.issueDate && (
                <div>
                  <p className="text-zinc-400">Data de aplicação</p>
                  <p className="font-semibold text-white mt-0.5">
                    {formatDateBr(selectedInvestment.issueDate)}
                  </p>
                </div>
              )}
              {selectedInvestment.dueDate && (
                <div>
                  <p className="text-zinc-400">Vencimento</p>
                  <p className="font-semibold text-white mt-0.5">
                    {formatDateBr(selectedInvestment.dueDate)}
                  </p>
                </div>
              )}
              {typeof selectedInvestment.taxes === "number" &&
                selectedInvestment.taxes > 0 && (
                  <div>
                    <p className="text-zinc-400">IR estimado</p>
                    <p className={`font-semibold text-zinc-200 tabular-nums mt-0.5 ${blurClass}`}>
                      R$ {formatCurrency(selectedInvestment.taxes)}
                    </p>
                  </div>
                )}
              {typeof selectedInvestment.taxes2 === "number" &&
                selectedInvestment.taxes2 > 0 && (
                  <div>
                    <p className="text-zinc-400">IOF estimado</p>
                    <p className={`font-semibold text-zinc-200 tabular-nums mt-0.5 ${blurClass}`}>
                      R$ {formatCurrency(selectedInvestment.taxes2)}
                    </p>
                  </div>
                )}
            </div>
          </div>
        )}
      </BottomSheetModal>
    </div>
  );
}
