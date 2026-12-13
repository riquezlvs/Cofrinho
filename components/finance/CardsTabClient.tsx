"use client";

import React, { useEffect, useState } from "react";
import { AlertCircle } from "lucide-react";
import { CreditCardSummary } from "@/types/finance";
import {
  addCreditCardAction,
  deleteCreditCardAction,
  updateCreditCardAction,
} from "@/app/actions/cards";
import { sortCardsWithDefaultFirst } from "@/lib/cards";
import { CardsOverviewCard } from "@/components/finance/cards/CardsOverviewCard";
import { CardsCarousel } from "@/components/finance/cards/CardsCarousel";
import { ActiveCardDetails } from "@/components/finance/cards/ActiveCardDetails";
import { CardFormModal, CardFormPayload } from "@/components/finance/cards/CardFormModal";
import { DeleteCardDialog } from "@/components/finance/cards/DeleteCardDialog";

interface CardsTabClientProps {
  cards: CreditCardSummary[];
  userName: string;
  isPrivacyHidden: boolean;
  onCardsChange?: (newCards: CreditCardSummary[]) => void;
  onOpenExtratoWithCard?: (cardId: string) => void;
}

export function CardsTabClient({
  cards: initialCards,
  userName,
  isPrivacyHidden,
  onCardsChange,
  onOpenExtratoWithCard,
}: CardsTabClientProps) {
  const [prevInitialCards, setPrevInitialCards] = useState(initialCards);
  const [cards, setCards] = useState<CreditCardSummary[]>(() =>
    sortCardsWithDefaultFirst(initialCards || [])
  );
  if (initialCards !== prevInitialCards) {
    setPrevInitialCards(initialCards);
    setCards(sortCardsWithDefaultFirst(initialCards || []));
  }

  const [activeSlide, setActiveSlide] = useState(0);
  const [scrollTrigger, setScrollTrigger] = useState(0);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingCard, setEditingCard] = useState<CreditCardSummary | null>(null);
  const [cardToDelete, setCardToDelete] = useState<CreditCardSummary | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSettingDefault, setIsSettingDefault] = useState(false);
  const [formError, setFormError] = useState("");
  const [deleteError, setDeleteError] = useState("");
  const [actionError, setActionError] = useState("");

  // Travar scroll da página quando modal estiver aberto e suportar ESC / voltar
  useEffect(() => {
    const hasOverlay = isModalOpen || cardToDelete !== null;
    document.body.style.overflow = hasOverlay ? "hidden" : "";
    document.documentElement.style.overflow = hasOverlay ? "hidden" : "";

    if (!hasOverlay) return;

    const closeAll = () => {
      setIsModalOpen(false);
      setCardToDelete(null);
      document.body.style.overflow = "";
      document.documentElement.style.overflow = "";
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeAll();
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("popstate", closeAll);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("popstate", closeAll);
      document.body.style.overflow = "";
      document.documentElement.style.overflow = "";
    };
  }, [isModalOpen, cardToDelete]);

  const safeActiveSlide = Math.min(Math.max(0, activeSlide), Math.max(0, cards.length - 1));
  const activeCard: CreditCardSummary | undefined = cards[safeActiveSlide];

  const totalLimit = cards.reduce((acc, c) => acc + (c.limit || 0), 0);
  const totalSpent = cards.reduce((acc, c) => acc + (c.spent || 0), 0);
  const totalAvailable = Math.max(0, totalLimit - totalSpent);
  const globalPercentage =
    totalLimit > 0 ? Math.min(100, Math.round((totalSpent / totalLimit) * 100)) : 0;

  const handleSelectSlide = (index: number, shouldScroll = true) => {
    setActiveSlide(index);
    if (shouldScroll) {
      setScrollTrigger((n) => n + 1);
    }
  };

  const openAddModal = () => {
    setEditingCard(null);
    setFormError("");
    setActionError("");
    setIsModalOpen(true);
  };

  const openEditModal = (card: CreditCardSummary) => {
    setEditingCard(card);
    setFormError("");
    setActionError("");
    setIsModalOpen(true);
  };

  const handleSaveCard = async (payload: CardFormPayload) => {
    setFormError("");
    setIsSubmitting(true);

    try {
      if (editingCard?.id) {
        const res = await updateCreditCardAction(editingCard.id, payload);
        if (!res.success) {
          setFormError(res.error || "Não foi possível atualizar o cartão.");
          return;
        }

        const mapped = cards.map((c) => {
          if (c.id === editingCard.id) {
            const spent = c.spent || 0;
            const pct =
              payload.limit > 0 ? Math.min(100, Math.round((spent / payload.limit) * 100)) : 0;
            return {
              ...c,
              cardName: payload.name,
              limit: payload.limit,
              closingDay: payload.closingDay,
              dueDay: payload.dueDay,
              color: payload.color,
              isDefault: payload.isDefault,
              percentage: pct,
            };
          }
          return payload.isDefault ? { ...c, isDefault: false } : c;
        });

        const updatedList = sortCardsWithDefaultFirst(mapped);
        setCards(updatedList);
        onCardsChange?.(updatedList);

        if (payload.isDefault) {
          handleSelectSlide(0, true);
        }
      } else {
        const res = await addCreditCardAction(payload);
        if (!res.success || !res.data) {
          setFormError(res.error || "Não foi possível cadastrar o cartão.");
          return;
        }

        const newCard: CreditCardSummary = res.data;
        const baseList = payload.isDefault
          ? [newCard, ...cards.map((c) => ({ ...c, isDefault: false }))]
          : [...cards, newCard];
        const updatedList = sortCardsWithDefaultFirst(baseList);

        setCards(updatedList);
        onCardsChange?.(updatedList);
        const targetIndex = updatedList.findIndex((c) => c.id === newCard.id);
        handleSelectSlide(targetIndex >= 0 ? targetIndex : 0, true);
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
    if (!card.id || isSettingDefault) return;
    setActionError("");
    setIsSettingDefault(true);
    try {
      const res = await updateCreditCardAction(card.id, { isDefault: true });
      if (!res.success) {
        setActionError(res.error || "Não foi possível definir o cartão como padrão.");
        return;
      }

      const updatedList = sortCardsWithDefaultFirst(
        cards.map((c) => ({
          ...c,
          isDefault: c.id === card.id,
        }))
      );
      setCards(updatedList);
      onCardsChange?.(updatedList);
      handleSelectSlide(0, true);
    } catch (err) {
      console.error("Erro ao definir cartão padrão:", err);
      setActionError("Erro inesperado ao definir o cartão padrão.");
    } finally {
      setIsSettingDefault(false);
    }
  };

  const handleDeleteCard = async () => {
    if (!cardToDelete?.id) return;
    setDeleteError("");
    setIsSubmitting(true);
    try {
      const res = await deleteCreditCardAction(cardToDelete.id);
      if (!res.success) {
        setDeleteError(res.error || "Não foi possível excluir o cartão.");
        return;
      }

      const updatedList = sortCardsWithDefaultFirst(
        cards.filter((c) => c.id !== cardToDelete.id)
      );
      setCards(updatedList);
      onCardsChange?.(updatedList);
      setCardToDelete(null);

      if (safeActiveSlide >= updatedList.length) {
        handleSelectSlide(Math.max(0, updatedList.length - 1), true);
      }
    } catch (err) {
      console.error("Erro ao deletar:", err);
      setDeleteError("Erro inesperado ao excluir o cartão.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="w-full flex flex-col gap-6" data-purpose="cards-management-view">
      <CardsOverviewCard
        cardsCount={cards.length}
        totalSpent={totalSpent}
        totalAvailable={totalAvailable}
        totalLimit={totalLimit}
        globalPercentage={globalPercentage}
        isPrivacyHidden={isPrivacyHidden}
        onAddCard={openAddModal}
      />

      {actionError && (
        <div className="flex items-center gap-2 p-3 rounded-2xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs font-semibold">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      <div className="flex flex-col gap-4 lg:grid lg:grid-cols-12 lg:items-start lg:gap-6">
        <div className="lg:col-span-6 min-w-0">
          <CardsCarousel
            cards={cards}
            activeSlide={safeActiveSlide}
            scrollTrigger={scrollTrigger}
            isPrivacyHidden={isPrivacyHidden}
            onSelectSlide={handleSelectSlide}
            onAddCard={openAddModal}
          />
        </div>

        {activeCard && (
          <div className="lg:col-span-6 min-w-0">
            <ActiveCardDetails
              card={activeCard}
              isPrivacyHidden={isPrivacyHidden}
              isSettingDefault={isSettingDefault}
              onSetDefault={handleSetDefault}
              onEdit={openEditModal}
              onDelete={(card) => {
                setDeleteError("");
                setCardToDelete(card);
              }}
              onOpenExtrato={onOpenExtratoWithCard}
            />
          </div>
        )}
      </div>

      {isModalOpen && (
        <CardFormModal
          key={editingCard?.id || "new-card"}
          editingCard={editingCard}
          defaultIsDefault={cards.length === 0}
          userName={userName}
          isSubmitting={isSubmitting}
          serverError={formError}
          onClose={() => setIsModalOpen(false)}
          onSubmit={handleSaveCard}
        />
      )}

      {cardToDelete && (
        <DeleteCardDialog
          card={cardToDelete}
          isSubmitting={isSubmitting}
          error={deleteError}
          onCancel={() => {
            setDeleteError("");
            setCardToDelete(null);
          }}
          onConfirm={handleDeleteCard}
        />
      )}
    </div>
  );
}
