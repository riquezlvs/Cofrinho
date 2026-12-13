import { ExtratoTransaction, Person } from "@/types/finance";
import { KNOWN_BRANDS, normalizeText } from "@/lib/brands";
import { computePeopleDebtSummary } from "@/lib/peopleSummary";

export interface PriceHikeAlert {
  id: string;
  merchantKey: string;
  merchantName: string;
  previousAmount: number;
  currentAmount: number;
  increaseAmount: number;
  increasePercent: number;
  previousDate: string;
  currentDate: string;
  transactionId: string;
}

export interface PossibleDuplicateAlert {
  id: string;
  merchantName: string;
  amount: number;
  hoursApart: number;
  firstTransactionId: string;
  secondTransactionId: string;
  firstDate: string;
  secondDate: string;
  paymentMethod?: string;
}

export interface UndiscoveredSubscriptionAlert {
  id: string;
  merchantName: string;
  averageAmount: number;
  latestAmount: number;
  distinctMonthsCount: number;
  months: string[];
  latestTransactionId: string;
  latestDate: string;
  transactionIds: string[];
}

export interface PixSplitMatchAlert {
  id: string;
  transactionId: string;
  transactionTitle: string;
  transactionDate: string;
  receivedAmount: number;
  personId: string;
  personName: string;
  pendingTotalOwed: number;
  pendingSplitsCount: number;
  dueNowTransactionIds: string[];
  amountMatchesExact: boolean;
  matchScore: number;
}

export interface OpenFinanceRadarReport {
  priceHikes: PriceHikeAlert[];
  possibleDuplicates: PossibleDuplicateAlert[];
  undiscoveredSubscriptions: UndiscoveredSubscriptionAlert[];
  pixSplitMatches: PixSplitMatchAlert[];
  totalAlertsCount: number;
}

const BRAZILIAN_UFS = new Set([
  "AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO",
  "MA", "MT", "MS", "MG", "PA", "PB", "PR", "PE", "PI",
  "RJ", "RN", "RS", "RO", "RR", "SC", "SP", "SE", "TO",
]);

const TRAILING_CITIES = [
  "SAO PAULO", "S PAULO", "RIO DE JANEIRO", "RIO DE JANEIR",
  "BELO HORIZONTE", "BELO HORIZONT", "PORTO ALEGRE", "CURITIBA",
  "BRASILIA", "SALVADOR", "FORTALEZA", "RECIFE", "CAMPINAS",
  "GOIANIA", "MANAUS", "FLORIANOPOLIS", "FLORIANOPOLI", "VITORIA",
  "OSASCO", "BARUERI", "GUARULHOS", "SANTO ANDRE", "SAO BERNARDO",
  "SAO BERNARDO DO CAMPO", "NITEROI", "RIBEIRAO PRETO", "SOROCABA",
  "UBERLANDIA", "JOINVILLE", "LONDRINA", "JUIZ DE FORA", "BELEM",
  "NATAL", "MACEIO", "JOAO PESSOA", "TERESINA", "ARACAJU",
  "CUIABA", "CAMPO GRANDE", "SAO LUIS", "COTIA", "SANTANA DE PARNAIBA",
];

const PT_LOWERCASE_WORDS = new Set([
  "a", "as", "o", "os", "e", "da", "das", "de", "do", "dos",
  "em", "na", "nas", "no", "nos", "para", "por", "com", "sem",
]);

const BANK_PREFIX_PATTERNS: RegExp[] = [
  /^COMPRA\s+(?:NO\s+)?CART[AÃ]O(?:\s+(?:DE\s+)?(?:CR[EÉ]DITO|D[EÉ]BITO))?\s*[-:]*\s*/i,
  /^COMPRA\s+(?:CR[EÉ]DITO|D[EÉ]BITO)\s*[-:]*\s*/i,
  /^PAGAMENTO\s+(?:DE\s+)?(?:BOLETO|CONTA|FATURA|PIX)?\s*[-:]*\s*/i,
  /^(?:TRANSFER[EÊ]NCIA|TRANSF\.?)\s+PIX\s*[-:]*\s*/i,
  /^PIX\s+(?:ENVIADO|RECEBIDO|TRANSF(?:ER[EÊ]NCIA)?|QR\s*CODE|QRCODE)\s*[-:]*\s*/i,
  /^(?:PG|MP|PAG|IFD|SQ|DL|DM|EC|EBN|INT)\s*\*\s*/i,
  /^(?:MERCPAGO|MERCADOPAGO|PAYPAL|EBANX|GOOGLE|GOOG|SUMUP|STONE|TON|CIELO|GETNET|REDE|B2W|MELI|SHOPEE)\s*\*\s*/i,
  /^(?:PGTO|TED|DOC)\s+[-:]*\s*/i,
];

