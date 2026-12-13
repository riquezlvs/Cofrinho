"use client";

import React, {
  useState,
  useEffect,
  useRef,
  useCallback,
  useSyncExternalStore,
} from "react";
import { useRouter } from "next/navigation";
import {
  Camera,
  CheckCircle2,
  CreditCard,
  Loader2,
  Mic,
  MicOff,
  PiggyBank,
  Receipt,
  Send,
  Sparkles,
  Users,
  X,
  AlertCircle,
} from "lucide-react";
import { BottomSheetModal } from "@/components/ui/BottomSheetModal";

export type PaymentMethodOption =
  | "credit"
  | "pix"
  | "debit"
  | "vr"
  | "va"
  | "cash";

export type ProposedAction =
  | {
      type: "create_transaction";
      label: string;
      payload: {
        description: string;
        amount: number;
        txType: "expense" | "income";
        paymentMethod: PaymentMethodOption;
        categoryName?: string;
        accountName?: string;
        cardName?: string;
        installmentTotal?: number;
        transactionDate?: string;
        splitPersonNames?: string[];
      };
    }
  | {
      type: "settle_split";
      label: string;
      payload: {
        personName: string;
      };
    };

export interface AiChatContext {
  totalBalance?: number;
  monthlySpending?: number;
  safeToSpend?: number;
  expectedMonthlyIncome?: number;
  expectedIncomes?: Array<{
    id?: string;
    title: string;
    category?: string;
    amount: number;
    recurrence?: string;
    dayOfMonth?: number;
    isActive?: boolean;
  }>;
  accounts?: Array<{
    id?: string;
    name: string;
    type?: string;
    amount?: number;
    balance?: number;
    isIsolated?: boolean;
  }>;
  creditCards?: Array<{
    id?: string;
    cardName?: string;
    name?: string;
    spent?: number;
    limit?: number;
    creditLimit?: number;
    closingDay?: number;
    dueDay?: number;
    isDefault?: boolean;
  }>;
  categories?: Array<{
    id?: string;
    name: string;
    type?: string;
  }>;
  people?: Array<{
    id?: string;
    name: string;
    pixKey?: string;
    phone?: string;
  }>;
}

export interface AiChatDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  initialPrompt?: string;
  context?: AiChatContext;
  variant?: "modal" | "side-panel";
}

type ActionExecutionStatus = "idle" | "executing" | "success" | "error";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  imagePreviewUrl?: string;
  proposedAction?: ProposedAction;
  actionStatus?: ActionExecutionStatus;
  actionFeedback?: string;
}

