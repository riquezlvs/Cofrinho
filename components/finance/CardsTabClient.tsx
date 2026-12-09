"use client";

import React, { useState, useRef, useEffect } from "react";
import { CreditCardSummary } from "@/types/finance";
import {
  CreditCard as CreditCardIcon,
  Plus,
  Pencil,
  Trash2,
  Star,
  Check,
  AlertCircle,
  X,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Clock,
  Palette,
  Banknote,
  Calendar,
  CalendarClock,
  User,
} from "lucide-react";
import {
  addCreditCardAction,
  updateCreditCardAction,
  deleteCreditCardAction,
} from "@/app/actions/cards";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { BankLogoBadge, CreditCardVisual } from "@/components/finance/CreditCardVisual";

interface CardsTabClientProps {
  cards: CreditCardSummary[];
  userName: string;
  isPrivacyHidden: boolean;
  onCardsChange?: (newCards: CreditCardSummary[]) => void;
  onOpenExtratoWithCard?: (cardId: string) => void;
}

// Presets de bancos populares brasileiros com domínios e cores oficiais
const BANK_PRESETS = [
  { name: "Nubank", domain: "nubank.com.br", color: "#820ad1" },
  { name: "Santander", domain: "santander.com.br", color: "#ec0000" },
  { name: "Itaú", domain: "itau.com.br", color: "#ec7000" },
  { name: "Inter", domain: "inter.co", color: "#ff7a00" },
  { name: "C6 Bank", domain: "c6bank.com.br", color: "#1e1e1e" },
  { name: "Bradesco", domain: "bradesco.com.br", color: "#cc092f" },
  { name: "XP Investimentos", domain: "xpi.com.br", color: "#eab308" },
  { name: "Caixa", domain: "caixa.gov.br", color: "#0066b3" },
  { name: "BTG Pactual", domain: "btgpactual.com", color: "#0d2040" },
];

const COLOR_PALETTE = [
  "#820ad1", // Nu Purple
  "#ec0000", // Santander Red
  "#ec7000", // Itaú Orange
  "#ff7a00", // Inter Amber
  "#1e1e1e", // C6 Dark / Carbon
  "#cc092f", // Bradesco Red
  "#eab308", // XP Gold
  "#0066b3", // Caixa Blue
  "#0d2040", // BTG Navy
  "#10b981", // Emerald Green
  "#06b6d4", // Cyan
  "#ccff00", // Neon Lime
];