const STATEMENT_BRAND_ALIASES: Array<{ pattern: RegExp; name: string }> = [
  { pattern: /\bUBER\s*\*?\s*EATS\b/i, name: "Uber Eats" },
  { pattern: /\bUBER\b(?:\s*\*?\s*(?:TRIP|PENDING|BR|DO\s+BRASIL))?/i, name: "Uber" },
  { pattern: /\b(?:99APP|99POP|99\s*\*?\s*POP|99\s+TECNOLOGIA)\b/i, name: "99" },
  { pattern: /(?:^|[^a-z0-9])99(?:\s*\*|\s+POP|\s+TAXI)?(?:$|[^a-z0-9])/i, name: "99" },
  { pattern: /\b(?:IFOOD|IFD)\b/i, name: "iFood" },
  { pattern: /\bNETFLIX(?:\.COM)?\b/i, name: "Netflix" },
  { pattern: /\bSPOTIFY\b/i, name: "Spotify" },
  { pattern: /\b(?:AMAZON(?:\.COM(?:\.BR)?)?|AMZN(?:\s+MKTP)?)\b/i, name: "Amazon" },
  { pattern: /\b(?:MERCADO\s*LIVRE|MERCADOLIVRE|MELI)\b/i, name: "Mercado Livre" },
  { pattern: /\b(?:MERCADO\s*PAGO|MERCADOPAGO)\b/i, name: "Mercado Pago" },
  { pattern: /\bRAPPI\b/i, name: "Rappi" },
  { pattern: /\bZE\s*DELIVERY\b/i, name: "Zé Delivery" },
  { pattern: /\bPRIME\s*VIDEO\b/i, name: "Prime Video" },
  { pattern: /\bDISNEY\s*(?:\+|PLUS)\b/i, name: "Disney+" },
  { pattern: /\b(?:HBO\s*MAX|HBOMAX)\b/i, name: "Max" },
  { pattern: /\bYOUTUBE(?:\s+PREMIUM)?\b/i, name: "YouTube" },
  { pattern: /\bGLOBOPLAY\b/i, name: "Globoplay" },
  { pattern: /\bAPPLE\.COM\/BILL\b/i, name: "Apple" },
  { pattern: /\bICLOUD\b/i, name: "iCloud" },
  { pattern: /\bGOOGLE\s+ONE\b/i, name: "Google One" },
  { pattern: /\bGOOGLE\s+PLAY\b/i, name: "Google Play" },
  { pattern: /\b(?:CHATGPT|OPENAI)\b/i, name: "ChatGPT" },
  { pattern: /\b(?:ANTHROPIC|CLAUDE)\b/i, name: "Claude" },
  { pattern: /\bSHOPEE\b/i, name: "Shopee" },
  { pattern: /\b(?:MAGALU|MAGAZINE\s+LUIZA)\b/i, name: "Magazine Luiza" },
  { pattern: /\bMC\s*DONALDS?\b/i, name: "McDonald's" },
  { pattern: /\bBURGER\s*KING\b/i, name: "Burger King" },
  { pattern: /\bSTARBUCKS\b/i, name: "Starbucks" },
  { pattern: /\bDROGASIL\b/i, name: "Drogasil" },
  { pattern: /\b(?:DROGA\s*RAIA|FARMACIA\s*RAIA)\b/i, name: "Droga Raia" },
  { pattern: /\bCARREFOUR\b/i, name: "Carrefour" },
  { pattern: /\bASSAI\b/i, name: "Assaí" },
  { pattern: /\bPAO\s+DE\s+ACUCAR\b/i, name: "Pão de Açúcar" },
  { pattern: /\bSMART\s*FIT\b/i, name: "Smart Fit" },
  { pattern: /\b(?:WELLHUB|GYMPASS)\b/i, name: "Wellhub" },
  { pattern: /\bTOTALPASS\b/i, name: "TotalPass" },
  { pattern: /\bSEM\s*PARAR\b/i, name: "Sem Parar" },
  { pattern: /\bCONECTCAR\b/i, name: "ConectCar" },
];

// Palavras curtas/ambíguas que não devem sobrescrever nomes desconhecidos por coincidência
const AMBIGUOUS_BRAND_KEYS = new Set([
  "dia", "extra", "oi", "max", "gol", "azul", "light", "bb", "vr", "bk", "hp", "lg", "xp", "c6",
]);