interface AttachedImage {
  dataUrl: string;
  base64: string;
  mimeType: string;
  fileName: string;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike extends Event {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike extends Event {
  error: string;
}

interface SpeechRecognitionInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance;

const SUGGESTIONS = [
  "Quanto posso gastar hoje?",
  "Qual meu saldo disponível?",
  "Registrar um gasto",
  "Onde estou gastando mais?",
];

const PAYMENT_METHOD_LABELS: Record<PaymentMethodOption, string> = {
  credit: "Crédito",
  pix: "Pix",
  debit: "Débito",
  vr: "VR",
  va: "VA",
  cash: "Dinheiro",
};

function formatBRL(value: number): string {
  return value.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

const emptySubscribe = () => () => {};

function getSpeechRecognitionCtor(): SpeechRecognitionConstructor | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

export function AiChatDrawer({
  isOpen,
  onClose,
  initialPrompt,
  context,
  variant = "modal",
}: AiChatDrawerProps) {
  const router = useRouter();
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: "welcome",
      role: "assistant",
      content:
        "Oi! Eu sou o **Cofrinho**, seu assistente financeiro. Posso analisar comprovantes por foto, ouvir comandos de voz e executar lançamentos ou quitações para você.",
    },
  ]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [attachedImage, setAttachedImage] = useState<AttachedImage | null>(null);
  const [isListening, setIsListening] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const isSpeechSupported = useSyncExternalStore(
    emptySubscribe,
    () => getSpeechRecognitionCtor() !== null,
    () => false
  );

  const bottomRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const messagesRef = useRef<ChatMessage[]>(messages);
  const isLoadingRef = useRef(isLoading);
  const lastInitialPromptRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    isLoadingRef.current = isLoading;
  }, [isLoading]);

  const stopListening = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore stop errors if already ended
      }
    }
    setIsListening(false);
  }, []);

  const handleClose = useCallback(() => {
    stopListening();
    onClose();
  }, [stopListening, onClose]);

  useEffect(() => {
    if (!isOpen) {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // Ignore stop errors if already ended
        }
      }
      lastInitialPromptRef.current = undefined;
    }
  }, [isOpen]);

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // Ignore cleanup errors
        }
      }
    };
  }, []);

  const sendMessage = useCallback(
    async (text: string, imageOverride?: AttachedImage | null) => {
      const activeImage = imageOverride !== undefined ? imageOverride : attachedImage;
      const trimmed = text.trim();
      if ((!trimmed && !activeImage) || isLoadingRef.current) return;

      if (isListening) {
        stopListening();
      }

      const displayContent =
        trimmed || "Analise este comprovante e prepare o lançamento.";

      const userMessage: ChatMessage = {
        id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        role: "user",
        content: displayContent,
        imagePreviewUrl: activeImage?.dataUrl,
      };

      const nextMessages = [...messagesRef.current, userMessage];
      setMessages(nextMessages);
      setInput("");
      setAttachedImage(null);
      setVoiceError(null);
      setIsLoading(true);

      try {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            messages: nextMessages.map((m) => ({
              role: m.role,
              content: m.content,
            })),
            context,
            ...(activeImage
              ? {
                  imageBase64: activeImage.base64,
                  imageMimeType: activeImage.mimeType,
                }
              : {}),
          }),
        });

        const data = (await res.json()) as {
          reply?: string;
          error?: string;
          proposedAction?: ProposedAction;
        };

        setMessages((prev) => [
          ...prev,
          {
            id: `assistant-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            role: "assistant",
            content:
              data.reply ??
              data.error ??
              "Não consegui responder agora. Tente novamente.",
            proposedAction: data.proposedAction,
            actionStatus: data.proposedAction ? "idle" : undefined,
          },
        ]);
      } catch {
        setMessages((prev) => [
          ...prev,
          {
            id: `assistant-err-${Date.now()}`,
            role: "assistant",
            content: "Erro de conexão ao falar com o Cofrinho.",
          },
        ]);
      } finally {
        setIsLoading(false);
      }
    },
    [attachedImage, context, isListening, stopListening]
  );

  useEffect(() => {
    const trimmedPrompt = initialPrompt?.trim();
    if (isOpen && trimmedPrompt && lastInitialPromptRef.current !== trimmedPrompt) {
      lastInitialPromptRef.current = trimmedPrompt;
      queueMicrotask(() => {
        void sendMessage(trimmedPrompt, null);
      });
    }
  }, [isOpen, initialPrompt, sendMessage]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isLoading]);

  const handleImageSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      if (!result) return;
      const commaIdx = result.indexOf(",");
      const base64 = commaIdx >= 0 ? result.slice(commaIdx + 1) : result;
      setAttachedImage({
        dataUrl: result,
        base64,
        mimeType: file.type || "image/jpeg",
        fileName: file.name || "comprovante.jpg",
      });
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  const handleToggleVoice = () => {
    setVoiceError(null);
    if (isListening) {
      stopListening();
      return;
    }

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setVoiceError("Seu navegador não suporta reconhecimento de voz.");
      return;
    }

    try {
      const recognition = new Ctor();
      recognition.lang = "pt-BR";
      recognition.continuous = false;
      recognition.interimResults = true;

      const baseInput = input.trim();

      recognition.onresult = (event) => {
        let transcript = "";
        for (let i = 0; i < event.results.length; i++) {
          transcript += event.results[i][0]?.transcript ?? "";
        }
        const cleaned = transcript.trim();
        if (cleaned) {
          setInput(baseInput ? `${baseInput} ${cleaned}` : cleaned);
        }
      };

      recognition.onerror = (event) => {
        if (event.error === "not-allowed" || event.error === "service-not-allowed") {
          setVoiceError("Permissão do microfone negada.");
        } else if (event.error !== "aborted" && event.error !== "no-speech") {
          setVoiceError("Não foi possível capturar o áudio.");
        }
        setIsListening(false);
      };

      recognition.onend = () => {
        setIsListening(false);
      };

      recognitionRef.current = recognition;
      recognition.start();
      setIsListening(true);
    } catch {
      setVoiceError("Não foi possível iniciar o microfone.");
      setIsListening(false);
    }
  };

  const handleExecuteAction = async (messageId: string, action: ProposedAction) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === messageId
          ? { ...m, actionStatus: "executing", actionFeedback: undefined }
          : m
      )
    );

    try {
      const res = await fetch("/api/chat/execute", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });

      const data = (await res.json()) as {
        success?: boolean;
        message?: string;
        error?: string;
      };

      if (!res.ok || !data.success) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === messageId
              ? {
                  ...m,
                  actionStatus: "error",
                  actionFeedback:
                    data.error ??
                    data.message ??
                    "Não foi possível executar esta ação.",
                }
              : m
          )
        );
        return;
      }

      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId
            ? {
                ...m,
                actionStatus: "success",
                actionFeedback:
                  data.message ?? "Ação executada com sucesso!",
              }
            : m
        )
      );
      router.refresh();
    } catch {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId
            ? {
                ...m,
                actionStatus: "error",
                actionFeedback: "Erro de conexão ao executar a ação.",
              }
            : m
        )
      );
    }
  };

  const renderProposedActionCard = (msg: ChatMessage) => {
    const action = msg.proposedAction;
    if (!action) return null;

    const status = msg.actionStatus ?? "idle";
    const isExecuting = status === "executing";
    const isSuccess = status === "success";
    const isError = status === "error";

    let ActionIcon = Receipt;
    let actionTypeTag = "Lançamento";
    if (action.type === "settle_split") {
      ActionIcon = Users;
      actionTypeTag = "Quitar Rateio";
    }

    return (
      <div className="mt-2.5 rounded-2xl liquid-glass-surface-subtle border border-white/15 p-3 space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-[#ccff00]/15 border border-[#ccff00]/30 flex items-center justify-center shrink-0">
              <ActionIcon className="w-4 h-4 text-[#ccff00]" />
            </div>
            <div className="min-w-0">
              <span className="text-[10px] uppercase tracking-wider text-[#ccff00] font-semibold block">
                {actionTypeTag}
              </span>
              <p className="text-xs font-semibold text-white leading-snug">
                {action.label}
              </p>
            </div>
          </div>
        </div>

        {/* Action Details */}
        <div className="flex flex-wrap gap-1.5 text-[11px] text-zinc-300">
          {action.type === "create_transaction" && (
            <>
              <span className="px-2 py-0.5 rounded-full bg-white/[0.06] border border-white/10 font-medium text-white">
                {formatBRL(action.payload.amount)}
              </span>
              <span className="px-2 py-0.5 rounded-full bg-white/[0.06] border border-white/10">
                {action.payload.txType === "income" ? "Receita" : "Despesa"}
              </span>
              <span className="px-2 py-0.5 rounded-full bg-white/[0.06] border border-white/10 inline-flex items-center gap-1">
                <CreditCard className="w-3 h-3 text-zinc-400" />
                {PAYMENT_METHOD_LABELS[action.payload.paymentMethod]}
              </span>
              {action.payload.installmentTotal &&
                action.payload.installmentTotal > 1 && (
                  <span className="px-2 py-0.5 rounded-full bg-white/[0.06] border border-white/10">
                    {action.payload.installmentTotal}x
                  </span>
                )}
              {action.payload.categoryName && (
                <span className="px-2 py-0.5 rounded-full bg-white/[0.06] border border-white/10">
                  {action.payload.categoryName}
                </span>
              )}
              {(action.payload.cardName || action.payload.accountName) && (
                <span className="px-2 py-0.5 rounded-full bg-white/[0.06] border border-white/10">
                  {action.payload.cardName || action.payload.accountName}
                </span>
              )}
              {action.payload.transactionDate && (
                <span className="px-2 py-0.5 rounded-full bg-white/[0.06] border border-white/10">
                  {action.payload.transactionDate.split("-").reverse().join("/")}
                </span>
              )}
              {action.payload.splitPersonNames &&
                action.payload.splitPersonNames.length > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-[#ccff00]/10 border border-[#ccff00]/30 text-[#ccff00]">
                    Dividir com: {action.payload.splitPersonNames.join(", ")}
                  </span>
                )}
            </>
          )}

          {action.type === "settle_split" && (
            <span className="px-2 py-0.5 rounded-full bg-white/[0.06] border border-white/10">
              Pessoa: {action.payload.personName}
            </span>
          )}
        </div>

        {/* Feedback or CTA */}
        {isError && msg.actionFeedback && (
          <div className="flex items-start gap-1.5 rounded-xl bg-rose-500/10 border border-rose-500/30 px-2.5 py-2 text-[11px] text-rose-300">
            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>{msg.actionFeedback}</span>
          </div>
        )}

        {isSuccess ? (
          <div className="flex items-center gap-2 rounded-xl bg-[#ccff00]/10 border border-[#ccff00]/30 px-3 py-2 text-xs text-[#ccff00] font-medium">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{msg.actionFeedback || "Executado com sucesso!"}</span>
          </div>
        ) : (
          <button
            type="button"
            disabled={isExecuting}
            onClick={() => void handleExecuteAction(msg.id, action)}
            className="w-full py-2 px-3 rounded-xl liquid-glass-btn-accent text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-60 cursor-pointer"
          >
            {isExecuting ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Executando...
              </>
            ) : (
              <>
                <CheckCircle2 className="w-3.5 h-3.5" />
                {isError ? "Tentar Novamente" : "Confirmar e Executar"}
              </>
            )}
          </button>
        )}
      </div>
    );
  };

  const headerContent = (
    <div className="flex items-center gap-2.5 min-w-0">
      <div className="w-9 h-9 rounded-full bg-[#ccff00]/15 border border-[#ccff00]/30 flex items-center justify-center shrink-0">
        <PiggyBank className="w-5 h-5 text-[#ccff00]" />
      </div>
      <div className="min-w-0">
        <h3 className="text-sm font-semibold text-white flex items-center gap-1.5 truncate">
          Cofrinho IA
          <Sparkles className="w-3.5 h-3.5 text-[#ccff00] shrink-0" />
        </h3>
        <p className="text-[11px] text-zinc-400 truncate">
          Assistente financeiro com ações, visão e voz
        </p>
      </div>
    </div>
  );

  const chatBody = (
    <div className="flex-1 flex flex-col min-h-0">
      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex ${
              msg.role === "user" ? "justify-end" : "justify-start"
            }`}
          >
            <div
              className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm whitespace-pre-wrap ${
                msg.role === "user"
                  ? "liquid-glass-btn-accent font-medium rounded-br-sm"
                  : "liquid-glass-card text-zinc-100 rounded-bl-sm"
              }`}
            >
              {msg.imagePreviewUrl && (
                <div className="mb-2 overflow-hidden rounded-xl border border-black/15">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={msg.imagePreviewUrl}
                    alt="Comprovante anexado"
                    className="max-h-40 w-full object-cover"
                  />
                </div>
              )}
              <div>{msg.content}</div>
              {msg.role === "assistant" && renderProposedActionCard(msg)}
            </div>
          </div>
        ))}

        {isLoading && (
          <div className="flex justify-start">
            <div className="rounded-2xl px-3.5 py-2.5 text-xs liquid-glass-card text-zinc-400 flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#ccff00]" />
              Cofrinho está analisando...
            </div>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Quick suggestions */}
      <div className="px-4 pb-2.5 flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0">
        {SUGGESTIONS.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => void sendMessage(s, null)}
            className="shrink-0 px-3 py-1.5 rounded-full liquid-glass-pill text-xs text-zinc-300 hover:border-[#ccff00]/50 hover:text-white transition cursor-pointer"
          >
            {s}
          </button>
        ))}
      </div>

      {/* Attachment preview / Voice status */}
      {(attachedImage || isListening || voiceError) && (
        <div className="px-4 pb-2 flex flex-wrap items-center gap-2 shrink-0">
          {attachedImage && (
            <div className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-full liquid-glass-pill text-xs text-zinc-200 max-w-full">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={attachedImage.dataUrl}
                alt="Preview do comprovante"
                className="w-5 h-5 rounded-full object-cover border border-white/20 shrink-0"
              />
              <span className="truncate max-w-[160px]">
                {attachedImage.fileName}
              </span>
              <button
                type="button"
                onClick={() => setAttachedImage(null)}
                aria-label="Remover comprovante"
                className="text-zinc-400 hover:text-white cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {isListening && (
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#ccff00]/15 border border-[#ccff00]/40 text-[11px] text-[#ccff00] font-medium">
              <span className="w-2 h-2 rounded-full bg-[#ccff00] animate-pulse" />
              Ouvindo em pt-BR...
            </div>
          )}

          {voiceError && (
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-500/15 border border-rose-500/30 text-[11px] text-rose-300">
              {voiceError}
            </div>
          )}
        </div>
      )}

      {/* Input */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendMessage(input);
        }}
        className="p-3.5 border-t border-white/[0.08] bg-black/40 flex items-center gap-2 shrink-0"
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          onChange={handleImageSelect}
          className="hidden"
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={isLoading}
          aria-label="Anexar comprovante ou nota fiscal"
          title="Enviar foto de comprovante ou nota fiscal"
          className="w-10 h-10 rounded-full liquid-glass-btn flex items-center justify-center text-zinc-300 hover:text-[#ccff00] disabled:opacity-40 cursor-pointer shrink-0"
        >
          <Camera className="w-4 h-4" />
        </button>

        {isSpeechSupported && (
          <button
            type="button"
            onClick={handleToggleVoice}
            disabled={isLoading}
            aria-label={isListening ? "Parar gravação de voz" : "Falar com o Cofrinho"}
            title={isListening ? "Parar gravação" : "Comando por voz"}
            className={`w-10 h-10 rounded-full flex items-center justify-center disabled:opacity-40 cursor-pointer shrink-0 transition ${
              isListening
                ? "bg-[#ccff00]/20 border border-[#ccff00] text-[#ccff00] animate-pulse"
                : "liquid-glass-btn text-zinc-300 hover:text-[#ccff00]"
            }`}
          >
            {isListening ? (
              <MicOff className="w-4 h-4" />
            ) : (
              <Mic className="w-4 h-4" />
            )}
          </button>
        )}

        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={
            attachedImage
              ? "Descreva o comprovante (opcional)..."
              : "Pergunte ou peça uma ação ao Cofrinho..."
          }
          className="flex-1 min-w-0 rounded-full liquid-glass-input px-4 py-2.5 text-sm text-white placeholder:text-zinc-500"
        />

        <button
          type="submit"
          disabled={isLoading || (!input.trim() && !attachedImage)}
          aria-label="Enviar mensagem"
          className="w-10 h-10 rounded-full liquid-glass-btn-accent flex items-center justify-center disabled:opacity-40 cursor-pointer shrink-0"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </div>
  );

  if (variant === "side-panel") {
    if (!isOpen) return null;
    return (
      <aside
        aria-label="Painel Assistente Cofrinho IA"
        className="w-[360px] xl:w-[400px] shrink-0 h-screen sticky top-0 border-l border-white/[0.08] bg-[#0a0a0e]/95 backdrop-blur-2xl flex flex-col z-30 shadow-2xl"
      >
        <div className="h-16 px-4 border-b border-white/[0.08] flex items-center justify-between gap-2 shrink-0">
          {headerContent}
          <button
            type="button"
            onClick={handleClose}
            aria-label="Fechar painel Cofrinho IA"
            title="Fechar painel (I)"
            className="w-8 h-8 rounded-lg hover:bg-white/10 flex items-center justify-center text-zinc-400 hover:text-white cursor-pointer shrink-0 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        {chatBody}
      </aside>
    );
  }

  return (
    <BottomSheetModal
      isOpen={isOpen}
      onClose={handleClose}
      ariaLabel="Assistente Cofrinho IA"
      maxHeightClass="h-[82vh]"
      noPadding
      headerLeft={headerContent}
    >
      {chatBody}
    </BottomSheetModal>
  );
}
