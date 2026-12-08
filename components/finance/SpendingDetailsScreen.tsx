"use client";

import React, { useMemo, useState } from "react";
import {
  Bike,
  Briefcase,
  Bus,
  Car,
  ChevronDown,
  Coffee,
  CreditCard,
  Dumbbell,
  Eye,
  EyeOff,
  Fuel,
  Gamepad2,
  Gift,
  Globe,
  Heart,
  Home,
  Music,
  Pill,
  Plane,
  ShoppingBag,
  ShoppingCart,
  Smartphone,
  Tag,
  Tv,
  Utensils,
  Wifi,
  Wrench,
  X,
  Zap,
} from "lucide-react";
import {
  CategorySpend,
  ExtratoCategory,
  ExtratoTransaction,
} from "@/types/finance";
import { OverlayScreenShell } from "@/components/ui/OverlayScreenShell";
import { Portal } from "@/components/ui/Portal";
import { SegmentedControl } from "@/components/ui/SegmentedControl";

interface SpendingDetailsScreenProps {
  isOpen: boolean;
  onClose: () => void;
  allTransactions?: ExtratoTransaction[];
  allCategories?: ExtratoCategory[];
  fallbackTotalSpent?: number;
  fallbackCategories?: CategorySpend[];
  isPrivacyHidden: boolean;
  onTogglePrivacy: () => void;
  onViewExtrato?: () => void;
}

const MONTH_NAMES = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];

const MONTH_SHORTS = [
  "JAN",
  "FEV",
  "MAR",
  "ABR",
  "MAI",
  "JUN",
  "JUL",
  "AGO",
  "SET",
  "OUT",
  "NOV",
  "DEZ",
];

const FALLBACK_COLORS = [
  "#ff6b00",
  "#ccff00",
  "#38bdf8",
  "#a855f7",
  "#ec4899",
  "#f59e0b",
  "#22c55e",
];

function formatCurrency(val: number): string {
  return val.toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function CategoryGlyph({
  iconName,
  categoryName,
  size = 18,
  color,
  className = "",
}: {
  iconName?: string;
  categoryName?: string;
  size?: number;
  color?: string;
  className?: string;
}) {
  const key = (iconName || categoryName || "").toLowerCase();
  const props = {
    size,
    strokeWidth: 2,
    style: color ? { color } : undefined,
    className,
  };

  if (key.includes("mercado") || key.includes("cart") || key.includes("alimenta") || key.includes("compra")) {
    return <ShoppingCart {...props} />;
  }
  if (key.includes("food") || key.includes("restaurante") || key.includes("utensils") || key.includes("comida")) {
    return <Utensils {...props} />;
  }
  if (key.includes("cafe") || key.includes("coffee") || key.includes("bebida")) {
    return <Coffee {...props} />;
  }
  if (key.includes("delivery") || key.includes("bike")) {
    return <Bike {...props} />;
  }
  if (key.includes("car") || key.includes("transporte") || key.includes("uber")) {
    return <Car {...props} />;
  }
  if (key.includes("fuel") || key.includes("combust") || key.includes("posto")) {
    return <Fuel {...props} />;
  }
  if (key.includes("bus") || key.includes("onibus")) {
    return <Bus {...props} />;
  }
  if (key.includes("home") || key.includes("moradia") || key.includes("casa") || key.includes("aluguel")) {
    return <Home {...props} />;
  }
  if (key.includes("zap") || key.includes("luz") || key.includes("energia")) {
    return <Zap {...props} />;
  }
  if (key.includes("wifi") || key.includes("internet")) {
    return <Wifi {...props} />;
  }
  if (key.includes("pill") || key.includes("saude") || key.includes("farmacia")) {
    return <Pill {...props} />;
  }
  if (key.includes("heart") || key.includes("bem")) {
    return <Heart {...props} />;
  }
  if (key.includes("dumbbell") || key.includes("academia")) {
    return <Dumbbell {...props} />;
  }
  if (key.includes("music") || key.includes("lazer") || key.includes("stream")) {
    return <Music {...props} />;
  }
  if (key.includes("tv")) {
    return <Tv {...props} />;
  }
  if (key.includes("game")) {
    return <Gamepad2 {...props} />;
  }
  if (key.includes("plane") || key.includes("viagem")) {
    return <Plane {...props} />;
  }
  if (key.includes("bag") || key.includes("shopping")) {
    return <ShoppingBag {...props} />;
  }
  if (key.includes("globe") || key.includes("online")) {
    return <Globe {...props} />;
  }
  if (key.includes("smartphone") || key.includes("eletron")) {
    return <Smartphone {...props} />;
  }
  if (key.includes("wrench") || key.includes("manuten")) {
    return <Wrench {...props} />;
  }
  if (key.includes("gift") || key.includes("presente")) {
    return <Gift {...props} />;
  }
  if (key.includes("briefcase") || key.includes("trabalho")) {
    return <Briefcase {...props} />;
  }
  if (key.includes("credit") || key.includes("cartao")) {
    return <CreditCard {...props} />;
  }
  return <Tag {...props} />;
}

interface CategoryItemData {
  id: string;
  name: string;
  color: string;
  icon?: string;
  amount: number;
  percentage: number;
  parentId?: string | null;
}

interface GroupItemData {
  id: string;
  name: string;
  color: string;
  icon?: string;
  amount: number;
  percentage: number;
  subcategories: CategoryItemData[];
}

interface BubblePlacement {
  item: CategoryItemData;
  diameter: number;
  left: number; // % or px offset from center
  top: number;  // px offset from center
}

function computeBubblePlacements(items: CategoryItemData[]): BubblePlacement[] {
  if (items.length === 0) return [];
  const topItems = items.slice(0, 6);

  if (topItems.length === 1) {
    return [{ item: topItems[0], diameter: 156, left: 0, top: 0 }];
  }

  // Escala diâmetros iniciais proporcionais (maiores para 2-3 categorias, como no anexo)
  const maxD = topItems.length <= 3 ? 164 : 132;
  const minD = topItems.length <= 3 ? 104 : 74;
  const maxPct = Math.max(...topItems.map((i) => i.percentage), 1);
  const radii = topItems.map((item) => {
    const ratio = item.percentage / maxPct;
    return (minD + ratio * (maxD - minD)) / 2;
  });

  const gap = 8;
  const placed: { x: number; y: number; r: number }[] = [{ x: 0, y: 0, r: radii[0] }];

  for (let i = 1; i < topItems.length; i++) {
    const r = radii[i];
    let bestPos = { x: 0, y: 0 };
    let bestDistSq = Infinity;

    // Testa posições tangentes ao redor de cada círculo já posicionado
    for (let j = 0; j < placed.length; j++) {
      const anchor = placed[j];
      const dist = anchor.r + r + gap;

      for (let step = 0; step < 36; step++) {
        const angle = (step * Math.PI * 2) / 36 - Math.PI / 6;
        const cx = anchor.x + Math.cos(angle) * dist;
        const cy = anchor.y + Math.sin(angle) * dist;

        let overlaps = false;
        for (let k = 0; k < placed.length; k++) {
          const other = placed[k];
          const dx = cx - other.x;
          const dy = cy - other.y;
          const minDist = r + other.r + gap - 0.5;
          if (dx * dx + dy * dy < minDist * minDist) {
            overlaps = true;
            break;
          }
        }

        if (!overlaps) {
          // Prefere posições mais próximas do centro e levemente mais horizontais
          const score = cx * cx * 0.75 + cy * cy * 1.25;
          if (score < bestDistSq) {
            bestDistSq = score;
            bestPos = { x: cx, y: cy };
          }
        }
      }
    }

    placed.push({ x: bestPos.x, y: bestPos.y, r });
  }

  // Centraliza o conjunto e garante que caiba dentro de 320x220px sem cortar
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of placed) {
    minX = Math.min(minX, p.x - p.r);
    maxX = Math.max(maxX, p.x + p.r);
    minY = Math.min(minY, p.y - p.r);
    maxY = Math.max(maxY, p.y + p.r);
  }

  const width = maxX - minX;
  const height = maxY - minY;
  const centerX = (minX + maxX) / 2;
  const centerY = (minY + maxY) / 2;

  const maxW = 320;
  const maxH = 220;
  const scale = Math.min(1, maxW / Math.max(width, 1), maxH / Math.max(height, 1));

  return topItems.map((item, idx) => ({
    item,
    diameter: Math.round(placed[idx].r * 2 * scale),
    left: Math.round((placed[idx].x - centerX) * scale),
    top: Math.round((placed[idx].y - centerY) * scale),
  }));
}

