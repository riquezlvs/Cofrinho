export interface BankPreset {
  name: string;
  domain: string;
  color: string;
}

export const BANK_PRESETS: BankPreset[] = [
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

export const COLOR_PALETTE: string[] = [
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

export const LIMIT_PRESETS: string[] = ["1.000", "3.000", "5.000", "10.000", "20.000"];

/**
 * Ordena cartões de forma estável colocando o(s) cartão(ões) padrão no início da lista.
 */
export function sortCardsWithDefaultFirst<T extends { isDefault?: boolean }>(cards: T[]): T[] {
  if (!Array.isArray(cards) || cards.length <= 1) {
    return Array.isArray(cards) ? [...cards] : [];
  }
  const defaults: T[] = [];
  const others: T[] = [];
  for (const card of cards) {
    if (card?.isDefault) {
      defaults.push(card);
    } else {
      others.push(card);
    }
  }
  return [...defaults, ...others];
}

export function formatCardCurrency(val: number): string {
  return val.toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function formatCardLimitDisplay(limit: number): string {
  return Number.isInteger(limit)
    ? `R$ ${limit.toLocaleString("pt-BR")}`
    : `R$ ${formatCardCurrency(limit)}`;
}

export function formatCardLimitInput(limit: number): string {
  if (!limit) return "0";
  return Number.isInteger(limit)
    ? limit.toLocaleString("pt-BR")
    : limit.toFixed(2).replace(".", ",");
}

export function parseCardLimitInput(raw: string): number {
  return parseFloat(raw.replace(/\./g, "").replace(",", "."));
}

export function getBestPurchaseDay(closingDay?: number): number {
  const safeClosing = closingDay || 24;
  return safeClosing === 31 ? 1 : safeClosing + 1;
}
