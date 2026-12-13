"use client";

import React, { useState } from "react";
import {
  AlertCircle,
  Banknote,
  Calendar,
  CalendarClock,
  Check,
  ChevronLeft,
  ChevronRight,
  Palette,
  User,
  X,
} from "lucide-react";
import { CreditCardSummary } from "@/types/finance";
import { CreditCardVisual } from "@/components/finance/CreditCardVisual";
import {
  BANK_PRESETS,
  BankPreset,
  COLOR_PALETTE,
  LIMIT_PRESETS,
  formatCardLimitDisplay,
  formatCardLimitInput,
  parseCardLimitInput,
} from "@/lib/cards";

export interface CardFormPayload {
  name: string;
  limit: number;
  closingDay: number;
  dueDay: number;
  color: string;
  isDefault: boolean;
}

type FormFieldStep = "name" | "color" | "limit" | "dueDay" | "closingDay" | "owner";

const STEP_ORDER: FormFieldStep[] = [
  "name",
  "color",
  "limit",
  "dueDay",
  "closingDay",
  "owner",
];

interface CardFormModalProps {
  editingCard: CreditCardSummary | null;
  defaultIsDefault: boolean;
  userName: string;
  isSubmitting: boolean;
  serverError: string;
  onClose: () => void;
  onSubmit: (payload: CardFormPayload) => Promise<void>;
}

