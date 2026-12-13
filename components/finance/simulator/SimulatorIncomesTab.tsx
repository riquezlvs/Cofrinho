"use client";

import React, { useMemo, useState } from "react";
import {
  AlertCircle,
  Calendar,
  ChevronDown,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  TrendingUp,
  X,
} from "lucide-react";
import {
  ExpectedIncome,
  ExpectedIncomeCategory,
  ExpectedIncomeRecurrence,
} from "@/types/finance";
import { Portal } from "@/components/ui/Portal";
import {
  createExpectedIncomeAction,
  deleteExpectedIncomeAction,
  updateExpectedIncomeAction,
} from "@/app/actions/incomes";
import {
  EXPECTED_INCOME_CATEGORY_META,
  EXPECTED_INCOME_PRESETS,
  ExpectedIncomePreset,
  MONTH_NAMES_PT,
  formatExpectedIncomeRecurrence,
  getExpectedIncomeForMonth,
} from "@/lib/expectedIncomes";

interface SimulatorIncomesTabProps {
  expectedIncomes: ExpectedIncome[];
  onIncomesChange: (nextIncomes: ExpectedIncome[]) => void;
  isPrivacyHidden: boolean;
}

function formatCurrency(val: number): string {
  return val.toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function getCurrentMonthKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

export function SimulatorIncomesTab({
  expectedIncomes,
  onIncomesChange,
  isPrivacyHidden,
}: SimulatorIncomesTabProps) {
  const [editingIncome, setEditingIncome] = useState<ExpectedIncome | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<ExpectedIncomeCategory>("salary");
  const [centsAmount, setCentsAmount] = useState<number>(0);
  const [recurrence, setRecurrence] = useState<ExpectedIncomeRecurrence>("monthly");
  const [dayOfMonth, setDayOfMonth] = useState("5");
  const [targetMonth, setTargetMonth] = useState(() => getCurrentMonthKey());
  const [monthOfYear, setMonthOfYear] = useState("12");
  const [notes, setNotes] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const currentMonthKey = useMemo(() => getCurrentMonthKey(), []);
  const thisMonthSummary = useMemo(
    () => getExpectedIncomeForMonth(expectedIncomes, currentMonthKey),
    [expectedIncomes, currentMonthKey]
  );

  const monthlyRecurringTotal = useMemo(
    () =>
      expectedIncomes
        .filter((i) => i.isActive && i.recurrence === "monthly")
        .reduce((sum, i) => sum + Number(i.amount || 0), 0),
    [expectedIncomes]
  );

  const formattedInputAmount = useMemo(() => {
    return `R$ ${(centsAmount / 100).toLocaleString("pt-BR", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  }, [centsAmount]);

  const handleAmountInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const digits = e.target.value.replace(/\D/g, "");
    const num = parseInt(digits || "0", 10);
    if (!isNaN(num) && num <= 999999999) {
      setCentsAmount(num);
    }
  };

  const openNewForm = () => {
    setEditingIncome(null);
    setTitle("");
    setCategory("salary");
    setCentsAmount(0);
    setRecurrence("monthly");
    setDayOfMonth("5");
    setTargetMonth(getCurrentMonthKey());
    setMonthOfYear("12");
    setNotes("");
    setErrorMsg(null);
    setIsFormOpen(true);
  };

  const applyPreset = (preset: ExpectedIncomePreset, openModal = true) => {
    setEditingIncome(null);
    setTitle(preset.title);
    setCategory(preset.category);
    setRecurrence(preset.recurrence);
    setDayOfMonth(String(preset.dayOfMonth));
    if (preset.monthOfYear) setMonthOfYear(String(preset.monthOfYear));
    if (preset.recurrence === "once") setTargetMonth(getCurrentMonthKey());
    setErrorMsg(null);
    if (openModal) {
      setCentsAmount(0);
      setNotes("");
      setIsFormOpen(true);
    }
  };

  const openEditForm = (income: ExpectedIncome) => {
    setEditingIncome(income);
    setTitle(income.title);
    setCategory(income.category);
    setCentsAmount(Math.round(Number(income.amount || 0) * 100));
    setRecurrence(income.recurrence);
    setDayOfMonth(String(income.dayOfMonth || 5));
    setTargetMonth(income.targetMonth || getCurrentMonthKey());
    setMonthOfYear(String(income.monthOfYear || 12));
    setNotes(income.notes || "");
    setErrorMsg(null);
    setIsFormOpen(true);
  };

  const closeForm = () => {
    setIsFormOpen(false);
    setEditingIncome(null);
    setErrorMsg(null);
  };

  const canSubmit = centsAmount > 0 && title.trim().length > 0 && !isSaving;

  const handleSaveIncome = async () => {
    setErrorMsg(null);
    const parsedAmount = Number((centsAmount / 100).toFixed(2));
    if (!title.trim()) {
      setErrorMsg("Informe a descrição da renda (ex.: Salário, Freelance).");
      return;
    }
    if (parsedAmount <= 0) {
      setErrorMsg("Informe um valor maior que R$ 0,00.");
      return;
    }

    const safeDay = Math.max(1, Math.min(31, parseInt(dayOfMonth, 10) || 5));
    const safeMonthOfYear = Math.max(1, Math.min(12, parseInt(monthOfYear, 10) || 12));

    setIsSaving(true);
    try {
      const payload = {
        title: title.trim(),
        category,
        amount: parsedAmount,
        recurrence,
        dayOfMonth: safeDay,
        targetMonth: recurrence === "once" ? targetMonth : null,
        monthOfYear: recurrence === "yearly" ? safeMonthOfYear : null,
        isActive: editingIncome ? editingIncome.isActive : true,
        notes: notes.trim() || null,
      };

      if (editingIncome) {
        const res = await updateExpectedIncomeAction(editingIncome.id, payload);
        if (!res.success || !res.data) {
          setErrorMsg(res.error || "Não foi possível atualizar a renda prevista.");
          return;
        }
        onIncomesChange(
          expectedIncomes.map((i) => (i.id === editingIncome.id ? res.data! : i))
        );
      } else {
        const res = await createExpectedIncomeAction(payload);
        if (!res.success || !res.data) {
          setErrorMsg(res.error || "Não foi possível cadastrar a renda prevista.");
          return;
        }
        onIncomesChange([...expectedIncomes, res.data]);
      }

      closeForm();
    } catch (err) {
      console.error("Erro ao salvar renda prevista:", err);
      setErrorMsg("Erro inesperado ao salvar renda prevista.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleActive = async (income: ExpectedIncome) => {
    if (busyId) return;
    setBusyId(income.id);
    setErrorMsg(null);
    try {
      const res = await updateExpectedIncomeAction(income.id, {
        isActive: !income.isActive,
      });
      if (!res.success || !res.data) {
        setErrorMsg(res.error || "Não foi possível alterar o status da renda.");
        return;
      }
      onIncomesChange(expectedIncomes.map((i) => (i.id === income.id ? res.data! : i)));
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (incomeId: string) => {
    if (busyId) return;
    setBusyId(incomeId);
    setErrorMsg(null);
    try {
      const res = await deleteExpectedIncomeAction(incomeId);
      if (!res.success) {
        setErrorMsg(res.error || "Não foi possível excluir a renda.");
        return;
      }
      onIncomesChange(expectedIncomes.filter((i) => i.id !== incomeId));
    } finally {
      setBusyId(null);
    }
  };

  const selectedCatMeta =
    EXPECTED_INCOME_CATEGORY_META[category] || EXPECTED_INCOME_CATEGORY_META.other;

  return (
    <div className="flex flex-col divide-y divide-zinc-900">
      {/* Resumo de Rendas Previstas */}
      <div className="py-4 flex flex-col gap-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="text-xs font-medium text-zinc-400">
              Renda prevista neste mês
            </span>
            <p
              className={`text-3xl font-extrabold text-white tracking-tight tabular-nums mt-0.5 ${
                isPrivacyHidden ? "balance-blur" : ""
              }`}
            >
              R$ {formatCurrency(thisMonthSummary.total)}
            </p>
            <p className="text-xs text-zinc-500 mt-1">
              Base mensal recorrente: R$ {formatCurrency(monthlyRecurringTotal)}/mês
            </p>
          </div>

          <button
            type="button"
            onClick={openNewForm}
            className="px-4 py-2 rounded-full bg-[#ccff00] hover:bg-[#b8e600] text-black text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors"
          >
            <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>Nova renda</span>
          </button>
        </div>

        <p className="text-[11px] text-zinc-500 leading-relaxed">
          Reflete automaticamente no Saldo Livre, Fluxo de Caixa, Alertas, Wrapped e Projeções — sem duplicar entradas já recebidas.
        </p>

        {/* Presets Rápidos */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-1">
          {EXPECTED_INCOME_PRESETS.map((preset) => (
            <button
              key={preset.title}
              type="button"
              onClick={() => applyPreset(preset, true)}
              className="px-3 py-1.5 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-[11px] font-semibold text-zinc-200 shrink-0 cursor-pointer transition-colors"
            >
              + {preset.title}
            </button>
          ))}
        </div>
      </div>

      {errorMsg && !isFormOpen && (
        <div className="py-3 flex items-center gap-2 text-rose-400 text-xs font-semibold">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Lista de Rendas Cadastradas */}
      {expectedIncomes.length === 0 ? (
        <div className="py-12 text-center flex flex-col items-center gap-2.5">
          <TrendingUp className="w-6 h-6 text-zinc-600" />
          <p className="text-sm font-semibold text-white">Nenhuma renda prevista cadastrada</p>
          <p className="text-xs text-zinc-500 max-w-[270px]">
            Adicione seu salário, adiantamento, 13º ou dinheiro adicional para que o app inteiro projete sua sobra real.
          </p>
          <button
            type="button"
            onClick={openNewForm}
            className="mt-1 px-5 py-2.5 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>Adicionar renda</span>
          </button>
        </div>
      ) : (
        <ul className="divide-y divide-zinc-900">
          {expectedIncomes.map((inc) => {
            const meta =
              EXPECTED_INCOME_CATEGORY_META[inc.category] || EXPECTED_INCOME_CATEGORY_META.other;
            const isBusy = busyId === inc.id;
            return (
              <li
                key={inc.id}
                className={`py-4 flex items-center justify-between gap-3 transition-opacity ${
                  inc.isActive ? "opacity-100" : "opacity-45"
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-semibold text-white truncate">{inc.title}</span>
                    <span className="text-[11px] font-medium text-zinc-500">• {meta.label}</span>
                  </div>
                  <div className="flex items-center gap-1.5 mt-1 text-xs text-zinc-500">
                    <Calendar className="w-3 h-3 shrink-0" />
                    <span>{formatExpectedIncomeRecurrence(inc)}</span>
                  </div>
                </div>

                <div className="flex flex-col items-end gap-1.5 shrink-0">
                  <span
                    className={`text-sm font-bold text-white tabular-nums ${
                      isPrivacyHidden ? "balance-blur" : ""
                    }`}
                  >
                    R$ {formatCurrency(inc.amount)}
                  </span>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleToggleActive(inc)}
                      className={`px-2.5 py-1 rounded-full text-[10px] font-semibold border cursor-pointer transition-colors ${
                        inc.isActive
                          ? "bg-zinc-900 border-white/15 text-zinc-200"
                          : "bg-zinc-950 border-zinc-800 text-zinc-500"
                      }`}
                    >
                      {inc.isActive ? "Ativa" : "Pausada"}
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => openEditForm(inc)}
                      aria-label="Editar renda"
                      className="w-7 h-7 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-white/10 flex items-center justify-center text-zinc-300 hover:text-white cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleDelete(inc.id)}
                      aria-label="Excluir renda"
                      className="w-7 h-7 rounded-full bg-zinc-900 hover:bg-rose-950 border border-white/10 flex items-center justify-center text-zinc-400 hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* TELA DE NOVA / EDITAR RENDA PREVISTA (Idêntica à tela de Nova Transação) */}
      {isFormOpen && (
        <Portal>
          <div className="fixed inset-0 z-[130] bg-black/80 backdrop-blur-sm flex justify-center overflow-hidden select-none">
            <div className="w-full max-w-full sm:max-w-[460px] h-[100dvh] max-h-[100dvh] bg-black text-white flex flex-col animate-in slide-in-from-bottom duration-300 overflow-hidden sm:border-x sm:border-white/10 sm:shadow-2xl relative">
              {/* Header fixo no topo */}
              <div className="shrink-0 px-5 sm:px-6 pt-[max(1rem,env(safe-area-inset-top))] pb-3 border-b border-white/[0.08] relative flex items-center justify-center bg-black z-10">
                <h2 className="text-base sm:text-[17px] font-bold text-white tracking-tight">
                  {editingIncome ? "Editar renda prevista" : "Nova renda prevista"}
                </h2>
                <button
                  type="button"
                  onClick={closeForm}
                  aria-label="Fechar"
                  className="absolute right-5 sm:right-6 w-9 h-9 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-white/10 flex items-center justify-center text-zinc-300 hover:text-white active:scale-95 transition cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Corpo do formulário com scroll suave */}
              <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-4 flex flex-col gap-4 no-scrollbar">
                {/* Segmented Pill: Mensal | Anual | Pontual */}
                <div className="w-full bg-[#141418] p-1 rounded-full flex items-center border border-white/[0.08]">
                  {(
                    [
                      { value: "monthly", label: "Mensal" },
                      { value: "yearly", label: "Anual" },
                      { value: "once", label: "Pontual" },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setRecurrence(opt.value)}
                      className={`flex-1 py-2.5 rounded-full text-xs sm:text-sm font-semibold flex items-center justify-center transition-all cursor-pointer ${
                        recurrence === opt.value
                          ? "bg-[#25252c] text-white shadow-md border border-white/10"
                          : "text-zinc-500 hover:text-zinc-300"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {/* Valor Grande: R$ 0,00 */}
                <div className="py-2">
                  <div className="relative flex items-center">
                    <input
                      type="text"
                      inputMode="numeric"
                      value={formattedInputAmount}
                      onChange={handleAmountInputChange}
                      placeholder="R$ 0,00"
                      autoFocus
                      className="w-full text-4xl sm:text-[46px] font-black text-white bg-transparent tracking-tight focus:outline-none font-mono py-1 select-all"
                    />
                  </div>
                  <div className="w-full border-b border-white/[0.08] mt-3" />
                </div>

                {/* Atalhos rápidos dentro do modal */}
                {!editingIncome && (
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                    {EXPECTED_INCOME_PRESETS.map((preset) => (
                      <button
                        key={preset.title}
                        type="button"
                        onClick={() => applyPreset(preset, false)}
                        className="px-3 py-1.5 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-[11px] font-semibold text-zinc-300 shrink-0 cursor-pointer transition-colors"
                      >
                        {preset.title}
                      </button>
                    ))}
                  </div>
                )}

                {/* Linhas de Campos (igual Nova Transação) */}
                <div className="flex flex-col divide-y divide-white/[0.06] text-sm">
                  {/* Descrição */}
                  <div className="py-3.5 flex items-center justify-between gap-4">
                    <span className="text-zinc-400 font-normal shrink-0">Descrição</span>
                    <input
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="Ex: Salário CLT, Freelance..."
                      className="w-full text-right bg-transparent text-white placeholder-zinc-600 focus:outline-none font-medium"
                    />
                  </div>

                  {/* Categoria */}
                  <div className="py-3.5 flex items-center justify-between gap-4 relative">
                    <span className="text-zinc-400 font-normal shrink-0">Categoria</span>
                    <div className="flex items-center gap-2 text-zinc-200 relative">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: selectedCatMeta.color }}
                      />
                      <select
                        value={category}
                        onChange={(e) => setCategory(e.target.value as ExpectedIncomeCategory)}
                        className="appearance-none bg-transparent text-right font-medium pr-5 focus:outline-none cursor-pointer text-white"
                      >
                        {Object.entries(EXPECTED_INCOME_CATEGORY_META).map(([key, meta]) => (
                          <option key={key} value={key} className="bg-[#1c1c22]">
                            {meta.label}
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="w-4 h-4 text-zinc-500 pointer-events-none absolute right-0" />
                    </div>
                  </div>

                  {/* Dia do recebimento */}
                  <div className="py-3.5 flex items-center justify-between gap-4 relative">
                    <span className="text-zinc-400 font-normal shrink-0">Dia previsto</span>
                    <div className="flex items-center gap-1.5 text-zinc-200 relative">
                      <select
                        value={dayOfMonth}
                        onChange={(e) => setDayOfMonth(e.target.value)}
                        className="appearance-none bg-transparent text-right font-medium pr-5 focus:outline-none cursor-pointer text-white"
                      >
                        {Array.from({ length: 31 }, (_, i) => String(i + 1)).map((d) => (
                          <option key={d} value={d} className="bg-[#1c1c22]">
                            Dia {d}
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="w-4 h-4 text-zinc-500 pointer-events-none absolute right-0" />
                    </div>
                  </div>

                  {/* Mês alvo (quando Pontual) */}
                  {recurrence === "once" && (
                    <div className="py-3.5 flex items-center justify-between gap-4 relative">
                      <span className="text-zinc-400 font-normal shrink-0">Mês previsto</span>
                      <div className="flex items-center gap-1.5 text-zinc-200 hover:text-white cursor-pointer relative">
                        <span className="font-medium text-sm">
                          {targetMonth && /^\d{4}-\d{2}$/.test(targetMonth)
                            ? `${MONTH_NAMES_PT[parseInt(targetMonth.slice(5, 7), 10) - 1] || ""} ${targetMonth.slice(0, 4)}`
                            : "Selecionar mês"}
                        </span>
                        <ChevronDown className="w-4 h-4 text-zinc-500" />
                        <input
                          type="month"
                          value={targetMonth}
                          onChange={(e) => setTargetMonth(e.target.value)}
                          className="absolute inset-0 opacity-0 cursor-pointer w-full"
                        />
                      </div>
                    </div>
                  )}

                  {/* Mês do ano (quando Anual) */}
                  {recurrence === "yearly" && (
                    <div className="py-3.5 flex items-center justify-between gap-4 relative">
                      <span className="text-zinc-400 font-normal shrink-0">Mês do ano</span>
                      <div className="flex items-center gap-1.5 text-zinc-200 relative">
                        <select
                          value={monthOfYear}
                          onChange={(e) => setMonthOfYear(e.target.value)}
                          className="appearance-none bg-transparent text-right font-medium pr-5 focus:outline-none cursor-pointer text-white"
                        >
                          {MONTH_NAMES_PT.map((mName, idx) => (
                            <option key={mName} value={idx + 1} className="bg-[#1c1c22]">
                              {mName}
                            </option>
                          ))}
                        </select>
                        <ChevronDown className="w-4 h-4 text-zinc-500 pointer-events-none absolute right-0" />
                      </div>
                    </div>
                  )}

                  {/* Observação */}
                  <div className="py-3.5 flex items-center justify-between gap-4">
                    <span className="text-zinc-400 font-normal shrink-0">Observação</span>
                    <input
                      type="text"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Opcional"
                      className="w-full text-right bg-transparent text-white placeholder-zinc-600 focus:outline-none font-medium"
                    />
                  </div>
                </div>

                {errorMsg && (
                  <div className="flex items-center gap-2 text-rose-400 text-xs font-semibold pt-1">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{errorMsg}</span>
                  </div>
                )}
              </div>

              {/* Botão de ação inferior fixo (igual Nova Transação) */}
              <div className="shrink-0 p-4 sm:p-5 pb-[max(1rem,env(safe-area-inset-bottom))] bg-black border-t border-white/[0.08] z-20 shadow-[0_-8px_20px_rgba(0,0,0,0.8)]">
                <button
                  type="button"
                  onClick={() => void handleSaveIncome()}
                  disabled={!canSubmit}
                  className={`w-full py-4 rounded-full font-bold text-base transition-all active:scale-[0.98] flex items-center justify-center gap-2 ${
                    canSubmit
                      ? "bg-[#ccff00] hover:bg-[#b8e600] text-black cursor-pointer shadow-xl"
                      : "bg-[#27272a] text-zinc-500 cursor-not-allowed"
                  }`}
                >
                  {isSaving && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>
                    {isSaving
                      ? "Salvando..."
                      : editingIncome
                      ? "Salvar alterações"
                      : "Adicionar renda"}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </Portal>
      )}
    </div>
  );
}