export function CardsTabClient({
  cards: initialCards,
  userName,
  isPrivacyHidden,
  onCardsChange,
  onOpenExtratoWithCard,
}: CardsTabClientProps) {
  const [cards, setCards] = useState<CreditCardSummary[]>(initialCards || []);
  const [activeSlide, setActiveSlide] = useState(0);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingCard, setEditingCard] = useState<CreditCardSummary | null>(null);
  const [cardToDelete, setCardToDelete] = useState<CreditCardSummary | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState("");

  const carouselRef = useRef<HTMLDivElement>(null);

  // Form states
  const [formName, setFormName] = useState("");
  const [formLimit, setFormLimit] = useState("");
  const [formClosingDay, setFormClosingDay] = useState("24");
  const [formDueDay, setFormDueDay] = useState("1");
  const [formColor, setFormColor] = useState("#ec0000");
  const [formIsDefault, setFormIsDefault] = useState(false);
  const [activeFormField, setActiveFormField] = useState<
    "name" | "color" | "limit" | "dueDay" | "closingDay" | "owner" | null
  >(null);

  // Travar o scroll da página de fundo quando qualquer modal de cartão estiver aberto e suportar voltar/ESC
  useEffect(() => {
    if (isModalOpen || cardToDelete !== null) {
      document.body.style.overflow = "hidden";
      document.documentElement.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
      document.documentElement.style.overflow = "";
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsModalOpen(false);
        setCardToDelete(null);
        document.body.style.overflow = "";
        document.documentElement.style.overflow = "";
      }
    };

    const handlePopState = () => {
      setIsModalOpen(false);
      setCardToDelete(null);
      document.body.style.overflow = "";
      document.documentElement.style.overflow = "";
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("popstate", handlePopState);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("popstate", handlePopState);
      document.body.style.overflow = "";
      document.documentElement.style.overflow = "";
    };
  }, [isModalOpen, cardToDelete]);

  // Garante que o activeSlide esteja dentro do limite
  const safeActiveSlide = Math.min(Math.max(0, activeSlide), Math.max(0, cards.length - 1));
  const activeCard: CreditCardSummary | undefined = cards[safeActiveSlide];

  // Totais combinados
  const totalLimit = cards.reduce((acc, c) => acc + (c.limit || 0), 0);
  const totalSpent = cards.reduce((acc, c) => acc + (c.spent || 0), 0);
  const totalAvailable = Math.max(0, totalLimit - totalSpent);
  const globalPercentage =
    totalLimit > 0 ? Math.min(100, Math.round((totalSpent / totalLimit) * 100)) : 0;

  const formatCurrency = (val: number) =>
    val.toLocaleString("pt-BR", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });

  // Navegar para slide específico
  const goToSlide = (index: number) => {
    setActiveSlide(index);
    if (carouselRef.current) {
      const slideEl = carouselRef.current.children[index] as HTMLElement;
      if (slideEl) {
        slideEl.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
      }
    }
  };

  const handleNext = () => {
    if (activeSlide < cards.length - 1) {
      goToSlide(activeSlide + 1);
    }
  };

  const handlePrev = () => {
    if (activeSlide > 0) {
      goToSlide(activeSlide - 1);
    }
  };

  // Sincronizar scroll com activeSlide
  const handleScroll = () => {
    if (!carouselRef.current) return;
    const scrollLeft = carouselRef.current.scrollLeft;
    const cardWidth = carouselRef.current.children[0]?.clientWidth || 320;
    const newIndex = Math.round(scrollLeft / (cardWidth + 16));
    if (newIndex >= 0 && newIndex < cards.length && newIndex !== activeSlide) {
      setActiveSlide(newIndex);
    }
  };

  const openAddModal = () => {
    setEditingCard(null);
    setFormName("");
    setFormLimit("");
    setFormClosingDay("");
    setFormDueDay("");
    setFormColor("#ec0000");
    setFormIsDefault(cards.length === 0);
    setFormError("");
    setActiveFormField(null);
    setIsModalOpen(true);
  };

  const openEditModal = (card: CreditCardSummary) => {
    setEditingCard(card);
    setFormName(card.cardName);
    setFormLimit(
      card.limit
        ? Number.isInteger(card.limit)
          ? card.limit.toLocaleString("pt-BR")
          : card.limit.toFixed(2).replace(".", ",")
        : "0"
    );
    setFormClosingDay(String(card.closingDay || 24));
    setFormDueDay(String(card.dueDay || 1));
    setFormColor(card.color || "#ec0000");
    setFormIsDefault(Boolean(card.isDefault));
    setFormError("");
    setActiveFormField(null);
    setIsModalOpen(true);
  };

  const applyBankPreset = (preset: (typeof BANK_PRESETS)[0]) => {
    setFormName(preset.name);
    setFormColor(preset.color);
  };

  const handleSaveCard = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");

    if (!formName.trim()) {
      setFormError("Informe o nome do cartão ou banco.");
      return;
    }

    const cleanedLimit = parseFloat(formLimit.replace(/\./g, "").replace(",", "."));
    if (isNaN(cleanedLimit) || cleanedLimit <= 0) {
      setFormError("Informe um limite válido maior que zero.");
      return;
    }

    const closing = parseInt(formClosingDay, 10);
    if (isNaN(closing) || closing < 1 || closing > 31) {
      setFormError("O dia de fechamento deve ser entre 1 e 31.");
      return;
    }

    const due = parseInt(formDueDay, 10);
    if (isNaN(due) || due < 1 || due > 31) {
      setFormError("O dia de vencimento deve ser entre 1 e 31.");
      return;
    }

    setIsSubmitting(true);

    try {
      if (editingCard && editingCard.id) {
        const res = await updateCreditCardAction(editingCard.id, {
          name: formName.trim(),
          limit: cleanedLimit,
          closingDay: closing,
          dueDay: due,
          color: formColor,
          isDefault: formIsDefault,
        });

        if (!res.success) {
          setFormError(res.error || "Não foi possível atualizar o cartão.");
          setIsSubmitting(false);
          return;
        }

        const updatedList = cards.map((c) => {
          if (c.id === editingCard.id) {
            const spent = c.spent || 0;
            const pct =
              cleanedLimit > 0 ? Math.min(100, Math.round((spent / cleanedLimit) * 100)) : 0;
            return {
              ...c,
              cardName: formName.trim(),
              limit: cleanedLimit,
              closingDay: closing,
              dueDay: due,
              color: formColor,
              isDefault: formIsDefault,
              percentage: pct,
            };
          }
          if (formIsDefault) {
            return { ...c, isDefault: false };
          }
          return c;
        });

        setCards(updatedList);
        onCardsChange?.(updatedList);
      } else {
        const res = await addCreditCardAction({
          name: formName.trim(),
          limit: cleanedLimit,
          closingDay: closing,
          dueDay: due,
          color: formColor,
          isDefault: formIsDefault,
        });

        if (!res.success || !res.data) {
          setFormError(res.error || "Não foi possível cadastrar o cartão.");
          setIsSubmitting(false);
          return;
        }

        const newCard: CreditCardSummary = res.data;
        const updatedList = formIsDefault
          ? [...cards.map((c) => ({ ...c, isDefault: false })), newCard]
          : [...cards, newCard];

        setCards(updatedList);
        onCardsChange?.(updatedList);
        goToSlide(updatedList.length - 1);
      }

      setIsModalOpen(false);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Erro inesperado ao salvar.";
      setFormError(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSetDefault = async (card: CreditCardSummary) => {
    if (!card.id) return;
    try {
      await updateCreditCardAction(card.id, { isDefault: true });
      const updatedList = cards.map((c) => ({
        ...c,
        isDefault: c.id === card.id,
      }));
      setCards(updatedList);
      onCardsChange?.(updatedList);
    } catch (err) {
      console.error("Erro ao definir cartão padrão:", err);
    }
  };

  const handleDeleteCard = async () => {
    if (!cardToDelete || !cardToDelete.id) return;
    setIsSubmitting(true);
    try {
      const res = await deleteCreditCardAction(cardToDelete.id);
      if (!res.success) {
        alert(res.error || "Erro ao excluir cartão.");
        setIsSubmitting(false);
        return;
      }
      const updatedList = cards.filter((c) => c.id !== cardToDelete.id);
      setCards(updatedList);
      onCardsChange?.(updatedList);
      setCardToDelete(null);
      if (activeSlide >= updatedList.length) {
        setActiveSlide(Math.max(0, updatedList.length - 1));
      }
    } catch (err) {
      console.error("Erro ao deletar:", err);
      alert("Erro ao excluir cartão.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="w-full flex flex-col gap-6" data-purpose="cards-management-view">
      {/* 1. TOP OVERVIEW CARD (SHADCN + LIQUID GLASS) */}
      <Card className="w-full rounded-[32px] liquid-glass p-5 sm:p-6 relative overflow-hidden">
        <div className="absolute -top-14 -right-14 w-48 h-48 bg-gradient-to-br from-lime-400/20 via-purple-600/10 to-transparent rounded-full blur-3xl pointer-events-none" />

        <CardContent className="p-0 relative z-10 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-3 pb-4 border-b border-white/[0.08]">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 rounded-full liquid-glass flex items-center justify-center text-lime-400 shadow-md border border-white/20 shrink-0">
                <CreditCardIcon className="w-5 h-5 stroke-[2.2]" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-base font-extrabold text-white tracking-tight">
                    Meus Cartões
                  </h2>
                  <Badge className="bg-white/10 text-lime-300 border-lime-400/30 font-bold">
                    {cards.length} {cards.length === 1 ? "cartão" : "cartões"}
                  </Badge>
                </div>
                <p className="text-[11px] text-zinc-400 truncate">
                  Gerencie limites, faturas e vencimentos
                </p>
              </div>
            </div>

            <Button
              type="button"
              size="sm"
              onClick={openAddModal}
              className="liquid-glass-btn-accent rounded-full px-4 py-2.5 h-auto font-extrabold text-xs"
            >
              <Plus className="w-4 h-4 stroke-[2.6]" />
              <span>Novo Cartão</span>
            </Button>
          </div>

          {/* Métricas Combinadas em Bento Grid */}
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-0.5 p-3.5 rounded-2xl liquid-glass-surface-subtle">
              <span className="text-[11px] font-semibold text-zinc-400">Total em Faturas</span>
              <span
                className={`text-lg sm:text-xl font-black tracking-tight text-white ${
                  isPrivacyHidden ? "balance-blur" : ""
                }`}
              >
                R$ {formatCurrency(totalSpent)}
              </span>
            </div>

            <div className="flex flex-col gap-0.5 p-3.5 rounded-2xl liquid-glass-surface-subtle">
              <span className="text-[11px] font-semibold text-zinc-400">Disponível Total</span>
              <span
                className={`text-lg sm:text-xl font-black tracking-tight text-lime-400 ${
                  isPrivacyHidden ? "balance-blur" : ""
                }`}
              >
                R$ {formatCurrency(totalAvailable)}
              </span>
            </div>
          </div>

          {/* Barra de Progresso Global */}
          <div className="pt-1 flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-[11px] text-zinc-400 font-medium">
              <span>Limite combinado</span>
              <span className={isPrivacyHidden ? "balance-blur" : ""}>
                R$ {formatCurrency(totalLimit)} ({globalPercentage}% usado)
              </span>
            </div>
            <Progress
              value={globalPercentage}
              className="h-2 bg-white/[0.08]"
              indicatorClassName={
                globalPercentage >= 80
                  ? "bg-gradient-to-r from-amber-500 to-rose-500"
                  : globalPercentage >= 50
                  ? "bg-gradient-to-r from-lime-400 to-amber-400"
                  : "bg-gradient-to-r from-emerald-400 to-lime-400"
              }
            />
          </div>
        </CardContent>
      </Card>

      {/* 2. CARROSSEL DE CARTÕES (SHADCN) */}
      {cards.length === 0 ? (
        <Card className="w-full rounded-[32px] liquid-glass p-8 text-center border-dashed border-white/20">
          <CardContent className="p-0 flex flex-col items-center justify-center gap-4">
            <div className="w-14 h-14 rounded-full liquid-glass flex items-center justify-center text-zinc-300 border border-white/15">
              <CreditCardIcon className="w-7 h-7 stroke-[1.8]" />
            </div>
            <div className="space-y-1">
              <h3 className="text-base font-bold text-white">Nenhum cartão cadastrado</h3>
              <p className="text-xs text-zinc-400 max-w-[280px] mx-auto">
                Cadastre seu cartão para acompanhar limites, faturas e controle de compras em tempo real.
              </p>
            </div>
            <Button
              type="button"
              onClick={openAddModal}
              className="liquid-glass-btn-accent rounded-full px-6 py-3 h-auto font-extrabold text-xs"
            >
              <Plus className="w-4 h-4 stroke-[2.6]" />
              <span>Cadastrar meu primeiro cartão</span>
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="flex flex-col gap-4">
          {/* Header do Carrossel */}
          <div className="flex items-center justify-between px-1">
            <span className="text-xs font-bold text-zinc-300 flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-lime-400" />
              Cartão {safeActiveSlide + 1} de {cards.length}
            </span>

            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                size="icon"
                onClick={handlePrev}
                disabled={activeSlide === 0}
                aria-label="Cartão anterior"
                className="liquid-glass-btn text-white"
              >
                <ChevronLeft className="w-4 h-4" />
              </Button>

              <Button
                type="button"
                variant="secondary"
                size="icon"
                onClick={handleNext}
                disabled={activeSlide === cards.length - 1}
                aria-label="Próximo cartão"
                className="liquid-glass-btn text-white"
              >
                <ChevronRight className="w-4 h-4" />
              </Button>
            </div>
          </div>

          {/* Container Deslizável Snap-Scroll do Carrossel */}
          <div
            ref={carouselRef}
            onScroll={handleScroll}
            className="w-full flex gap-3 overflow-x-auto snap-x snap-mandatory no-scrollbar pb-1 pt-0.5 scroll-smooth"
            style={{ scrollSnapType: "x mandatory" }}
          >
            {cards.map((card, idx) => {
              const cardColor = card.color || "#ec0000";
              const isSelected = idx === safeActiveSlide;
              const due = card.dueDay || 1;
              const closing = card.closingDay || 24;
              const cardLimitText = Number.isInteger(card.limit)
                ? `R$ ${card.limit.toLocaleString("pt-BR")}`
                : `R$ ${formatCurrency(card.limit)}`;

              return (
                <div
                  key={card.id || `card-slide-${idx}`}
                  onClick={() => goToSlide(idx)}
                  className={`snap-center shrink-0 w-full transition-all duration-300 cursor-pointer ${
                    isSelected ? "opacity-100" : "opacity-65 hover:opacity-90"
                  }`}
                >
                  <CreditCardVisual
                    name={card.cardName}
                    limitText={cardLimitText}
                    closingDay={closing}
                    dueDay={due}
                    color={cardColor}
                    lastDigits={card.id?.slice(-4)}
                    isDefault={Boolean(card.isDefault)}
                    isPrivacyHidden={isPrivacyHidden}
                    className="rounded-[24px]"
                  />
                </div>
              );
            })}
          </div>

          {/* Indicador de paginação */}
          {cards.length > 1 && (
            <div className="flex items-center justify-center gap-1.5 py-0.5">
              {cards.map((_, dotIdx) => (
                <button
                  key={`dot-${dotIdx}`}
                  type="button"
                  onClick={() => goToSlide(dotIdx)}
                  aria-label={`Ir para cartão ${dotIdx + 1}`}
                  className={`h-2 rounded-full transition-all duration-300 cursor-pointer ${
                    dotIdx === safeActiveSlide
                      ? "w-7 bg-lime-400 shadow-[0_0_10px_rgba(204,255,0,0.5)]"
                      : "w-2 bg-white/25 hover:bg-white/50"
                  }`}
                />
              ))}
            </div>
          )}

          {/* 3. DETALHAMENTO DO CARTÃO ATIVO (SHADCN + LIQUID GLASS BENTO) */}
          {activeCard && (
            <Card className="w-full rounded-[32px] liquid-glass p-5 sm:p-6">
              <CardContent className="p-0 flex flex-col gap-4">
                <div className="flex items-center justify-between gap-3 pb-3 border-b border-white/[0.08]">
                  <div className="flex items-center gap-3 min-w-0">
                    <BankLogoBadge
                      name={activeCard.cardName}
                      color={activeCard.color}
                    />
                    <div className="min-w-0">
                      <h3 className="text-base font-extrabold text-white truncate">
                        {activeCard.cardName}
                      </h3>
                      <p className="text-[11px] text-zinc-400">
                        {activeCard.isDefault ? "Cartão padrão de compras" : "Cartão adicional"}
                      </p>
                    </div>
                  </div>

                  <Badge className="liquid-glass text-lime-400 border-lime-400/30 font-bold shrink-0">
                    <Clock className="w-3 h-3" />
                    <span>Fecha em {activeCard.closingDays} dias</span>
                  </Badge>
                </div>

                {/* Bento Fatura Atual vs Limite Disponível */}
                <div className="grid grid-cols-2 gap-3">
                  <div className="p-3.5 rounded-2xl liquid-glass-surface-subtle flex flex-col gap-0.5">
                    <span className="text-[11px] font-semibold text-zinc-400">Fatura Atual</span>
                    <span
                      className={`text-lg sm:text-xl font-black tracking-tight text-white ${
                        isPrivacyHidden ? "balance-blur" : ""
                      }`}
                    >
                      R$ {formatCurrency(activeCard.spent)}
                    </span>
                    <span className="text-[10px] text-zinc-400">
                      {activeCard.percentage}% do limite usado
                    </span>
                  </div>

                  <div className="p-3.5 rounded-2xl liquid-glass-surface-subtle flex flex-col gap-0.5">
                    <span className="text-[11px] font-semibold text-zinc-400">
                      Limite Disponível
                    </span>
                    <span
                      className={`text-lg sm:text-xl font-black tracking-tight text-lime-400 ${
                        isPrivacyHidden ? "balance-blur" : ""
                      }`}
                    >
                      R$ {formatCurrency(Math.max(0, activeCard.limit - activeCard.spent))}
                    </span>
                    <span className="text-[10px] text-zinc-400">
                      Total: R$ {formatCurrency(activeCard.limit)}
                    </span>
                  </div>
                </div>

                {/* Barra de Consumo */}
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between text-[11px] text-zinc-400 font-medium">
                    <span>Utilização deste cartão</span>
                    <span className="font-bold text-zinc-300">
                      R$ {formatCurrency(activeCard.spent)} / R$ {formatCurrency(activeCard.limit)}
                    </span>
                  </div>
                  <Progress
                    value={activeCard.percentage}
                    className="h-2 bg-white/[0.08]"
                    indicatorClassName={
                      activeCard.percentage >= 80
                        ? "bg-gradient-to-r from-amber-500 to-rose-500"
                        : activeCard.percentage >= 50
                        ? "bg-gradient-to-r from-lime-400 to-amber-400"
                        : "bg-gradient-to-r from-emerald-400 to-lime-400"
                    }
                  />
                </div>

                {/* Datas Críticas */}
                <div className="p-3.5 rounded-2xl liquid-glass-surface-subtle grid grid-cols-3 gap-2 text-center">
                  <div className="flex flex-col items-center justify-center border-r border-white/10 pr-2">
                    <span className="text-[10px] text-zinc-400 font-semibold">Fechamento</span>
                    <span className="text-sm font-extrabold text-white mt-0.5">
                      Dia {activeCard.closingDay || 24}
                    </span>
                  </div>

                  <div className="flex flex-col items-center justify-center border-r border-white/10 px-2">
                    <span className="text-[10px] text-zinc-400 font-semibold">Vencimento</span>
                    <span className="text-sm font-extrabold text-white mt-0.5">
                      Dia {activeCard.dueDay || 1}
                    </span>
                  </div>

                  <div className="flex flex-col items-center justify-center pl-2">
                    <span className="text-[10px] text-zinc-400 font-semibold">Melhor Compra</span>
                    <span className="text-sm font-extrabold text-amber-300 mt-0.5">
                      Dia{" "}
                      {(activeCard.closingDay || 24) === 31
                        ? 1
                        : (activeCard.closingDay || 24) + 1}
                    </span>
                  </div>
                </div>

                {/* Ações */}
                <div className="pt-3 border-t border-white/[0.08] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                  {(!activeCard.isDefault || (onOpenExtratoWithCard && activeCard.id)) && (
                    <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto">
                      {!activeCard.isDefault && (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => handleSetDefault(activeCard)}
                          className="liquid-glass-btn text-xs font-bold text-zinc-200 flex-1 sm:flex-initial"
                          title="Definir como cartão padrão para lançamentos rápidos"
                        >
                          <Star className="w-3.5 h-3.5 text-amber-300" />
                          <span>Tornar padrão</span>
                        </Button>
                      )}

                      {onOpenExtratoWithCard && activeCard.id && (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => onOpenExtratoWithCard(activeCard.id!)}
                          className="liquid-glass-btn text-xs font-bold text-zinc-200 flex-1 sm:flex-initial"
                        >
                          <span>Ver compras</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </Button>
                      )}
                    </div>
                  )}

                  <div className="flex items-center gap-2 w-full sm:w-auto sm:ml-auto">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => openEditModal(activeCard)}
                      className="liquid-glass-btn text-white flex-1 sm:flex-initial sm:w-9 sm:px-0"
                      title="Editar informações do cartão"
                      aria-label="Editar cartão"
                    >
                      <Pencil className="w-4 h-4" />
                      <span className="sm:hidden text-xs font-bold">Editar</span>
                    </Button>

                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      onClick={() => setCardToDelete(activeCard)}
                      className="liquid-glass-btn-danger flex-1 sm:flex-initial sm:w-9 sm:px-0"
                      title="Excluir este cartão"
                      aria-label="Excluir cartão"
                    >
                      <Trash2 className="w-4 h-4" />
                      <span className="sm:hidden text-xs font-bold">Excluir</span>
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {/* MODAL DE ADICIONAR OU EDITAR CARTÃO */}
      {isModalOpen && (() => {
        const parsedLimitNum = parseFloat(formLimit.replace(/\./g, "").replace(",", "."));
        const hasValidLimit = !isNaN(parsedLimitNum) && parsedLimitNum > 0;
        const formattedLimitText = hasValidLimit
          ? Number.isInteger(parsedLimitNum)
            ? `R$ ${parsedLimitNum.toLocaleString("pt-BR")}`
            : `R$ ${parsedLimitNum.toLocaleString("pt-BR", {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}`
          : "R$ 10.000";

        const stepOrder: Array<"name" | "color" | "limit" | "dueDay" | "closingDay" | "owner"> = [
          "name",
          "color",
          "limit",
          "dueDay",
          "closingDay",
          "owner",
        ];
        const activeStepIndex = activeFormField ? stepOrder.indexOf(activeFormField) : 6;

        return (
          <div className="fixed inset-0 z-[110] flex items-end sm:items-center justify-center sm:p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-200">
            <form
              onSubmit={handleSaveCard}
              className="w-full sm:max-w-[420px] bg-[#141416] border border-white/[0.08] rounded-t-[32px] sm:rounded-[32px] px-5 pt-5 pb-6 shadow-2xl flex flex-col gap-5 max-h-[94vh] overflow-y-auto no-scrollbar relative"
            >
              {/* TOP BAR: X + TÍTULO CENTRALIZADO */}
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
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

              {/* LIVE PREVIEW DO CARTÃO (SHADCN) */}
              <div className="w-full flex justify-center">
                <CreditCardVisual
                  name={formName.trim() || "Nome do cartão"}
                  limitText={formattedLimitText}
                  closingDay={formClosingDay || "30"}
                  dueDay={formDueDay || "6"}
                  color={formColor}
                  isNamePlaceholder={!formName.trim()}
                  isLimitPlaceholder={!hasValidLimit}
                  isDatesPlaceholder={!formClosingDay && !formDueDay}
                  className="max-w-[300px] min-h-[172px]"
                />
              </div>

              {/* INDICADOR DE ETAPAS (6 PONTOS + PILL FINAL) */}
              <div className="flex items-center gap-1.5 px-1">
                {[0, 1, 2, 3, 4, 5, 6].map((idx) => (
                  <span
                    key={idx}
                    className={`h-1.5 rounded-full transition-all duration-300 ${
                      idx === activeStepIndex
                        ? "w-7 bg-white"
                        : "w-1.5 bg-white/25"
                    }`}
                  />
                ))}
              </div>

              {/* CONTEÚDO: TELA PRINCIPAL "TUDO CERTO?" OU EDITOR DO CAMPO SELECIONADO */}
              {activeFormField === null ? (
                <div className="flex flex-col gap-4">
                  <div className="flex flex-col gap-1 px-0.5">
                    <h4 className="text-2xl font-bold text-white tracking-tight">Tudo certo?</h4>
                    <p className="text-sm text-zinc-400">
                      Confira os dados. Toque em um item para mudar.
                    </p>
                  </div>

                  {/* LISTA AGRUPADA DE ITENS */}
                  <div className="rounded-[20px] bg-[#1e1e21] border border-white/[0.06] divide-y divide-white/[0.06] overflow-hidden">
                    {/* 1. Nome */}
                    <button
                      type="button"
                      onClick={() => {
                        setFormError("");
                        setActiveFormField("name");
                      }}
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

                    {/* 2. Cor */}
                    <button
                      type="button"
                      onClick={() => {
                        setFormError("");
                        setActiveFormField("color");
                      }}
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

                    {/* 3. Limite */}
                    <button
                      type="button"
                      onClick={() => {
                        setFormError("");
                        setActiveFormField("limit");
                      }}
                      className="w-full px-4 py-3.5 flex items-center justify-between hover:bg-white/[0.04] active:bg-white/[0.07] transition-colors cursor-pointer text-left"
                    >
                      <div className="flex items-center gap-3.5">
                        <Banknote className="w-5 h-5 text-zinc-300 stroke-[1.75]" />
                        <span className="text-sm font-medium text-white">Limite</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span
                          className={`text-sm ${
                            hasValidLimit ? "text-zinc-300" : "text-zinc-500"
                          }`}
                        >
                          {hasValidLimit ? formattedLimitText : "Ex: R$ 10.000"}
                        </span>
                        <ChevronRight className="w-4 h-4 text-zinc-500 shrink-0" />
                      </div>
                    </button>

                    {/* 4. Vence dia */}
                    <button
                      type="button"
                      onClick={() => {
                        setFormError("");
                        setActiveFormField("dueDay");
                      }}
                      className="w-full px-4 py-3.5 flex items-center justify-between hover:bg-white/[0.04] active:bg-white/[0.07] transition-colors cursor-pointer text-left"
                    >
                      <div className="flex items-center gap-3.5">
                        <Calendar className="w-5 h-5 text-zinc-300 stroke-[1.75]" />
                        <span className="text-sm font-medium text-white">Vence dia</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span
                          className={`text-sm ${
                            formDueDay ? "text-zinc-300" : "text-zinc-500"
                          }`}
                        >
                          {formDueDay || "Ex: 6"}
                        </span>
                        <ChevronRight className="w-4 h-4 text-zinc-500 shrink-0" />
                      </div>
                    </button>

                    {/* 5. Fecha dia */}
                    <button
                      type="button"
                      onClick={() => {
                        setFormError("");
                        setActiveFormField("closingDay");
                      }}
                      className="w-full px-4 py-3.5 flex items-center justify-between hover:bg-white/[0.04] active:bg-white/[0.07] transition-colors cursor-pointer text-left"
                    >
                      <div className="flex items-center gap-3.5">
                        <CalendarClock className="w-5 h-5 text-zinc-300 stroke-[1.75]" />
                        <span className="text-sm font-medium text-white">Fecha dia</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span
                          className={`text-sm ${
                            formClosingDay ? "text-zinc-300" : "text-zinc-500"
                          }`}
                        >
                          {formClosingDay || "Ex: 30"}
                        </span>
                        <ChevronRight className="w-4 h-4 text-zinc-500 shrink-0" />
                      </div>
                    </button>

                    {/* 6. De quem é */}
                    <button
                      type="button"
                      onClick={() => {
                        setFormError("");
                        setActiveFormField("owner");
                      }}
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
                  {activeFormField === "name" && (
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

                  {activeFormField === "color" && (
                    <div className="flex flex-col gap-3">
                      <div>
                        <h4 className="text-xl font-bold text-white tracking-tight">
                          Escolha a cor
                        </h4>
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

                  {activeFormField === "limit" && (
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
                        {["1.000", "3.000", "5.000", "10.000", "20.000"].map((preset) => (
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

                  {(activeFormField === "dueDay" || activeFormField === "closingDay") && (
                    <div className="flex flex-col gap-3">
                      <div>
                        <h4 className="text-xl font-bold text-white tracking-tight">
                          {activeFormField === "dueDay"
                            ? "Qual o dia de vencimento?"
                            : "Qual o dia de fechamento?"}
                        </h4>
                        <p className="text-xs text-zinc-400 mt-0.5">
                          {activeFormField === "dueDay"
                            ? "Dia do mês em que a fatura vence."
                            : "Dia do mês em que a fatura fecha."}
                        </p>
                      </div>
                      <input
                        type="number"
                        min="1"
                        max="31"
                        autoFocus
                        value={activeFormField === "dueDay" ? formDueDay : formClosingDay}
                        onChange={(e) =>
                          activeFormField === "dueDay"
                            ? setFormDueDay(e.target.value)
                            : setFormClosingDay(e.target.value)
                        }
                        placeholder={activeFormField === "dueDay" ? "Ex: 6" : "Ex: 30"}
                        className="w-full bg-[#1e1e21] border border-white/10 rounded-2xl px-4 py-3.5 text-sm font-semibold text-white placeholder-zinc-500 focus:outline-none focus:border-white/40 transition-colors"
                      />
                      <div className="grid grid-cols-7 gap-1.5 p-3 rounded-[20px] bg-[#1e1e21] border border-white/[0.06]">
                        {Array.from({ length: 31 }, (_, i) => String(i + 1)).map((day) => {
                          const current =
                            activeFormField === "dueDay" ? formDueDay : formClosingDay;
                          const isSelected = current === day;
                          return (
                            <button
                              key={day}
                              type="button"
                              onClick={() =>
                                activeFormField === "dueDay"
                                  ? setFormDueDay(day)
                                  : setFormClosingDay(day)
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

                  {activeFormField === "owner" && (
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

              {formError && (
                <div className="flex items-center gap-2 p-3 rounded-2xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs font-semibold">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              {/* RODAPÉ: BOTÃO < + BOTÃO BRANCO ARREDONDADO */}
              <div className="flex items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    if (activeFormField !== null) {
                      setActiveFormField(null);
                    } else {
                      setIsModalOpen(false);
                    }
                  }}
                  className="w-12 h-12 rounded-full bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.08] flex items-center justify-center text-white shrink-0 transition-colors cursor-pointer"
                  aria-label="Voltar"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>

                {activeFormField === null ? (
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
                    onClick={() => setActiveFormField(null)}
                    className="flex-1 h-12 rounded-full bg-white hover:bg-zinc-200 text-black font-semibold text-sm cursor-pointer shadow-lg transition-colors"
                  >
                    Confirmar
                  </button>
                )}
              </div>
            </form>
          </div>
        );
      })()}

      {/* MODAL DE EXCLUSÃO ARREDONDADO */}
      {cardToDelete && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-200">
          <div className="w-full max-w-sm liquid-glass-sheet border border-rose-500/35 rounded-[32px] p-6 shadow-2xl flex flex-col gap-4 text-center">
            <div className="w-14 h-14 rounded-full bg-rose-500/20 text-rose-400 flex items-center justify-center mx-auto border border-rose-500/30 shadow-md">
              <Trash2 className="w-7 h-7 stroke-[2.2]" />
            </div>

            <div className="space-y-1">
              <h3 className="text-base font-extrabold text-white">Excluir Cartão?</h3>
              <p className="text-xs text-zinc-400">
                Tem certeza que deseja remover o cartão{" "}
                <span className="font-bold text-white">{cardToDelete.cardName}</span>?
              </p>
            </div>

            <div className="flex items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => setCardToDelete(null)}
                className="flex-1 py-3 rounded-full liquid-glass-btn font-bold text-xs cursor-pointer"
              >
                Cancelar
              </button>

              <button
                type="button"
                disabled={isSubmitting}
                onClick={handleDeleteCard}
                className="flex-1 py-3 rounded-full liquid-glass-btn-danger font-bold text-xs cursor-pointer shadow-lg disabled:opacity-50"
              >
                {isSubmitting ? "Excluindo..." : "Excluir"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
