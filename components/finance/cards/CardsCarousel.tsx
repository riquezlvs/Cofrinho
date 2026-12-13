"use client";

import React, { useEffect, useRef } from "react";
import { ChevronLeft, ChevronRight, CreditCard as CreditCardIcon, Plus } from "lucide-react";
import { CreditCardSummary } from "@/types/finance";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { CreditCardVisual } from "@/components/finance/CreditCardVisual";
import { formatCardLimitDisplay } from "@/lib/cards";

interface CardsCarouselProps {
  cards: CreditCardSummary[];
  activeSlide: number;
  scrollTrigger: number;
  isPrivacyHidden: boolean;
  onSelectSlide: (index: number, shouldScroll?: boolean) => void;
  onAddCard: () => void;
}

export function CardsCarousel({
  cards,
  activeSlide,
  scrollTrigger,
  isPrivacyHidden,
  onSelectSlide,
  onAddCard,
}: CardsCarouselProps) {
  const carouselRef = useRef<HTMLDivElement>(null);
  const lastScrollTriggerRef = useRef(scrollTrigger);

  // Rola suavemente apenas quando a navegação for programática (setas, dots ou tornar padrão)
  useEffect(() => {
    if (scrollTrigger === lastScrollTriggerRef.current) return;
    lastScrollTriggerRef.current = scrollTrigger;

    if (!carouselRef.current || cards.length === 0) return;
    const clampedIndex = Math.min(Math.max(0, activeSlide), cards.length - 1);
    const slideEl = carouselRef.current.children[clampedIndex] as HTMLElement | undefined;
    if (slideEl) {
      slideEl.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
    }
  }, [scrollTrigger, activeSlide, cards.length]);

  const handleScroll = () => {
    const container = carouselRef.current;
    if (!container || cards.length === 0) return;
    const scrollLeft = container.scrollLeft;

    let closestIndex = 0;
    let smallestDistance = Infinity;
    for (let i = 0; i < container.children.length; i++) {
      const child = container.children[i] as HTMLElement;
      const dist = Math.abs(child.offsetLeft - scrollLeft);
      if (dist < smallestDistance) {
        smallestDistance = dist;
        closestIndex = i;
      }
    }

    if (closestIndex !== activeSlide && closestIndex < cards.length) {
      onSelectSlide(closestIndex, false);
    }
  };

  if (cards.length === 0) {
    return (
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
            onClick={onAddCard}
            className="liquid-glass-btn-accent rounded-full px-6 py-3 h-auto font-extrabold text-xs"
          >
            <Plus className="w-4 h-4 stroke-[2.6]" />
            <span>Cadastrar meu primeiro cartão</span>
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Header do Carrossel */}
      <div className="flex items-center justify-between px-1">
        <span className="text-xs font-bold text-zinc-300 flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-lime-400" />
          Cartão {activeSlide + 1} de {cards.length}
        </span>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="icon"
            onClick={() => onSelectSlide(Math.max(0, activeSlide - 1), true)}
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
            onClick={() => onSelectSlide(Math.min(cards.length - 1, activeSlide + 1), true)}
            disabled={activeSlide === cards.length - 1}
            aria-label="Próximo cartão"
            className="liquid-glass-btn text-white"
          >
            <ChevronRight className="w-4 h-4" />
          </Button>
        </div>
      </div>

      {/* Container Deslizável Snap-Scroll */}
      <div
        ref={carouselRef}
        onScroll={handleScroll}
        className="w-full flex gap-3 overflow-x-auto snap-x snap-mandatory no-scrollbar pb-1 pt-0.5 scroll-smooth"
        style={{ scrollSnapType: "x mandatory" }}
      >
        {cards.map((card, idx) => {
          const isSelected = idx === activeSlide;
          return (
            <div
              key={card.id || `card-slide-${idx}`}
              onClick={() => onSelectSlide(idx, true)}
              className={`snap-center shrink-0 w-full transition-all duration-300 cursor-pointer ${
                isSelected ? "opacity-100" : "opacity-65 hover:opacity-90"
              }`}
            >
              <CreditCardVisual
                name={card.cardName}
                limitText={formatCardLimitDisplay(card.limit)}
                closingDay={card.closingDay || 24}
                dueDay={card.dueDay || 1}
                color={card.color || "#ec0000"}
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
          {cards.map((card, dotIdx) => (
            <button
              key={card.id ? `dot-${card.id}` : `dot-${dotIdx}`}
              type="button"
              onClick={() => onSelectSlide(dotIdx, true)}
              aria-label={`Ir para cartão ${dotIdx + 1}`}
              className={`h-2 rounded-full transition-all duration-300 cursor-pointer ${
                dotIdx === activeSlide
                  ? "w-7 bg-lime-400 shadow-[0_0_10px_rgba(204,255,0,0.5)]"
                  : "w-2 bg-white/25 hover:bg-white/50"
              }`}
            />
          ))}
        </div>
      )}
    </div>
  );
}
