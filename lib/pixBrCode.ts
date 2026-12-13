export interface GeneratePixBrCodeInput {
  pixKey: string;
  merchantName: string;
  merchantCity: string;
  amount?: number;
  txId?: string;
  description?: string;
}

export interface WhatsAppChargeSplitItem {
  title: string;
  amountOwed: number;
  formattedDate?: string;
  isPaid?: boolean;
  direction?: "receivable" | "payable";
  installmentNumber?: number;
  installmentTotal?: number;
  invoiceLabel?: string;
  billingBucket?: "overdue" | "current_invoice" | "future";
}

export interface BuildWhatsAppChargeUrlInput {
  personName: string;
  amount: number;
  splits: WhatsAppChargeSplitItem[];
  pixBrCode: string;
}

const PIX_GUI = "br.gov.bcb.pix";
const MAX_MERCHANT_INFO_LEN = 99;

function formatTlv(id: string, value: string): string {
  const length = String(value.length).padStart(2, "0");
  return `${id}${length}${value}`;
}

function sanitizeEmvText(value: string, maxLength: number, fallback: string): string {
  const cleaned = (value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7E]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);

  return cleaned || fallback;
}

function sanitizeTxId(txId?: string): string {
  if (!txId) return "***";
  const cleaned = txId
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]/g, "")
    .slice(0, 25);
  return cleaned || "***";
}

/**
 * Calcula o checksum CRC16-CCITT (polinômio 0x1021, valor inicial 0xFFFF)
 * retornando 4 caracteres hexadecimais em maiúsculo, conforme padrão EMVCo / BCB Pix.
 */
export function computeCrc16Ccitt(payload: string): string {
  let crc = 0xffff;
  const bytes = new TextEncoder().encode(payload);

  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i] << 8;
    for (let bit = 0; bit < 8; bit++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }

  return crc.toString(16).toUpperCase().padStart(4, "0");
}

/**
 * Gera payload oficial EMVCo / Banco Central do Brasil para Pix Copia e Cola (BR Code).
 */
export function generatePixBrCode({
  pixKey,
  merchantName,
  merchantCity,
  amount,
  txId,
  description,
}: GeneratePixBrCodeInput): string {
  const normalizedKey = (pixKey || "").trim();
  if (!normalizedKey) {
    throw new Error("Chave Pix é obrigatória para gerar o BR Code.");
  }

  const guiTlv = formatTlv("00", PIX_GUI);
  const keyTlv = formatTlv("01", normalizedKey.slice(0, 77));

  let merchantAccountValue = `${guiTlv}${keyTlv}`;

  if (description && description.trim()) {
    const remainingForDesc =
      MAX_MERCHANT_INFO_LEN - merchantAccountValue.length - 4;
    if (remainingForDesc > 0) {
      const cleanDesc = sanitizeEmvText(description, remainingForDesc, "");
      if (cleanDesc) {
        merchantAccountValue += formatTlv("02", cleanDesc);
      }
    }
  }

  const cleanMerchantName = sanitizeEmvText(merchantName, 25, "COFRINHO");
  const cleanMerchantCity = sanitizeEmvText(merchantCity, 15, "SAO PAULO");
  const additionalDataValue = formatTlv("05", sanitizeTxId(txId));

  const segments: string[] = [
    formatTlv("00", "01"),
    formatTlv("26", merchantAccountValue),
    formatTlv("52", "0000"),
    formatTlv("53", "986"),
  ];

  if (typeof amount === "number" && Number.isFinite(amount) && amount > 0) {
    segments.push(formatTlv("54", amount.toFixed(2)));
  }

  segments.push(
    formatTlv("58", "BR"),
    formatTlv("59", cleanMerchantName),
    formatTlv("60", cleanMerchantCity),
    formatTlv("62", additionalDataValue)
  );

  const payloadWithoutCrc = `${segments.join("")}6304`;
  const crc = computeCrc16Ccitt(payloadWithoutCrc);
  return `${payloadWithoutCrc}${crc}`;
}

function formatBrlAmount(value: number): string {
  return value.toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

/**
 * Monta URL `https://wa.me/?text=...` com resumo dos itens rateados e código Pix Copia e Cola.
 */
export function buildWhatsAppChargeUrl({
  personName,
  amount,
  splits,
  pixBrCode,
}: BuildWhatsAppChargeUrlInput): string {
  const firstName = (personName || "").trim().split(/\s+/)[0] || "oi";
  const pendingReceivables = splits.filter(
    (sp) => !sp.isPaid && sp.direction !== "payable" && sp.billingBucket !== "future"
  );
  const itemsToList =
    pendingReceivables.length > 0
      ? pendingReceivables
      : splits.filter((sp) => !sp.isPaid && sp.billingBucket !== "future");

  const lines: string[] = [
    `Oi ${firstName}! Segue o resumo do nosso acerto da fatura no Cofrinho:`,
    "",
  ];

  if (itemsToList.length > 0) {
    for (const item of itemsToList) {
      const metaParts: string[] = [];
      if (item.installmentTotal && item.installmentTotal > 1 && item.installmentNumber) {
        metaParts.push(`Parcela ${item.installmentNumber}/${item.installmentTotal}`);
      }
      if (item.invoiceLabel) {
        metaParts.push(item.invoiceLabel);
      } else if (item.formattedDate) {
        metaParts.push(item.formattedDate);
      }
      const suffix = metaParts.length > 0 ? ` (${metaParts.join(" • ")})` : "";
      lines.push(
        `• ${item.title}${suffix}: R$ ${formatBrlAmount(item.amountOwed)}`
      );
    }
    lines.push("");
  }

  lines.push(`*Total:* R$ ${formatBrlAmount(amount)}`);
  lines.push("");
  lines.push("*Pix Copia e Cola:*");
  lines.push(pixBrCode);

  const message = lines.join("\n");
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}