export function SpendingDetailsScreen({
  isOpen,
  onClose,
  allTransactions = [],
  allCategories = [],
  fallbackTotalSpent = 0,
  fallbackCategories = [],
  isPrivacyHidden,
  onTogglePrivacy,
  onViewExtrato,
}: SpendingDetailsScreenProps) {
  const now = useMemo(() => new Date(), []);
  const [selectedYear, setSelectedYear] = useState(now.getFullYear());
  const [selectedMonthIdx, setSelectedMonthIdx] = useState(now.getMonth());
  const [activeTab, setActiveTab] = useState<"categorias" | "grupos">("categorias");
  const [expandedGroupId, setExpandedGroupId] = useState<string | null | undefined>(undefined);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const [detailTarget, setDetailTarget] = useState<
    | { kind: "category"; category: CategoryItemData }
    | { kind: "group"; group: GroupItemData }
    | null
  >(null);
  const [detailMonthIdx, setDetailMonthIdx] = useState<number>(6);
  const [groupDetailTab, setGroupDetailTab] = useState<"lancamentos" | "subcategorias">("lancamentos");
  const [expandedDetailSubId, setExpandedDetailSubId] = useState<string | null | undefined>(undefined);

  const openCategoryDetail = (cat: CategoryItemData) => {
    setSelectedCategoryId(cat.id);
    setDetailTarget({ kind: "category", category: cat });
    setDetailMonthIdx(6);
  };

  const openGroupDetail = (grp: GroupItemData) => {
    setDetailTarget({ kind: "group", group: grp });
    setDetailMonthIdx(6);
    setGroupDetailTab("lancamentos");
    setExpandedDetailSubId(undefined);
  };

  const handlePrevMonth = () => {
    setSelectedCategoryId(null);
    if (selectedMonthIdx === 0) {
      setSelectedMonthIdx(11);
      setSelectedYear((y) => y - 1);
    } else {
      setSelectedMonthIdx((m) => m - 1);
    }
  };

  const isCurrentMonth =
    selectedYear === now.getFullYear() && selectedMonthIdx === now.getMonth();

  const { totalSpent, categoryItems, groupItems } = useMemo(() => {
    const prefix = `${selectedYear}-${String(selectedMonthIdx + 1).padStart(2, "0")}`;

    const categoryById = new Map<string, ExtratoCategory>();
    const categoryByName = new Map<string, ExtratoCategory>();
    for (const c of allCategories) {
      categoryById.set(c.id, c);
      categoryByName.set(c.name.trim().toLowerCase(), c);
    }

    const monthExpenses = allTransactions.filter((tx) => {
      if (tx.type !== "expense" || tx.isHidden) return false;
      const dateStr = (tx.dateGroup || tx.transactionDate || "").split("T")[0];
      return dateStr.startsWith(prefix);
    });

    if (monthExpenses.length === 0 && isCurrentMonth && fallbackCategories.length > 0) {
      const total = fallbackTotalSpent > 0
        ? fallbackTotalSpent
        : fallbackCategories.reduce((s, c) => s + c.amount, 0);

      const catItems: CategoryItemData[] = fallbackCategories.map((c, idx) => ({
        id: `fallback-cat-${idx}`,
        name: c.name,
        color: c.color || FALLBACK_COLORS[idx % FALLBACK_COLORS.length],
        amount: c.amount,
        percentage: c.percentage,
      }));

      const grpItems: GroupItemData[] = catItems.map((c) => ({
        id: `grp-${c.id}`,
        name: c.name,
        color: c.color,
        amount: c.amount,
        percentage: c.percentage,
        subcategories: [c],
      }));

      return {
        totalSpent: total,
        categoryItems: catItems,
        groupItems: grpItems,
      };
    }

    const total = Number(
      monthExpenses.reduce((sum, tx) => sum + Number(tx.amount || 0), 0).toFixed(2)
    );

    const catMap = new Map<
      string,
      {
        id: string;
        name: string;
        color: string;
        icon?: string;
        amount: number;
        parentId?: string | null;
      }
    >();

    monthExpenses.forEach((tx, idx) => {
      const matchedCat =
        (tx.categoryId && categoryById.get(tx.categoryId)) ||
        (tx.categoryName && categoryByName.get(tx.categoryName.trim().toLowerCase())) ||
        undefined;

      const catId = matchedCat?.id || tx.categoryId || tx.categoryName || `cat-${idx}`;
      const catName = matchedCat?.name || tx.categoryName || "Outros";
      const catColor =
        matchedCat?.color ||
        tx.categoryColor ||
        FALLBACK_COLORS[catMap.size % FALLBACK_COLORS.length];
      const catIcon = matchedCat?.icon || tx.categoryIcon;
      const parentId = matchedCat?.parentId || null;

      const existing = catMap.get(catId);
      if (existing) {
        existing.amount = Number((existing.amount + Number(tx.amount || 0)).toFixed(2));
      } else {
        catMap.set(catId, {
          id: catId,
          name: catName,
          color: catColor,
          icon: catIcon,
          amount: Number(Number(tx.amount || 0).toFixed(2)),
          parentId,
        });
      }
    });

    const sortedCats: CategoryItemData[] = Array.from(catMap.values())
      .filter((c) => c.amount > 0)
      .sort((a, b) => b.amount - a.amount)
      .map((c) => ({
        ...c,
        percentage: total > 0 ? Math.round((c.amount / total) * 100) : 0,
      }));

    // Agrupamento por categoria pai (Grupos)
    const grpMap = new Map<
      string,
      {
        id: string;
        name: string;
        color: string;
        icon?: string;
        amount: number;
        subcategories: CategoryItemData[];
      }
    >();

    for (const cat of sortedCats) {
      const parentCat = cat.parentId ? categoryById.get(cat.parentId) : undefined;
      const grpId = parentCat ? parentCat.id : cat.id;
      const grpName = parentCat ? parentCat.name : cat.name;
      const grpColor = parentCat?.color || cat.color;
      const grpIcon = parentCat?.icon || cat.icon;

      const existingGrp = grpMap.get(grpId);
      if (existingGrp) {
        existingGrp.amount = Number((existingGrp.amount + cat.amount).toFixed(2));
        existingGrp.subcategories.push(cat);
      } else {
        grpMap.set(grpId, {
          id: grpId,
          name: grpName,
          color: grpColor,
          icon: grpIcon,
          amount: cat.amount,
          subcategories: [cat],
        });
      }
    }

    const sortedGroups: GroupItemData[] = Array.from(grpMap.values())
      .sort((a, b) => b.amount - a.amount)
      .map((g) => ({
        ...g,
        percentage: total > 0 ? Math.round((g.amount / total) * 100) : 0,
      }));

    return {
      totalSpent: total,
      categoryItems: sortedCats,
      groupItems: sortedGroups,
    };
  }, [
    allTransactions,
    allCategories,
    selectedYear,
    selectedMonthIdx,
    isCurrentMonth,
    fallbackCategories,
    fallbackTotalSpent,
  ]);

  const bubbles = useMemo(() => computeBubblePlacements(categoryItems), [categoryItems]);

  // Cálculos do Donut SVG (Grupos)
  const donutSegments = useMemo(() => {
    const radius = 84;
    const circumference = 2 * Math.PI * radius;
    if (groupItems.length === 0 || totalSpent <= 0) return [];

    if (groupItems.length === 1) {
      // Anel quase completo com pequena abertura no topo (como na referência)
      const arcLen = circumference * 0.96;
      return [
        {
          id: groupItems[0].id,
          color: groupItems[0].color,
          dashArray: `${arcLen.toFixed(2)} ${(circumference - arcLen).toFixed(2)}`,
          dashOffset: 0,
          rotation: -82,
        },
      ];
    }

    const gap = 14;
    const usableCirc = Math.max(10, circumference - gap * groupItems.length);
    let offset = 0;

    return groupItems.map((g) => {
      const share = g.amount / totalSpent;
      const arcLen = Math.max(8, share * usableCirc);
      const seg = {
        id: g.id,
        color: g.color,
        dashArray: `${arcLen.toFixed(2)} ${(circumference - arcLen).toFixed(2)}`,
        dashOffset: -offset,
        rotation: -85,
      };
      offset += arcLen + gap;
      return seg;
    });
  }, [groupItems, totalSpent]);

  const monthLabel = `${MONTH_NAMES[selectedMonthIdx]} ${selectedYear}`;

  const detailData = useMemo(() => {
    if (!detailTarget) return null;

    const categoryById = new Map<string, ExtratoCategory>();
    const categoryByName = new Map<string, ExtratoCategory>();
    for (const c of allCategories) {
      categoryById.set(c.id, c);
      categoryByName.set(c.name.trim().toLowerCase(), c);
    }

    const isCategory = detailTarget.kind === "category";
    const targetItem = isCategory ? detailTarget.category : detailTarget.group;

    const parentCat =
      isCategory && detailTarget.category.parentId
        ? categoryById.get(detailTarget.category.parentId)
        : undefined;

    const groupSubIds = !isCategory
      ? new Set(detailTarget.group.subcategories.map((s) => s.id))
      : null;
    const groupSubNames = !isCategory
      ? new Set(detailTarget.group.subcategories.map((s) => s.name.trim().toLowerCase()))
      : null;

    const matchesTx = (tx: ExtratoTransaction) => {
      if (isCategory) {
        const matchesId = tx.categoryId && tx.categoryId === detailTarget.category.id;
        const matchesName =
          (tx.categoryName || "").trim().toLowerCase() ===
          detailTarget.category.name.trim().toLowerCase();
        return Boolean(matchesId || matchesName);
      }

      if (tx.categoryId && groupSubIds?.has(tx.categoryId)) return true;
      const txCatName = (tx.categoryName || "").trim().toLowerCase();
      if (txCatName && groupSubNames?.has(txCatName)) return true;
      const matchedCat =
        (tx.categoryId && categoryById.get(tx.categoryId)) ||
        (txCatName ? categoryByName.get(txCatName) : undefined);
      if (matchedCat?.parentId && matchedCat.parentId === detailTarget.group.id) {
        return true;
      }
      return (
        (tx.categoryId && tx.categoryId === detailTarget.group.id) ||
        txCatName === detailTarget.group.name.trim().toLowerCase()
      );
    };

    const months: {
      prefix: string;
      shortLabel: string;
      fullLabel: string;
      amount: number;
      txs: ExtratoTransaction[];
    }[] = [];

    for (let offset = -6; offset <= 0; offset++) {
      const d = new Date(selectedYear, selectedMonthIdx + offset, 1);
      const y = d.getFullYear();
      const m = d.getMonth();
      const prefix = `${y}-${String(m + 1).padStart(2, "0")}`;

      const monthTxs = allTransactions.filter((tx) => {
        if (tx.type !== "expense" || tx.isHidden) return false;
        const dateStr = tx.dateGroup || tx.transactionDate || "";
        if (!dateStr.startsWith(prefix)) return false;
        return matchesTx(tx);
      });

      const sum = monthTxs.reduce((acc, t) => acc + Number(t.amount || 0), 0);
      months.push({
        prefix,
        shortLabel: MONTH_SHORTS[m],
        fullLabel: `${MONTH_NAMES[m]} ${y}`,
        amount: Number(sum.toFixed(2)),
        txs: monthTxs,
      });
    }

    const activeMonth = months[detailMonthIdx] || months[months.length - 1];
    if (
      detailMonthIdx === 6 &&
      activeMonth.amount === 0 &&
      targetItem.amount > 0
    ) {
      activeMonth.amount = targetItem.amount;
    }

    const maxAmount = Math.max(...months.map((m) => m.amount), 1);

    // Subcategorias do mês selecionado com suas transações (usado quando detailTarget.kind === "group")
    let activeSubcategories: (CategoryItemData & { txs: ExtratoTransaction[] })[] = [];
    if (!isCategory) {
      const subMap = new Map<string, CategoryItemData & { txs: ExtratoTransaction[] }>();
      for (const tx of activeMonth.txs) {
        const matchedCat =
          (tx.categoryId && categoryById.get(tx.categoryId)) ||
          (tx.categoryName && categoryByName.get(tx.categoryName.trim().toLowerCase())) ||
          undefined;
        const subId = matchedCat?.id || tx.categoryId || tx.categoryName || "sub";
        const subName = matchedCat?.name || tx.categoryName || detailTarget.group.name;
        const existing = subMap.get(subId);
        if (existing) {
          existing.amount = Number((existing.amount + Number(tx.amount || 0)).toFixed(2));
          existing.txs.push(tx);
        } else {
          subMap.set(subId, {
            id: subId,
            name: subName,
            color: matchedCat?.color || tx.categoryColor || detailTarget.group.color,
            icon: matchedCat?.icon || tx.categoryIcon || detailTarget.group.icon,
            amount: Number(tx.amount || 0),
            percentage: 0,
            parentId: matchedCat?.parentId || detailTarget.group.id,
            txs: [tx],
          });
        }
      }
      if (subMap.size === 0 && detailMonthIdx === 6) {
        activeSubcategories = detailTarget.group.subcategories.map((s) => ({
          ...s,
          txs: [],
        }));
      } else {
        const totalSub = activeMonth.amount || 1;
        activeSubcategories = Array.from(subMap.values())
          .sort((a, b) => b.amount - a.amount)
          .map((s) => ({
            ...s,
            percentage: Math.round((s.amount / totalSub) * 100),
          }));
      }
    }

    return {
      isCategory,
      targetItem,
      parentCat,
      months,
      activeMonth,
      maxAmount,
      activeSubcategories,
    };
  }, [detailTarget, allCategories, allTransactions, selectedYear, selectedMonthIdx, detailMonthIdx]);

  return (
    <OverlayScreenShell
      isOpen={isOpen}
      onClose={onClose}
      ariaLabel="Detalhes de gastos do mês"
      isPrivacyHidden={isPrivacyHidden}
      onTogglePrivacy={onTogglePrivacy}
      ambientVariant="none"
      centerSlot={
        <button
          type="button"
          onClick={handlePrevMonth}
          title="Alternar mês"
          className="ml-auto bg-zinc-900/90 hover:bg-zinc-800 border border-white/[0.08] rounded-full px-4 py-2 text-xs sm:text-sm font-semibold text-white transition-colors cursor-pointer truncate"
        >
          {monthLabel}
        </button>
      }
    >
          {/* Scrollable Body */}
          <div className="flex-1 overflow-y-auto px-4 sm:px-5 pb-10 flex flex-col gap-5">
            {activeTab === "categorias" ? (
              <>
                {/* Resumo do Mês */}
                <div className="pt-2">
                  <p className="text-sm font-medium text-zinc-400">
                    Gastos no mês de {MONTH_NAMES[selectedMonthIdx]}
                  </p>
                  <p
                    className={`text-3xl font-extrabold tracking-tight text-white mt-0.5 ${
                      isPrivacyHidden ? "balance-blur" : ""
                    }`}
                  >
                    R$ {formatCurrency(totalSpent)}
                  </p>
                </div>

                {/* Gráfico de Bolhas Proporcionais */}
                <div className="relative w-full h-[260px] shrink-0 overflow-hidden flex items-center justify-center">
                  {bubbles.length > 0 ? (
                    bubbles.map((b) => {
                      const isSelected = selectedCategoryId === b.item.id;
                      return (
                        <button
                          key={b.item.id}
                          type="button"
                          onClick={() => openCategoryDetail(b.item)}
                          style={{
                            width: `${b.diameter}px`,
                            height: `${b.diameter}px`,
                            transform: `translate(${b.left}px, ${b.top}px)`,
                            backgroundColor: `${b.item.color}24`,
                            borderColor: isSelected
                              ? b.item.color
                              : `${b.item.color}80`,
                          }}
                          className="absolute rounded-full border-[1.5px] flex flex-col items-center justify-center gap-1 transition-all duration-300 hover:scale-105 cursor-pointer shadow-lg"
                        >
                          <CategoryGlyph
                            iconName={b.item.icon}
                            categoryName={b.item.name}
                            size={b.diameter >= 135 ? 28 : b.diameter >= 100 ? 22 : 16}
                            color={b.item.color}
                          />
                          <span
                            className={`${
                              b.diameter >= 135 ? "text-xl" : "text-base"
                            } font-semibold`}
                            style={{ color: b.item.color }}
                          >
                            {b.item.percentage}%
                          </span>
                        </button>
                      );
                    })
                  ) : (
                    <div className="w-36 h-36 rounded-full border border-dashed border-white/15 flex flex-col items-center justify-center text-center px-4">
                      <span className="text-xs text-zinc-500">
                        Sem gastos neste mês
                      </span>
                    </div>
                  )}
                </div>
              </>
            ) : (
              /* Aba Grupos: Gráfico Donut com Pontas Arredondadas */
              <div className="relative w-full py-3 flex items-center justify-center">
                <div className="relative w-[240px] h-[240px] flex items-center justify-center">
                  <svg className="w-full h-full" viewBox="0 0 220 220">
                    <circle
                      cx="110"
                      cy="110"
                      r="84"
                      fill="none"
                      stroke="rgba(255,255,255,0.08)"
                      strokeWidth="20"
                    />
                    {donutSegments.map((seg) => (
                      <circle
                        key={seg.id}
                        cx="110"
                        cy="110"
                        r="84"
                        fill="none"
                        stroke={seg.color}
                        strokeWidth="20"
                        strokeDasharray={seg.dashArray}
                        strokeDashoffset={seg.dashOffset}
                        strokeLinecap="round"
                        transform={`rotate(${seg.rotation} 110 110)`}
                        className="transition-all duration-500"
                      />
                    ))}
                  </svg>

                  <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-6">
                    <span
                      className={`text-2xl sm:text-[26px] font-extrabold tracking-tight text-white ${
                        isPrivacyHidden ? "balance-blur" : ""
                      }`}
                    >
                      R$ {Math.round(totalSpent).toLocaleString("pt-BR")}
                    </span>
                    <span className="text-xs text-zinc-400 mt-0.5">
                      gastos esse mês
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Controle Segmentado: Categorias | Grupos */}
            <SegmentedControl
              options={[
                { value: "categorias", label: "Categorias" },
                { value: "grupos", label: "Grupos" },
              ]}
              value={activeTab}
              onChange={(tab) => setActiveTab(tab)}
              className="shrink-0"
              variant="solid"
            />

            {/* Lista Detalhada (fundo transparente) */}
            {activeTab === "categorias" ? (
              <div className="flex flex-col gap-1">
                {categoryItems.length > 0 ? (
                  categoryItems.map((cat) => {
                    const isHighlighted = selectedCategoryId === cat.id;
                    return (
                      <div
                        key={cat.id}
                        onClick={() => openCategoryDetail(cat)}
                        className={`flex items-center justify-between px-1 py-2.5 rounded-xl transition-colors cursor-pointer ${
                          isHighlighted
                            ? "bg-white/[0.06]"
                            : "hover:bg-white/[0.03]"
                        }`}
                      >
                        <div className="flex items-center gap-3.5 min-w-0">
                          <div className="w-10 h-10 rounded-full bg-zinc-900 border border-white/[0.08] flex items-center justify-center shrink-0">
                            <CategoryGlyph
                              iconName={cat.icon}
                              categoryName={cat.name}
                              size={18}
                              color={cat.color}
                            />
                          </div>
                          <div className="flex flex-col min-w-0">
                            <span className="text-sm font-semibold text-white truncate">
                              {cat.name}
                            </span>
                            <span className="text-xs text-zinc-400">
                              {cat.percentage}%
                            </span>
                          </div>
                        </div>

                        <span
                          className={`text-sm font-semibold text-white shrink-0 ml-3 ${
                            isPrivacyHidden ? "balance-blur" : ""
                          }`}
                        >
                          R$ {formatCurrency(cat.amount)}
                        </span>
                      </div>
                    );
                  })
                ) : (
                  <p className="text-center text-sm text-zinc-500 py-6">
                    Nenhuma despesa registrada neste mês.
                  </p>
                )}
              </div>
            ) : (
              /* Aba Grupos: Cards Expansíveis */
              <div className="flex flex-col gap-3 pt-1">
                {groupItems.length > 0 ? (
                  groupItems.map((grp, grpIdx) => {
                    const isExpanded =
                      expandedGroupId !== undefined
                        ? expandedGroupId === grp.id
                        : grpIdx === 0;
                    return (
                      <div
                        key={grp.id}
                        className="rounded-[22px] bg-[#141417] border border-white/[0.08] overflow-hidden"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedGroupId(isExpanded ? null : grp.id)
                          }
                          aria-expanded={isExpanded}
                          className="w-full px-4 py-3.5 flex items-center justify-between hover:bg-white/[0.03] transition-colors cursor-pointer"
                        >
                          <div className="flex items-center gap-3.5 min-w-0">
                            <div
                              className="w-10 h-10 rounded-full flex items-center justify-center shrink-0 text-white shadow-sm"
                              style={{ backgroundColor: grp.color }}
                            >
                              <CategoryGlyph
                                iconName={grp.icon}
                                categoryName={grp.name}
                                size={18}
                                color="#ffffff"
                              />
                            </div>
                            <div className="flex flex-col items-start min-w-0">
                              <span className="text-sm font-semibold text-white truncate">
                                {grp.name}
                              </span>
                              <span className="text-xs text-zinc-400">
                                {grp.percentage}%
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0 ml-3">
                            <span
                              className={`text-sm font-semibold text-white ${
                                isPrivacyHidden ? "balance-blur" : ""
                              }`}
                            >
                              R$ {formatCurrency(grp.amount)}
                            </span>
                            <ChevronDown
                              className={`w-4 h-4 text-zinc-400 transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                                isExpanded ? "rotate-180" : "rotate-0"
                              }`}
                            />
                          </div>
                        </button>

                        <div
                          className={`grid transition-[grid-template-rows,opacity] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                            isExpanded
                              ? "grid-rows-[1fr] opacity-100"
                              : "grid-rows-[0fr] opacity-0 pointer-events-none"
                          }`}
                        >
                          <div className="overflow-hidden">
                            <div className="border-t border-white/[0.06] px-4 pt-2 pb-1 flex flex-col">
                              {grp.subcategories.map((sub) => (
                                <div
                                  key={sub.id}
                                  className="flex items-center justify-between py-2.5"
                                >
                                  <div className="flex items-center gap-3 min-w-0">
                                    <div className="w-9 h-9 rounded-full bg-zinc-900 border border-white/[0.08] flex items-center justify-center shrink-0">
                                      <CategoryGlyph
                                        iconName={sub.icon}
                                        categoryName={sub.name}
                                        size={16}
                                        color={sub.color}
                                      />
                                    </div>
                                    <span className="text-sm font-medium text-zinc-200 truncate">
                                      {sub.name}
                                    </span>
                                  </div>
                                  <span
                                    className={`text-sm font-semibold text-white shrink-0 ml-3 ${
                                      isPrivacyHidden ? "balance-blur" : ""
                                    }`}
                                  >
                                    R$ {formatCurrency(sub.amount)}
                                  </span>
                                </div>
                              ))}

                              <button
                                type="button"
                                onClick={() => openGroupDetail(grp)}
                                className="w-full py-3 mt-1 text-center text-xs font-semibold text-zinc-200 hover:text-white transition-colors cursor-pointer"
                              >
                                Ver detalhes
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <p className="text-center text-sm text-zinc-500 py-6">
                    Nenhum grupo de despesas neste mês.
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Tela de Especificação da Categoria ou Grupo */}
          {detailTarget && detailData && (
            <Portal>
              <div
                className="fixed inset-0 z-[120] flex justify-center bg-black/80 backdrop-blur-md animate-in fade-in duration-200"
                role="dialog"
                aria-modal="true"
                aria-label={detailData.targetItem.name}
              >
                <div className="w-full max-w-full sm:max-w-[440px] md:max-w-[460px] h-full sm:h-[calc(100vh-3rem)] sm:my-6 bg-black text-white flex flex-col relative sm:rounded-[44px] sm:border sm:border-zinc-800/80 overflow-hidden shadow-2xl">
                  {/* Top Header: Botão X à esquerda + Olho à direita */}
                  <header className="px-4 sm:px-5 pt-4 pb-3 flex items-center justify-between shrink-0">
                    <button
                      type="button"
                      onClick={() => setDetailTarget(null)}
                      aria-label="Fechar detalhes"
                      className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/15 flex items-center justify-center text-white transition-colors cursor-pointer"
                    >
                      <X className="w-5 h-5" />
                    </button>

                    <button
                      type="button"
                      onClick={onTogglePrivacy}
                      aria-label={isPrivacyHidden ? "Mostrar valores" : "Ocultar valores"}
                      className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/15 flex items-center justify-center text-white transition-colors cursor-pointer"
                    >
                      {isPrivacyHidden ? (
                        <EyeOff className="w-5 h-5" />
                      ) : (
                        <Eye className="w-5 h-5" />
                      )}
                    </button>
                  </header>

                  {/* Scrollable Content */}
                  <div className="flex-1 overflow-y-auto px-4 sm:px-5 pb-8 flex flex-col gap-6">
                    {/* Hero */}
                    <div className="pt-1 flex flex-col items-start">
                      <div className="flex items-center gap-3">
                        {detailData.isCategory ? (
                          <div className="w-10 h-10 rounded-full bg-zinc-900 border border-white/[0.08] flex items-center justify-center shrink-0">
                            <CategoryGlyph
                              iconName={detailData.targetItem.icon}
                              categoryName={detailData.targetItem.name}
                              size={18}
                              color={detailData.targetItem.color}
                            />
                          </div>
                        ) : (
                          <div
                            className="w-10 h-10 rounded-full flex items-center justify-center shrink-0 shadow-sm"
                            style={{ backgroundColor: detailData.targetItem.color }}
                          >
                            <CategoryGlyph
                              iconName={detailData.targetItem.icon}
                              categoryName={detailData.targetItem.name}
                              size={18}
                              color="#ffffff"
                            />
                          </div>
                        )}
                        <h2 className="text-lg font-bold text-white">
                          {detailData.targetItem.name}
                        </h2>
                      </div>

                      <p
                        className={`text-4xl font-extrabold tracking-tight text-white mt-3 ${
                          isPrivacyHidden ? "balance-blur" : ""
                        }`}
                      >
                        R$ {formatCurrency(detailData.activeMonth.amount)}
                      </p>

                      <p className="text-sm text-zinc-400 mt-1">
                        Gastos em {detailData.activeMonth.fullLabel}
                      </p>

                      {detailData.isCategory && (
                        <div className="mt-2.5 inline-flex items-center gap-2 px-3 py-1 rounded-full bg-zinc-900 border border-white/[0.08]">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{
                              backgroundColor:
                                detailData.parentCat?.color || detailData.targetItem.color,
                            }}
                          />
                          <span className="text-xs font-medium text-zinc-200">
                            {detailData.parentCat?.name || detailData.targetItem.name}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Gráfico de 7 Meses */}
                    <div className="grid grid-cols-7 gap-2 pt-2 items-end h-48">
                      {detailData.months.map((m, idx) => {
                        const isSelected = detailMonthIdx === idx;
                        const hasAmount = m.amount > 0;
                        const barHeight = hasAmount
                          ? Math.max(
                              32,
                              Math.round((m.amount / detailData.maxAmount) * 152)
                            )
                          : 32;

                        return (
                          <button
                            key={m.prefix}
                            type="button"
                            onClick={() => setDetailMonthIdx(idx)}
                            className="flex flex-col items-center justify-end gap-2.5 h-full cursor-pointer group"
                            title={`${m.fullLabel}: R$ ${formatCurrency(m.amount)}`}
                          >
                            <div className="w-full flex-1 flex items-end justify-center">
                              {hasAmount ? (
                                <div
                                  className={`w-8 sm:w-9 rounded-full transition-all duration-300 ${
                                    isSelected
                                      ? "opacity-100"
                                      : "opacity-55 group-hover:opacity-85"
                                  }`}
                                  style={{
                                    height: `${barHeight}px`,
                                    backgroundColor: detailData.targetItem.color,
                                  }}
                                />
                              ) : (
                                <div
                                  className={`w-8 h-8 rounded-full border border-dashed transition-colors ${
                                    isSelected
                                      ? "border-zinc-400"
                                      : "border-zinc-700/80 group-hover:border-zinc-500"
                                  }`}
                                />
                              )}
                            </div>

                            <span
                              className={`text-[11px] font-medium ${
                                isSelected ? "text-white font-semibold" : "text-zinc-500"
                              }`}
                            >
                              {m.shortLabel}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    {/* Segmented Control exclusivo quando aberto via "Ver detalhes" de Grupos */}
                    {!detailData.isCategory && (
                      <SegmentedControl
                        options={[
                          { value: "lancamentos", label: "Últimos lançamentos" },
                          { value: "subcategorias", label: "Subcategorias" },
                        ]}
                        value={groupDetailTab}
                        onChange={(tab) => setGroupDetailTab(tab)}
                        variant="solid"
                      />
                    )}

                    {/* Conteúdo: Lançamentos ou Subcategorias */}
                    {detailData.isCategory || groupDetailTab === "lancamentos" ? (
                      <div className="flex flex-col gap-2">
                        {detailData.activeMonth.txs.length > 0 ? (
                          detailData.activeMonth.txs.map((tx) => {
                            const dateParts = (tx.dateGroup || tx.transactionDate || "")
                              .split("T")[0]
                              .split("-");
                            const monthIdx =
                              dateParts.length === 3 ? parseInt(dateParts[1], 10) - 1 : -1;
                            const dayNum =
                              dateParts.length === 3 ? parseInt(dateParts[2], 10) : 0;
                            const txDateLabel =
                              monthIdx >= 0 && dayNum > 0
                                ? `${MONTH_NAMES[monthIdx]} ${dayNum}`
                                : tx.formattedDate || "";
                            const txCatName = tx.categoryName || detailData.targetItem.name;
                            const txCatColor = tx.categoryColor || detailData.targetItem.color;
                            const txCatIcon = tx.categoryIcon || detailData.targetItem.icon;

                            return (
                              <div
                                key={tx.id}
                                className="flex items-center justify-between py-2.5 px-1"
                              >
                                <div className="flex items-center gap-3.5 min-w-0">
                                  <div className="w-10 h-10 rounded-full bg-zinc-900 border border-white/[0.08] flex items-center justify-center shrink-0">
                                    <CategoryGlyph
                                      iconName={txCatIcon}
                                      categoryName={txCatName}
                                      size={18}
                                      color={txCatColor}
                                    />
                                  </div>
                                  <div className="flex flex-col min-w-0">
                                    <span className="text-sm font-bold text-white truncate">
                                      {tx.title}
                                    </span>
                                    <span className="text-xs text-zinc-400 truncate">
                                      {txDateLabel} • {txCatName}
                                    </span>
                                    <span className="text-xs text-zinc-500 truncate">
                                      {tx.accountOrCard || tx.accountName || "Carteira"}
                                    </span>
                                  </div>
                                </div>

                                <span
                                  className={`text-sm font-bold text-[#ff5252] shrink-0 ml-3 ${
                                    isPrivacyHidden ? "balance-blur" : ""
                                  }`}
                                >
                                  -R$ {formatCurrency(Number(tx.amount || 0))}
                                </span>
                              </div>
                            );
                          })
                        ) : (
                          <p className="text-xs text-zinc-500 py-4 text-center">
                            Nenhum lançamento encontrado em {detailData.activeMonth.fullLabel}.
                          </p>
                        )}
                      </div>
                    ) : (
                      <div className="flex flex-col gap-3">
                        {detailData.activeSubcategories.length > 0 ? (
                          detailData.activeSubcategories.map((sub, subIdx) => {
                            const isSubExpanded =
                              expandedDetailSubId !== undefined
                                ? expandedDetailSubId === sub.id
                                : subIdx === 0;
                            return (
                              <div
                                key={sub.id}
                                className="rounded-[22px] bg-[#141417] border border-white/[0.08] overflow-hidden"
                              >
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedDetailSubId(isSubExpanded ? null : sub.id)
                                  }
                                  aria-expanded={isSubExpanded}
                                  className="w-full px-4 py-3.5 flex items-center justify-between hover:bg-white/[0.03] transition-colors cursor-pointer"
                                >
                                  <div className="flex items-center gap-3.5 min-w-0">
                                    <div className="w-10 h-10 rounded-full flex items-center justify-center shrink-0">
                                      <CategoryGlyph
                                        iconName={sub.icon}
                                        categoryName={sub.name}
                                        size={20}
                                        color={sub.color}
                                      />
                                    </div>
                                    <div className="flex flex-col items-start min-w-0">
                                      <span className="text-sm font-semibold text-white truncate">
                                        {sub.name}
                                      </span>
                                      <span
                                        className={`text-xs text-zinc-400 ${
                                          isPrivacyHidden ? "balance-blur" : ""
                                        }`}
                                      >
                                        R$ {formatCurrency(sub.amount)}
                                      </span>
                                    </div>
                                  </div>

                                  <ChevronDown
                                    className={`w-4 h-4 text-zinc-400 shrink-0 ml-3 transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                                      isSubExpanded ? "rotate-180" : "rotate-0"
                                    }`}
                                  />
                                </button>

                                <div
                                  className={`grid transition-[grid-template-rows,opacity] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                                    isSubExpanded
                                      ? "grid-rows-[1fr] opacity-100"
                                      : "grid-rows-[0fr] opacity-0 pointer-events-none"
                                  }`}
                                >
                                  <div className="overflow-hidden">
                                    <div className="border-t border-white/[0.06] px-4 py-2 flex flex-col gap-1">
                                      {sub.txs.length > 0 ? (
                                        sub.txs.map((tx) => {
                                          const dateParts = (tx.dateGroup || tx.transactionDate || "")
                                            .split("T")[0]
                                            .split("-");
                                          const mIdx =
                                            dateParts.length === 3
                                              ? parseInt(dateParts[1], 10) - 1
                                              : -1;
                                          const dNum =
                                            dateParts.length === 3
                                              ? parseInt(dateParts[2], 10)
                                              : 0;
                                          const txDateLabel =
                                            mIdx >= 0 && dNum > 0
                                              ? `${MONTH_NAMES[mIdx]} ${dNum}`
                                              : tx.formattedDate || "";

                                          return (
                                            <div
                                              key={tx.id}
                                              className="flex items-center justify-between py-2"
                                            >
                                              <div className="flex items-center gap-3 min-w-0">
                                                <div className="w-9 h-9 rounded-full bg-zinc-900 border border-white/[0.08] flex items-center justify-center shrink-0">
                                                  <CategoryGlyph
                                                    iconName={sub.icon}
                                                    categoryName={sub.name}
                                                    size={16}
                                                    color={sub.color}
                                                  />
                                                </div>
                                                <div className="flex flex-col min-w-0">
                                                  <span className="text-sm font-bold text-white truncate">
                                                    {tx.title}
                                                  </span>
                                                  <span className="text-xs text-zinc-400 truncate">
                                                    {txDateLabel} • {sub.name}
                                                  </span>
                                                </div>
                                              </div>

                                              <span
                                                className={`text-sm font-bold text-[#ff5252] shrink-0 ml-3 ${
                                                  isPrivacyHidden ? "balance-blur" : ""
                                                }`}
                                              >
                                                -R$ {formatCurrency(Number(tx.amount || 0))}
                                              </span>
                                            </div>
                                          );
                                        })
                                      ) : (
                                        <p className="text-xs text-zinc-500 py-2 text-center">
                                          Nenhum lançamento nesta subcategoria.
                                        </p>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              </div>
                            );
                          })
                        ) : (
                          <p className="text-xs text-zinc-500 py-4 text-center">
                            Nenhuma subcategoria encontrada em {detailData.activeMonth.fullLabel}.
                          </p>
                        )}
                      </div>
                    )}

                    {/* Botão Inferior: Ver todos lançamentos */}
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setDetailTarget(null);
                          onClose();
                          onViewExtrato?.();
                        }}
                        className="w-full py-3.5 px-4 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-sm font-semibold text-white transition-colors cursor-pointer text-center"
                      >
                        Ver todos lançamentos
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </Portal>
          )}
    </OverlayScreenShell>
  );
}
