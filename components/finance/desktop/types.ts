export type DesktopNavSection =
  | "overview"
  | "extrato"
  | "fluxo"
  | "contas"
  | "cartoes"
  | "investimentos"
  | "simulador"
  | "assinaturas"
  | "pessoas"
  | "viagens"
  | "wrapped"
  | "configuracoes";

export interface DesktopSectionMeta {
  id: DesktopNavSection;
  label: string;
  subtitle: string;
  shortcut?: string;
  group: "principal" | "patrimonio" | "planejamento" | "sistema";
}

export const DESKTOP_SECTIONS: DesktopSectionMeta[] = [
  {
    id: "overview",
    label: "Visão Geral",
    subtitle: "Cockpit financeiro, KPIs e gráficos interativos",
    shortcut: "1",
    group: "principal",
  },
  {
    id: "extrato",
    label: "Extrato",
    subtitle: "Tabela completa de lançamentos, filtros e CSV",
    shortcut: "2",
    group: "principal",
  },
  {
    id: "fluxo",
    label: "Fluxo de Caixa",
    subtitle: "Entradas, saídas e saldo líquido no tempo",
    shortcut: "3",
    group: "principal",
  },
  {
    id: "contas",
    label: "Contas",
    subtitle: "Saldos bancários, liquidez e cofrinhos",
    group: "patrimonio",
  },
  {
    id: "cartoes",
    label: "Cartões & Faturas",
    subtitle: "Limites, ciclos de fatura e parcelamentos",
    shortcut: "4",
    group: "patrimonio",
  },
  {
    id: "investimentos",
    label: "Investimentos",
    subtitle: "Alocação e rentabilidade via Open Finance",
    shortcut: "5",
    group: "patrimonio",
  },
  {
    id: "simulador",
    label: "Simulador",
    subtitle: "Máquina do Tempo, rendas previstas e cenários",
    shortcut: "6",
    group: "planejamento",
  },
  {
    id: "assinaturas",
    label: "Assinaturas",
    subtitle: "Cobranças recorrentes e impacto anual",
    group: "planejamento",
  },
  {
    id: "pessoas",
    label: "Pessoas & Rateios",
    subtitle: "Valores a receber, pagar e cobranças PIX",
    group: "planejamento",
  },
  {
    id: "viagens",
    label: "Viagens & Eventos",
    subtitle: "Orçamentos e despesas por evento",
    group: "planejamento",
  },
  {
    id: "wrapped",
    label: "Wrapped Mensal",
    subtitle: "Resumo inteligente dos seus hábitos",
    group: "planejamento",
  },
  {
    id: "configuracoes",
    label: "Configurações",
    subtitle: "Conta, alertas de segurança, 2FA, Open Finance e auditoria",
    group: "sistema",
  },
];

export const DESKTOP_SHORTCUT_ORDER: DesktopNavSection[] = [
  "overview",
  "extrato",
  "fluxo",
  "cartoes",
  "investimentos",
  "simulador",
];