const SORTED_BRAND_KEYS = Object.keys(KNOWN_BRANDS).sort((a, b) => b.length - a.length);

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function toPortugueseTitleCase(text: string): string {
  const words = text.trim().split(/\s+/).filter(Boolean);
  return words
    .map((word, index) => {
      const lower = word.toLowerCase();
      if (index > 0 && PT_LOWERCASE_WORDS.has(lower)) {
        return lower;
      }
      if (/^[a-z0-9]{1,3}$/i.test(word) && /^\d+$/.test(word)) {
        return word;
      }
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(" ");
}

function stripTrailingLocationAndCodes(input: string): string {
  let current = input.trim();

  // Remove códigos de referência/parcela/autorização no fim (ex: P39481, *12AB34, 01/03, #4412)
  current = current
    .replace(/\s+PARC(?:ELA)?\s*\d{1,2}\/\d{1,2}$/i, "")
    .replace(/\s+\d{1,2}\/\d{1,2}$/i, "")
    .replace(/\*[A-Z0-9]{4,}$/i, "")
    .replace(/\s+[A-Z]?\d{4,}$/i, "")
    .replace(/\s+#\d+$/i, "")
    .trim();

  // Remove país final (BRA / BRASIL / BR)
  current = current.replace(/(?:\s+|[-/]\s*)(?:BRA|BRASIL|BR)$/i, "").trim();

  // Remove UF final apenas quando em maiúsculas no trecho (evita cortar preposições)
  const ufMatch = current.match(/(?:\s+|[-/]\s*)([A-Z]{2})$/);
  if (ufMatch && BRAZILIAN_UFS.has(ufMatch[1])) {
    current = current.slice(0, ufMatch.index).trim();

    // Remove cidade imediatamente anterior à UF
    const normalizedCurrent = normalizeText(current);
    for (const city of TRAILING_CITIES) {
      if (normalizedCurrent === city) break;
      const cityRegex = new RegExp(`(?:\\s+|[-/]\\s*)${escapeRegex(city)}$`, "i");
      if (cityRegex.test(normalizedCurrent)) {
        const strippedLen = normalizedCurrent.replace(cityRegex, "").trim().length;
        if (strippedLen >= 3) {
          current = current.slice(0, strippedLen).trim();
        }
        break;
      }
    }
  }

  // Remove sufixos societários comuns quando sobram no final
  current = current
    .replace(/(?:\s+|[-/]\s*)(?:LTDA|S\/A|S\.A\.|EIRELI|ME|EPP)\.?$/i, "")
    .replace(/[-/*.,]+$/g, "")
    .trim();

  return current;
}

/**
 * Limpa prefixos bancários comuns, códigos de cidade/UF finais e normaliza marcas conhecidas,
 * preservando legibilidade em estabelecimentos ou nomes de pessoas desconhecidos.
 */
export function cleanMerchantName(rawDescription: string): string {
  if (!rawDescription || !rawDescription.trim()) return "";

  let cleaned = rawDescription.replace(/\s+/g, " ").trim();

  // Remove prefixos bancários encadeados (até 3 passagens)
  for (let pass = 0; pass < 3; pass++) {
    let changed = false;
    for (const pattern of BANK_PREFIX_PATTERNS) {
      const next = cleaned.replace(pattern, "").trim();
      if (next !== cleaned && next.length > 0) {
        cleaned = next;
        changed = true;
      }
    }
    if (!changed) break;
  }

  // Remove sufixos de localização/códigos e limpa separadores internos como '*'
  cleaned = stripTrailingLocationAndCodes(cleaned);
  const spacedForMatch = cleaned.replace(/\*/g, " ").replace(/\s+/g, " ").trim();
  const normalized = normalizeText(spacedForMatch);

  // 1. Aliases específicos de fatura bancária brasileira
  for (const alias of STATEMENT_BRAND_ALIASES) {
    if (alias.pattern.test(normalized)) {
      return alias.name;
    }
  }

  // 2. Catálogo KNOWN_BRANDS por fronteira de palavra inteira
  for (const key of SORTED_BRAND_KEYS) {
    const normKey = normalizeText(key);
    if (AMBIGUOUS_BRAND_KEYS.has(normKey)) continue;
    const regex = new RegExp(`(^|[^a-z0-9])${escapeRegex(normKey)}([^a-z0-9]|$)`, "i");
    if (regex.test(normalized)) {
      return KNOWN_BRANDS[key].name;
    }
  }

  // 3. Fallback legível para nomes desconhecidos ou pessoas (Pix)
  const readable = spacedForMatch
    .replace(/\.(?:com\.br|com|net|org)\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();

  if (!readable) {
    return toPortugueseTitleCase(rawDescription);
  }

  return toPortugueseTitleCase(readable);
}

const TOKEN_STOPWORDS = new Set([
  "pix", "compra", "cartao", "credito", "debito", "pagamento", "transf",
  "transferencia", "enviado", "recebido", "loja", "ltda", "sa", "me", "epp",
  "brasil", "br", "com", "da", "de", "do", "das", "dos", "em", "na", "no", "para",
]);

function tokenizeMeaningful(text: string): string[] {
  return normalizeText(text)
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((token) => token.length >= 2 && !TOKEN_STOPWORDS.has(token));
}

interface CategoryHeuristicRule {
  categoryKeywords: string[];
  preferredType?: "expense" | "income";
  terms: string[];
}

const CATEGORY_HEURISTIC_RULES: CategoryHeuristicRule[] = [
  {
    categoryKeywords: ["supermercado", "mercado", "hortifruti", "alimentacao"],
    preferredType: "expense",
    terms: [
      "supermercado", "mercado", "hortifruti", "atacadao", "assai", "carrefour",
      "pao de acucar", "oba hortifruti", "natural da terra", "st marche",
      "sacolao", "acougue", "mercearia", "empório", "emporio",
    ],
  },
  {
    categoryKeywords: ["alimentacao", "restaurante", "delivery", "refeicao", "comida"],
    preferredType: "expense",
    terms: [
      "ifood", "rappi", "ze delivery", "uber eats", "mcdonald", "burger king",
      "starbucks", "subway", "outback", "coco bambu", "pizza", "pizzaria",
      "hamburguer", "hamburgueria", "restaurante", "lanchonete", "padaria",
      "churrascaria", "cafeteria", "cafe", "bistro", "sushi", "temaki",
      "acai", "sorveteria", "doceria", "confeitaria", "almoco", "jantar",
      "lanche", "refeicao", "cacau show", "kopenhagen", "bacio di latte",
    ],
  },
  {
    categoryKeywords: ["transporte", "mobilidade", "combustivel", "carro", "veiculo"],
    preferredType: "expense",
    terms: [
      "uber", "99", "cabify", "taxi", "posto", "shell", "ipiranga", "petrobras",
      "gasolina", "etanol", "diesel", "combustivel", "estacionamento", "parking",
      "pedagio", "sem parar", "conectcar", "veloe", "metro", "onibus",
      "bilhete unico", "passagem", "localiza", "movida", "oficina", "mecanica",
    ],
  },
  {
    categoryKeywords: ["assinatura", "assinaturas", "streaming", "servicos", "software", "tecnologia"],
    preferredType: "expense",
    terms: [
      "netflix", "spotify", "disney", "prime video", "hbo", "max", "globoplay",
      "youtube", "apple", "icloud", "google one", "google play", "chatgpt",
      "openai", "claude", "anthropic", "notion", "figma", "canva", "adobe",
      "xbox", "playstation", "psn", "steam", "deezer", "crunchyroll",
      "assinatura", "mensalidade", "github", "microsoft", "office 365",
    ],
  },
  {
    categoryKeywords: ["saude", "farmacia", "medico", "bem estar", "academia"],
    preferredType: "expense",
    terms: [
      "drogasil", "droga raia", "farmacia", "drogaria", "pacheco", "pague menos",
      "panvel", "hospital", "clinica", "laboratorio", "fleury", "delboni",
      "medico", "dentista", "odonto", "consulta", "exame", "unimed", "amil",
      "sulamerica", "psicolog", "terapia", "academia", "smart fit", "bluefit",
      "wellhub", "gympass", "totalpass",
    ],
  },
  {
    categoryKeywords: ["moradia", "casa", "habitacao", "contas", "utilidades"],
    preferredType: "expense",
    terms: [
      "aluguel", "condominio", "iptu", "enel", "light", "cemig", "cpfl",
      "neoenergia", "sabesp", "copasa", "sanepar", "comgas", "agua", "luz",
      "energia", "gas", "internet", "vivo", "claro", "tim", "oi", "fibra",
      "leroy merlin", "telhanorte", "c&c", "kalunga",
    ],
  },
  {
    categoryKeywords: ["compras", "vestuario", "roupas", "shopping", "eletronicos", "pessoal"],
    preferredType: "expense",
    terms: [
      "amazon", "mercado livre", "shopee", "magalu", "magazine luiza",
      "casas bahia", "americanas", "kabum", "pichau", "terabyte", "fast shop",
      "renner", "c&a", "riachuelo", "zara", "shein", "aliexpress", "nike",
      "adidas", "centauro", "decathlon", "shopping", "roupa", "calcado",
    ],
  },
  {
    categoryKeywords: ["lazer", "entretenimento", "viagem", "diversao", "cultura"],
    preferredType: "expense",
    terms: [
      "cinema", "cinemark", "cinepolis", "kinoplex", "imax", "ingresso",
      "sympla", "teatro", "show", "bar", "pub", "cervejaria", "balada",
      "hotel", "airbnb", "booking", "pousada", "gol", "latam", "azul",
      "decolar", "viagem",
    ],
  },
  {
    categoryKeywords: ["educacao", "estudos", "cursos", "livros"],
    preferredType: "expense",
    terms: [
      "curso", "udemy", "coursera", "alura", "rocketseat", "duolingo",
      "faculdade", "escola", "universidade", "livraria", "livro", "saraiva",
    ],
  },
  {
    categoryKeywords: ["pet", "pets", "animais"],
    preferredType: "expense",
    terms: ["petz", "cobasi", "petshop", "pet shop", "veterinario", "racao"],
  },
  {
    categoryKeywords: ["salario", "renda", "freelance", "receita", "investimentos", "rendimentos"],
    preferredType: "income",
    terms: [
      "salario", "folha", "pro-labore", "prolabore", "freelance", "dividendo",
      "juros", "rendimento", "cdb", "tesouro", "reembolso", "cashback",
    ],
  },
];

function matchTerm(normalizedText: string, term: string): boolean {
  const normTerm = normalizeText(term);
  if (!normTerm) return false;
  const regex = new RegExp(`(^|[^a-z0-9])${escapeRegex(normTerm)}([^a-z0-9]|$)`, "i");
  return regex.test(normalizedText);
}

/**
 * Infere o category_id mais provável consultando primeiro a memória histórica
 * do próprio usuário e, em seguida, heurísticas por palavras-chave em português.
 */
export function inferCategoryId(
  description: string,
  categories: Array<{ id: string; name: string; type?: string }>,
  historicalTxs: Array<{ description: string; category_id?: string | null }>
): string | null {
  if (!description || !description.trim() || !categories || categories.length === 0) {
    return null;
  }

  const validCategoryIds = new Set(categories.map((c) => c.id));
  const cleanedInput = cleanMerchantName(description);
  const normCleaned = normalizeText(cleanedInput);
  const normRaw = normalizeText(description);
  const inputTokens = tokenizeMeaningful(cleanedInput || description);
  const inputTokenSet = new Set(inputTokens);

  // 1. Memória histórica do usuário (descrição idêntica ou muito similar já categorizada)
  const categoryScoreVotes = new Map<string, number>();

  for (const hist of historicalTxs || []) {
    if (!hist.category_id || !validCategoryIds.has(hist.category_id) || !hist.description) {
      continue;
    }

    const histCleaned = normalizeText(cleanMerchantName(hist.description));
    const histRaw = normalizeText(hist.description);
    let score = 0;

    if ((normCleaned && normCleaned === histCleaned) || (normRaw && normRaw === histRaw)) {
      score = 1.0;
    } else if (
      normCleaned.length >= 4 &&
      histCleaned.length >= 4 &&
      (histCleaned.includes(normCleaned) || normCleaned.includes(histCleaned))
    ) {
      score = 0.85;
    } else if (inputTokenSet.size > 0) {
      const histTokens = tokenizeMeaningful(cleanMerchantName(hist.description) || hist.description);
      if (histTokens.length > 0) {
        const histSet = new Set(histTokens);
        let intersection = 0;
        for (const tk of inputTokenSet) {
          if (histSet.has(tk)) intersection++;
        }
        const union = new Set([...inputTokenSet, ...histSet]).size;
        const jaccard = union > 0 ? intersection / union : 0;
        if (intersection >= 1 && jaccard >= 0.5) {
          score = 0.5 + jaccard * 0.35;
        }
      }
    }

    if (score >= 0.7) {
      categoryScoreVotes.set(
        hist.category_id,
        (categoryScoreVotes.get(hist.category_id) ?? 0) + score
      );
    }
  }

  if (categoryScoreVotes.size > 0) {
    let bestId: string | null = null;
    let bestScore = -1;
    for (const [catId, totalScore] of categoryScoreVotes.entries()) {
      if (totalScore > bestScore) {
        bestScore = totalScore;
        bestId = catId;
      }
    }
    if (bestId) return bestId;
  }

  // 2. Heurísticas por palavras-chave em português
  const combinedText = `${normCleaned} ${normRaw}`.trim();

  for (const rule of CATEGORY_HEURISTIC_RULES) {
    const matched = rule.terms.some((term) => matchTerm(combinedText, term));
    if (!matched) continue;

    // Procura a categoria cadastrada que melhor corresponde aos nomes esperados
    let bestCategoryId: string | null = null;
    let bestRank = -1;

    for (const cat of categories) {
      const normCatName = normalizeText(cat.name);
      for (let idx = 0; idx < rule.categoryKeywords.length; idx++) {
        const kw = normalizeText(rule.categoryKeywords[idx]);
        if (normCatName === kw || normCatName.includes(kw) || kw.includes(normCatName)) {
          const priorityBonus = (rule.categoryKeywords.length - idx) * 10;
          const typeBonus =
            rule.preferredType && cat.type && cat.type !== rule.preferredType ? -5 : 5;
          const rank = priorityBonus + typeBonus;
          if (rank > bestRank) {
            bestRank = rank;
            bestCategoryId = cat.id;
          }
        }
      }
    }

    if (bestCategoryId) return bestCategoryId;
  }

  return null;
}

function parseTransactionTimestamp(dateStr: string | undefined): number {
  if (!dateStr) return 0;
  const trimmed = dateStr.trim();
  const dateOnlyMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (dateOnlyMatch) {
    const y = Number(dateOnlyMatch[1]);
    const m = Number(dateOnlyMatch[2]) - 1;
    const d = Number(dateOnlyMatch[3]);
    return Date.UTC(y, m, d, 12, 0, 0);
  }
  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]) - 1;
    const d = Number(isoMatch[3]);
    const hh = Number(isoMatch[4]);
    const mm = Number(isoMatch[5]);
    const ss = Number(isoMatch[6] || "0");
    return Date.UTC(y, m, d, hh, mm, ss);
  }
  const parsed = Date.parse(trimmed);
  return Number.isNaN(parsed) ? 0 : parsed;
}

function extractDateOnly(dateStr: string | undefined): string {
  if (!dateStr) return "";
  return dateStr.split("T")[0].slice(0, 10);
}

function extractMonthKey(dateStr: string | undefined): string {
  const dateOnly = extractDateOnly(dateStr);
  return dateOnly.length >= 7 ? dateOnly.slice(0, 7) : "";
}

function isSubscriptionTransaction(tx: ExtratoTransaction): boolean {
  if (tx.isFixed) return true;
  const rawTags = (tx as ExtratoTransaction & { tags?: unknown }).tags;
  if (
    Array.isArray(rawTags) &&
    rawTags.some((tg) => typeof tg === "string" && normalizeText(tg).includes("#assinatura"))
  ) {
    return true;
  }
  const combined = normalizeText(`${tx.title || ""} ${tx.description || ""}`);
  if (combined.includes("#assinatura")) return true;
  if (normalizeText(tx.paymentMethod || "") === "assinatura mensal") return true;
  return false;
}

function getNormalizedMerchantKey(tx: ExtratoTransaction): string {
  const source = tx.description || tx.title || "";
  const cleaned = cleanMerchantName(source);
  return normalizeText(cleaned).replace(/[^a-z0-9\s]/g, "").replace(/\s+/g, " ").trim();
}

const LIKELY_SUBSCRIPTION_BRANDS = new Set([
  "netflix", "spotify", "disney+", "max", "prime video", "youtube", "globoplay",
  "apple", "icloud", "google one", "chatgpt", "claude", "notion", "figma",
  "canva", "adobe", "smart fit", "wellhub", "totalpass", "sem parar",
  "conectcar", "vivo", "claro", "tim", "oi", "deezer", "crunchyroll",
  "playstation", "xbox", "duolingo",
]);

/**
 * Motor de inteligência pós-sync do Open Finance:
 * detecta aumentos de preço, possíveis duplicatas, assinaturas não marcadas
 * e Pix recebidos que correspondem a rateios pendentes.
 */
export function analyzeOpenFinanceRadar(
  allTransactions: ExtratoTransaction[],
  people: Person[]
): OpenFinanceRadarReport {
  const visibleTxs = (allTransactions || []).filter((tx) => !tx.isHidden);

  const priceHikes: PriceHikeAlert[] = [];
  const possibleDuplicates: PossibleDuplicateAlert[] = [];
  const undiscoveredSubscriptions: UndiscoveredSubscriptionAlert[] = [];
  const pixSplitMatches: PixSplitMatchAlert[] = [];

  // Agrupamento de despesas por estabelecimento normalizado (sem parcelas)
  const expenseByMerchant = new Map<string, ExtratoTransaction[]>();

  for (const tx of visibleTxs) {
    if (tx.type !== "expense") continue;
    const merchantKey = getNormalizedMerchantKey(tx);
    if (!merchantKey || merchantKey.length < 2) continue;

    if ((tx.installmentTotal ?? 1) <= 1) {
      const list = expenseByMerchant.get(merchantKey) || [];
      list.push(tx);
      expenseByMerchant.set(merchantKey, list);
    }
  }

  // 1) Aumentos de preço (>= 5% na última cobrança vs anterior) e 3) Assinaturas não descobertas
  for (const [merchantKey, group] of expenseByMerchant.entries()) {
    const sorted = [...group].sort((a, b) => {
      const diff = parseTransactionTimestamp(a.transactionDate) - parseTransactionTimestamp(b.transactionDate);
      if (diff !== 0) return diff;
      return a.id.localeCompare(b.id);
    });

    const displayMerchant = cleanMerchantName(
      sorted[sorted.length - 1].description || sorted[sorted.length - 1].title
    );
    const hasSubMark = sorted.some(isSubscriptionTransaction);
    const months = Array.from(
      new Set(sorted.map((tx) => extractMonthKey(tx.transactionDate)).filter(Boolean))
    ).sort();

    const avgPerMonth = months.length > 0 ? sorted.length / months.length : sorted.length;
    const amounts = sorted.map((tx) => Number(tx.amount || 0)).filter((v) => v > 0);
    const minAmount = amounts.length > 0 ? Math.min(...amounts) : 0;
    const maxAmount = amounts.length > 0 ? Math.max(...amounts) : 0;
    const isConsistentAmount = minAmount > 0 && maxAmount <= minAmount * 1.65;
    const isKnownSubBrand = LIKELY_SUBSCRIPTION_BRANDS.has(normalizeText(displayMerchant));

    // 1) Price Hikes: assinaturas ou recorrências regulares mensais
    const isEligibleForPriceHike =
      hasSubMark || (months.length >= 2 && avgPerMonth <= 1.6 && (isKnownSubBrand || maxAmount <= minAmount * 2.5));

    if (isEligibleForPriceHike && sorted.length >= 2) {
      const currentTx = sorted[sorted.length - 1];
      // Compara com a cobrança imediatamente anterior (preferindo mês anterior se houver múltiplos no mês)
      const currentMonth = extractMonthKey(currentTx.transactionDate);
      const prevSameOrEarlier =
        [...sorted]
          .slice(0, -1)
          .reverse()
          .find((tx) => extractMonthKey(tx.transactionDate) !== currentMonth) ??
        sorted[sorted.length - 2];

      const prevAmount = Number(prevSameOrEarlier.amount || 0);
      const currAmount = Number(currentTx.amount || 0);

      if (prevAmount > 0 && currAmount > prevAmount) {
        const ratio = (currAmount - prevAmount) / prevAmount;
        if (ratio >= 0.05 - 1e-9) {
          const increaseAmount = Number((currAmount - prevAmount).toFixed(2));
          const increasePercent = Number((ratio * 100).toFixed(1));
          priceHikes.push({
            id: `hike-${currentTx.id}`,
            merchantKey,
            merchantName: displayMerchant,
            previousAmount: Number(prevAmount.toFixed(2)),
            currentAmount: Number(currAmount.toFixed(2)),
            increaseAmount,
            increasePercent,
            previousDate: extractDateOnly(prevSameOrEarlier.transactionDate),
            currentDate: extractDateOnly(currentTx.transactionDate),
            transactionId: currentTx.id,
          });
        }
      }
    }

    // 3) Assinaturas ainda não marcadas (2+ meses distintos, sem #assinatura e sem isFixed)
    if (!hasSubMark && months.length >= 2) {
      const looksLikeSubscription =
        isKnownSubBrand || (avgPerMonth <= 2 && isConsistentAmount);

      if (looksLikeSubscription) {
        const latestTx = sorted[sorted.length - 1];
        const sum = amounts.reduce((acc, v) => acc + v, 0);
        const averageAmount = Number((sum / Math.max(1, amounts.length)).toFixed(2));
        undiscoveredSubscriptions.push({
          id: `sub-${merchantKey}`,
          merchantName: displayMerchant,
          averageAmount,
          latestAmount: Number(Number(latestTx.amount || 0).toFixed(2)),
          distinctMonthsCount: months.length,
          months,
          latestTransactionId: latestTx.id,
          latestDate: extractDateOnly(latestTx.transactionDate),
          transactionIds: sorted.map((t) => t.id),
        });
      }
    }
  }

  // 2) Possíveis duplicatas: mesmo valor + mesmo estabelecimento normalizado em até 48h
  const dupBuckets = new Map<string, ExtratoTransaction[]>();
  for (const tx of visibleTxs) {
    if (tx.type !== "expense") continue;
    const merchantKey = getNormalizedMerchantKey(tx);
    const amount = Number(tx.amount || 0);
    if (!merchantKey || amount <= 0) continue;

    const bucketKey = `${merchantKey}::${amount.toFixed(2)}`;
    const list = dupBuckets.get(bucketKey) || [];
    list.push(tx);
    dupBuckets.set(bucketKey, list);
  }

  for (const [, bucket] of dupBuckets.entries()) {
    if (bucket.length < 2) continue;
    const sorted = [...bucket].sort((a, b) => {
      const diff = parseTransactionTimestamp(a.transactionDate) - parseTransactionTimestamp(b.transactionDate);
      if (diff !== 0) return diff;
      return a.id.localeCompare(b.id);
    });

    for (let i = 0; i < sorted.length - 1; i++) {
      const first = sorted[i];
      const second = sorted[i + 1];

      // Ignora parcelas diferentes do mesmo grupo de parcelamento
      if (
        first.installmentGroupId &&
        first.installmentGroupId === second.installmentGroupId &&
        first.installmentNumber !== second.installmentNumber
      ) {
        continue;
      }

      const tsA = parseTransactionTimestamp(first.transactionDate);
      const tsB = parseTransactionTimestamp(second.transactionDate);
      if (tsA === 0 || tsB === 0) continue;

      const hoursApart = Math.abs(tsB - tsA) / (1000 * 60 * 60);
      if (hoursApart <= 48) {
        possibleDuplicates.push({
          id: `dup-${first.id}-${second.id}`,
          merchantName: cleanMerchantName(second.description || second.title),
          amount: Number(Number(second.amount || 0).toFixed(2)),
          hoursApart: Math.round(hoursApart),
          firstTransactionId: first.id,
          secondTransactionId: second.id,
          firstDate: extractDateOnly(first.transactionDate),
          secondDate: extractDateOnly(second.transactionDate),
          paymentMethod: second.paymentMethod || first.paymentMethod,
        });
      }
    }
  }

  // 4) Entradas Pix recentes que batem com pessoa com splits não pagos na fatura atual/vencidas
  const { summaries } = computePeopleDebtSummary(people || [], visibleTxs, {
    autoApplyOpenFinancePix: false,
  });
  const owingPeople = summaries.filter((s) => s.pendingCount > 0 && s.receivableDueNow > 0);

  if (owingPeople.length > 0) {
    const allTimestamps = visibleTxs
      .map((tx) => parseTransactionTimestamp(tx.transactionDate))
      .filter((ts) => ts > 0);
    const referenceNow = Math.max(Date.now(), ...(allTimestamps.length ? allTimestamps : [0]));
    const maxAgeMs = 45 * 24 * 60 * 60 * 1000;

    const recentPixIncomes = visibleTxs.filter((tx) => {
      if (tx.type !== "income") return false;
      const ts = parseTransactionTimestamp(tx.transactionDate);
      if (ts > 0 && referenceNow - ts > maxAgeMs) return false;

      const methodNorm = normalizeText(tx.paymentMethod || "");
      const textNorm = normalizeText(`${tx.title || ""} ${tx.description || ""}`);
      return methodNorm.includes("pix") || textNorm.includes("pix") || tx.origin === "open_finance";
    });

    const matchedPersonIds = new Set<string>();

    for (const tx of recentPixIncomes) {
      const txTextNorm = normalizeText(
        `${cleanMerchantName(tx.description || tx.title)} ${tx.title || ""} ${tx.description || ""}`
      );
      const txTokens = new Set(txTextNorm.split(/\s+/).filter((t) => t.length >= 2));
      const receivedAmount = Number(Number(tx.amount || 0).toFixed(2));
      if (receivedAmount <= 0) continue;

      let bestMatch: PixSplitMatchAlert | null = null;

      for (const summary of owingPeople) {
        if (matchedPersonIds.has(summary.person.id)) continue;

        const personNorm = normalizeText(summary.person.name);
        if (!personNorm) continue;
        const personParts = personNorm.split(/\s+/).filter((p) => p.length >= 2);
        if (personParts.length === 0) continue;

        const hasFullName = txTextNorm.includes(personNorm);
        const matchingParts = personParts.filter((part) => txTokens.has(part));
        const firstName = personParts[0];
        const hasFirstName = firstName.length >= 3 && txTokens.has(firstName);

        const matchesExactTotal = Math.abs(receivedAmount - summary.receivableDueNow) <= 0.05;
        const matchesAnySplit = summary.dueNowSplits.some(
          (sp) => !sp.isPaid && Math.abs(receivedAmount - sp.amountOwed) <= 0.05
        );

        let nameScore = 0;
        if (hasFullName) {
          nameScore = 100;
        } else if (personParts.length >= 2 && matchingParts.length >= 2) {
          nameScore = 85;
        } else if (hasFirstName && (matchesExactTotal || matchesAnySplit)) {
          nameScore = 70;
        }

        if (nameScore === 0) continue;

        const amountBonus = matchesExactTotal ? 20 : matchesAnySplit ? 10 : 0;
        const totalScore = nameScore + amountBonus;

        if (!bestMatch || totalScore > bestMatch.matchScore) {
          bestMatch = {
            id: `pix-${tx.id}-${summary.person.id}`,
            transactionId: tx.id,
            transactionTitle: cleanMerchantName(tx.title || tx.description),
            transactionDate: extractDateOnly(tx.transactionDate),
            receivedAmount,
            personId: summary.person.id,
            personName: summary.person.name,
            pendingTotalOwed: summary.receivableDueNow,
            pendingSplitsCount: summary.pendingCount,
            dueNowTransactionIds: summary.dueNowSplits.map((sp) => sp.transactionId),
            amountMatchesExact: matchesExactTotal,
            matchScore: totalScore,
          };
        }
      }

      if (bestMatch) {
        matchedPersonIds.add(bestMatch.personId);
        pixSplitMatches.push(bestMatch);
      }
    }
  }

  priceHikes.sort((a, b) => b.increasePercent - a.increasePercent);
  possibleDuplicates.sort((a, b) => a.hoursApart - b.hoursApart);
  undiscoveredSubscriptions.sort((a, b) => b.distinctMonthsCount - a.distinctMonthsCount);
  pixSplitMatches.sort((a, b) => b.matchScore - a.matchScore);

  const totalAlertsCount =
    priceHikes.length +
    possibleDuplicates.length +
    undiscoveredSubscriptions.length +
    pixSplitMatches.length;

  return {
    priceHikes,
    possibleDuplicates,
    undiscoveredSubscriptions,
    pixSplitMatches,
    totalAlertsCount,
  };
}