export function CardFormModal({
  editingCard,
  defaultIsDefault,
  userName,
  isSubmitting,
  serverError,
  onClose,
  onSubmit,
}: CardFormModalProps) {
  const [formName, setFormName] = useState(editingCard ? editingCard.cardName : "");
  const [formLimit, setFormLimit] = useState(
    editingCard ? formatCardLimitInput(editingCard.limit) : ""
  );
  const [formClosingDay, setFormClosingDay] = useState(
    editingCard ? String(editingCard.closingDay || 24) : ""
  );
  const [formDueDay, setFormDueDay] = useState(
    editingCard ? String(editingCard.dueDay || 1) : ""
  );
  const [formColor, setFormColor] = useState(editingCard?.color || "#ec0000");
  const [formIsDefault, setFormIsDefault] = useState(
    editingCard ? Boolean(editingCard.isDefault) : defaultIsDefault
  );
  const [activeField, setActiveField] = useState<FormFieldStep | null>(null);
  const [validationError, setValidationError] = useState("");

  const displayError = validationError || serverError;
  const parsedLimitNum = parseCardLimitInput(formLimit);
  const hasValidLimit = !isNaN(parsedLimitNum) && parsedLimitNum > 0;
  const formattedLimitText = hasValidLimit
    ? formatCardLimitDisplay(parsedLimitNum)
    : "R$ 10.000";

  const activeStepIndex = activeField ? STEP_ORDER.indexOf(activeField) : STEP_ORDER.length;

  const applyBankPreset = (preset: BankPreset) => {
    setFormName(preset.name);
    setFormColor(preset.color);
  };

  const openField = (field: FormFieldStep) => {
    setValidationError("");
    setActiveField(field);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError("");

    if (!formName.trim()) {
      setValidationError("Informe o nome do cartão ou banco.");
      return;
    }

    const cleanedLimit = parseCardLimitInput(formLimit);
    if (isNaN(cleanedLimit) || cleanedLimit <= 0) {
      setValidationError("Informe um limite válido maior que zero.");
      return;
    }

    const closing = parseInt(formClosingDay, 10);
    if (isNaN(closing) || closing < 1 || closing > 31) {
      setValidationError("O dia de fechamento deve ser entre 1 e 31.");
      return;
    }

    const due = parseInt(formDueDay, 10);
    if (isNaN(due) || due < 1 || due > 31) {
      setValidationError("O dia de vencimento deve ser entre 1 e 31.");
      return;
    }

    await onSubmit({
      name: formName.trim(),
      limit: cleanedLimit,
      closingDay: closing,
      dueDay: due,
      color: formColor,
      isDefault: formIsDefault,
    });
  };

  return (
    <div className="fixed inset-0 z-[110] flex items-end sm:items-center justify-center sm:p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-200">
      <form
        onSubmit={handleSubmit}
        className="w-full sm:max-w-[420px] bg-[#141416] border border-white/[0.08] rounded-t-[32px] sm:rounded-[32px] px-5 pt-5 pb-6 shadow-2xl flex flex-col gap-5 max-h-[94vh] overflow-y-auto no-scrollbar relative"
      >
        {/* TOP BAR */}
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 rounded-full bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.08] flex items-center justify-center text-white transition-colors cursor-pointer"
            aria-label="Fechar"
          >
            <X className="w-4 h-4 stroke-[2.2]" />
          </button>

          <h3 className="text-base font-bold text-white tracking-tight">
            {editingCard ? "Editar cartão" : "Novo cartão"}
          </h3>

          <div className="w-10 h-10" aria-hidden="true" />
        </div>

        {/* LIVE PREVIEW DO CARTÃO */}
        <div className="w-full flex justify-center">
          <CreditCardVisual
            name={formName.trim() || "Nome do cartão"}
            limitText={formattedLimitText}
            closingDay={formClosingDay || "30"}
            dueDay={formDueDay || "6"}
            color={formColor}
            isDefault={formIsDefault}
            isNamePlaceholder={!formName.trim()}
            isLimitPlaceholder={!hasValidLimit}
            isDatesPlaceholder={!formClosingDay && !formDueDay}
            className="max-w-[300px] min-h-[172px]"
          />
        </div>

        {/* INDICADOR DE ETAPAS */}
        <div className="flex items-center gap-1.5 px-1">
          {[0, 1, 2, 3, 4, 5, 6].map((idx) => (
            <span
              key={idx}
              className={`h-1.5 rounded-full transition-all duration-300 ${
                idx === activeStepIndex ? "w-7 bg-white" : "w-1.5 bg-white/25"
              }`}
            />
          ))}
        </div>

        {/* CONTEÚDO: REVISÃO "TUDO CERTO?" OU EDITOR DO CAMPO */}
        {activeField === null ? (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1 px-0.5">
              <h4 className="text-2xl font-bold text-white tracking-tight">Tudo certo?</h4>
              <p className="text-sm text-zinc-400">
                Confira os dados. Toque em um item para mudar.
              </p>
            </div>

            <div className="rounded-[20px] bg-[#1e1e21] border border-white/[0.06] divide-y divide-white/[0.06] overflow-hidden">
              <button
                type="button"
                onClick={() => openField("name")}
                className="w-full px-4 py-3.5 flex items-center justify-between hover:bg-white/[0.04] active:bg-white/[0.07] transition-colors cursor-pointer text-left"
              >
                <div className="flex items-center gap-3.5">
                  <span className="w-5 text-center text-sm font-medium text-zinc-300 tracking-tight">
                    Aa
                  </span>
                  <span className="text-sm font-medium text-white">Nome</span>
                </div>
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`text-sm truncate max-w-[160px] ${
                      formName.trim() ? "text-zinc-300" : "text-zinc-500"
                    }`}
                  >
                    {formName.trim() || "Ex: Santander"}
                  </span>
                  <ChevronRight className="w-4 h-4 text-zinc-500 shrink-0" />
                </div>
              </button>

              <button
                type="button"
                onClick={() => openField("color")}
                className="w-full px-4 py-3.5 flex items-center justify-between hover:bg-white/[0.04] active:bg-white/[0.07] transition-colors cursor-pointer text-left"
              >
                <div className="flex items-center gap-3.5">
                  <Palette className="w-5 h-5 text-zinc-300 stroke-[1.75]" />
                  <span className="text-sm font-medium text-white">Cor</span>
                </div>
                <div className="flex items-center gap-2">
                  <span
                    className="w-5 h-5 rounded-full border border-white/15 shrink-0"
                    style={{ backgroundColor: formColor }}
                  />
                  <ChevronRight className="w-4 h-4 text-zinc-500 shrink-0" />
                </div>
              </button>

              <button
                type="button"
                onClick={() => openField("limit")}
                className="w-full px-4 py-3.5 flex items-center justify-between hover:bg-white/[0.04] active:bg-white/[0.07] transition-colors cursor-pointer text-left"
              >
                <div className="flex items-center gap-3.5">
                  <Banknote className="w-5 h-5 text-zinc-300 stroke-[1.75]" />
                  <span className="text-sm font-medium text-white">Limite</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className={`text-sm ${hasValidLimit ? "text-zinc-300" : "text-zinc-500"}`}>
                    {hasValidLimit ? formattedLimitText : "Ex: R$ 10.000"}
                  </span>
                  <ChevronRight className="w-4 h-4 text-zinc-500 shrink-0" />
                </div>
              </button>

              <button
                type="button"
                onClick={() => openField("dueDay")}
                className="w-full px-4 py-3.5 flex items-center justify-between hover:bg-white/[0.04] active:bg-white/[0.07] transition-colors cursor-pointer text-left"
              >
                <div className="flex items-center gap-3.5">
                  <Calendar className="w-5 h-5 text-zinc-300 stroke-[1.75]" />
                  <span className="text-sm font-medium text-white">Vence dia</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className={`text-sm ${formDueDay ? "text-zinc-300" : "text-zinc-500"}`}>
                    {formDueDay || "Ex: 6"}
                  </span>
                  <ChevronRight className="w-4 h-4 text-zinc-500 shrink-0" />
                </div>
              </button>

              <button
                type="button"
                onClick={() => openField("closingDay")}
                className="w-full px-4 py-3.5 flex items-center justify-between hover:bg-white/[0.04] active:bg-white/[0.07] transition-colors cursor-pointer text-left"
              >
                <div className="flex items-center gap-3.5">
                  <CalendarClock className="w-5 h-5 text-zinc-300 stroke-[1.75]" />
                  <span className="text-sm font-medium text-white">Fecha dia</span>
                </div>
                <div className="flex items-center gap-2">
                  <span
                    className={`text-sm ${formClosingDay ? "text-zinc-300" : "text-zinc-500"}`}
                  >
                    {formClosingDay || "Ex: 30"}
                  </span>
                  <ChevronRight className="w-4 h-4 text-zinc-500 shrink-0" />
                </div>
              </button>

              <button
                type="button"
                onClick={() => openField("owner")}
                className="w-full px-4 py-3.5 flex items-center justify-between hover:bg-white/[0.04] active:bg-white/[0.07] transition-colors cursor-pointer text-left"
              >
                <div className="flex items-center gap-3.5">
                  <User className="w-5 h-5 text-zinc-300 stroke-[1.75]" />
                  <span className="text-sm font-medium text-white">De quem é</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-sm text-zinc-400">
                    {formIsDefault ? "Meu · Padrão" : "Meu"}
                  </span>
                  <ChevronRight className="w-4 h-4 text-zinc-500 shrink-0" />
                </div>
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            {activeField === "name" && (
              <div className="flex flex-col gap-3">
                <div>
                  <h4 className="text-xl font-bold text-white tracking-tight">
                    Qual o nome do cartão?
                  </h4>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    Digite um apelido ou escolha um banco popular.
                  </p>
                </div>
                <input
                  type="text"
                  autoFocus
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="Ex: Nubank, Santander..."
                  className="w-full bg-[#1e1e21] border border-white/10 rounded-2xl px-4 py-3.5 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-white/40 transition-colors"
                />
                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1">
                  {BANK_PRESETS.map((bp) => (
                    <button
                      key={bp.name}
                      type="button"
                      onClick={() => applyBankPreset(bp)}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#1e1e21] border border-white/10 text-xs font-medium text-zinc-200 hover:bg-white/10 shrink-0 cursor-pointer"
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full"
                        style={{ backgroundColor: bp.color }}
                      />
                      <span>{bp.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {activeField === "color" && (
              <div className="flex flex-col gap-3">
                <div>
                  <h4 className="text-xl font-bold text-white tracking-tight">Escolha a cor</h4>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    Personalize o visual do cartão no seu painel.
                  </p>
                </div>
                <div className="grid grid-cols-6 gap-3 p-4 rounded-[20px] bg-[#1e1e21] border border-white/[0.06]">
                  {COLOR_PALETTE.map((col) => (
                    <button
                      key={col}
                      type="button"
                      onClick={() => setFormColor(col)}
                      className={`w-10 h-10 mx-auto rounded-full transition-transform cursor-pointer flex items-center justify-center ${
                        formColor === col
                          ? "scale-110 ring-2 ring-white ring-offset-2 ring-offset-[#1e1e21]"
                          : "hover:scale-105 opacity-85 hover:opacity-100"
                      }`}
                      style={{ backgroundColor: col }}
                    >
                      {formColor === col && <Check className="w-4 h-4 text-white stroke-[3]" />}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {activeField === "limit" && (
              <div className="flex flex-col gap-3">
                <div>
                  <h4 className="text-xl font-bold text-white tracking-tight">
                    Qual o limite do cartão?
                  </h4>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    Informe o limite total disponível para compras.
                  </p>
                </div>
                <div className="relative">
                  <span className="absolute left-4 top-3.5 text-sm text-zinc-400 font-semibold">
                    R$
                  </span>
                  <input
                    type="text"
                    autoFocus
                    value={formLimit}
                    onChange={(e) => setFormLimit(e.target.value)}
                    placeholder="10.000"
                    className="w-full bg-[#1e1e21] border border-white/10 rounded-2xl pl-11 pr-4 py-3.5 text-sm font-semibold text-white placeholder-zinc-500 focus:outline-none focus:border-white/40 transition-colors"
                  />
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  {LIMIT_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setFormLimit(preset)}
                      className="px-3 py-1.5 rounded-full bg-[#1e1e21] border border-white/10 text-xs font-medium text-zinc-200 hover:bg-white/10 cursor-pointer"
                    >
                      R$ {preset}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {(activeField === "dueDay" || activeField === "closingDay") && (
              <div className="flex flex-col gap-3">
                <div>
                  <h4 className="text-xl font-bold text-white tracking-tight">
                    {activeField === "dueDay"
                      ? "Qual o dia de vencimento?"
                      : "Qual o dia de fechamento?"}
                  </h4>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    {activeField === "dueDay"
                      ? "Dia do mês em que a fatura vence."
                      : "Dia do mês em que a fatura fecha."}
                  </p>
                </div>
                <input
                  type="number"
                  min="1"
                  max="31"
                  autoFocus
                  value={activeField === "dueDay" ? formDueDay : formClosingDay}
                  onChange={(e) =>
                    activeField === "dueDay"
                      ? setFormDueDay(e.target.value)
                      : setFormClosingDay(e.target.value)
                  }
                  placeholder={activeField === "dueDay" ? "Ex: 6" : "Ex: 30"}
                  className="w-full bg-[#1e1e21] border border-white/10 rounded-2xl px-4 py-3.5 text-sm font-semibold text-white placeholder-zinc-500 focus:outline-none focus:border-white/40 transition-colors"
                />
                <div className="grid grid-cols-7 gap-1.5 p-3 rounded-[20px] bg-[#1e1e21] border border-white/[0.06]">
                  {Array.from({ length: 31 }, (_, i) => String(i + 1)).map((day) => {
                    const current = activeField === "dueDay" ? formDueDay : formClosingDay;
                    const isSelected = current === day;
                    return (
                      <button
                        key={day}
                        type="button"
                        onClick={() =>
                          activeField === "dueDay" ? setFormDueDay(day) : setFormClosingDay(day)
                        }
                        className={`h-8 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                          isSelected
                            ? "bg-white text-black"
                            : "text-zinc-300 hover:bg-white/10"
                        }`}
                      >
                        {day}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {activeField === "owner" && (
              <div className="flex flex-col gap-3">
                <div>
                  <h4 className="text-xl font-bold text-white tracking-tight">
                    De quem é este cartão?
                  </h4>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    Configure a titularidade e preferência de uso.
                  </p>
                </div>
                <div className="rounded-[20px] bg-[#1e1e21] border border-white/[0.06] divide-y divide-white/[0.06] overflow-hidden">
                  <div className="px-4 py-3.5 flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <User className="w-5 h-5 text-zinc-300" />
                      <span className="text-sm font-medium text-white">Meu ({userName})</span>
                    </div>
                    <Check className="w-4 h-4 text-white" />
                  </div>
                  <label className="px-4 py-3.5 flex items-center justify-between cursor-pointer select-none hover:bg-white/[0.03]">
                    <div className="flex flex-col">
                      <span className="text-sm font-medium text-white">
                        Definir como cartão padrão
                      </span>
                      <span className="text-xs text-zinc-400">
                        Novos lançamentos no crédito assumem este cartão
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      checked={formIsDefault}
                      onChange={(e) => setFormIsDefault(e.target.checked)}
                      className="w-4 h-4 accent-white rounded cursor-pointer"
                    />
                  </label>
                </div>
              </div>
            )}
          </div>
        )}

        {displayError && (
          <div className="flex items-center gap-2 p-3 rounded-2xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs font-semibold">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{displayError}</span>
          </div>
        )}

        {/* RODAPÉ */}
        <div className="flex items-center gap-3 pt-1">
          <button
            type="button"
            onClick={() => {
              if (activeField !== null) {
                setActiveField(null);
              } else {
                onClose();
              }
            }}
            className="w-12 h-12 rounded-full bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.08] flex items-center justify-center text-white shrink-0 transition-colors cursor-pointer"
            aria-label="Voltar"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>

          {activeField === null ? (
            <button
              type="submit"
              disabled={isSubmitting}
              className="flex-1 h-12 rounded-full bg-white hover:bg-zinc-200 text-black font-semibold text-sm cursor-pointer shadow-lg transition-colors disabled:opacity-50"
            >
              {isSubmitting
                ? "Salvando..."
                : editingCard
                ? "Salvar alterações"
                : "Criar cartão"}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setActiveField(null)}
              className="flex-1 h-12 rounded-full bg-white hover:bg-zinc-200 text-black font-semibold text-sm cursor-pointer shadow-lg transition-colors"
            >
              Confirmar
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
