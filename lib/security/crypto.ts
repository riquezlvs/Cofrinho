import "server-only";

import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import * as React from "react";

const SECRET_PREFIX = "v1:";
const IV_LENGTH_BYTES = 12;
const AUTH_TAG_LENGTH_BYTES = 16;
const DEV_FALLBACK_KEY = "cofrinho-dev-only-fallback-encryption-key-do-not-use-in-prod";

const TAINT_LIFETIME = {};
let warnedMissingEncryptionKey = false;
let warnedMissingHmacKey = false;
let secretsTainted = false;

function getEncryptionKeyBuffer(): Buffer {
  const rawKey = process.env.APP_ENCRYPTION_KEY?.trim();

  if (!rawKey) {
    if (process.env.NODE_ENV === "production") {
      throw new Error(
        "Configuração de segurança ausente: APP_ENCRYPTION_KEY é obrigatória em produção."
      );
    }

    if (!warnedMissingEncryptionKey) {
      warnedMissingEncryptionKey = true;
      console.warn(
        "[Cofrinho Security] APP_ENCRYPTION_KEY ausente em desenvolvimento. Usando chave fallback apenas para dev."
      );
    }

    return createHash("sha256").update(DEV_FALLBACK_KEY, "utf8").digest();
  }

  return createHash("sha256").update(rawKey, "utf8").digest();
}

function getHmacSecret(): string {
  const rawSecret =
    process.env.APP_ENCRYPTION_KEY?.trim() ||
    process.env.SUPABASE_SECRET_KEY?.trim();

  if (!rawSecret) {
    if (process.env.NODE_ENV === "production") {
      throw new Error(
        "Configuração de segurança ausente: APP_ENCRYPTION_KEY ou SUPABASE_SECRET_KEY é obrigatória em produção."
      );
    }

    if (!warnedMissingHmacKey) {
      warnedMissingHmacKey = true;
      console.warn(
        "[Cofrinho Security] Nenhuma chave HMAC configurada em desenvolvimento. Usando fallback apenas para dev."
      );
    }

    return DEV_FALLBACK_KEY;
  }

  return rawSecret;
}

export function encryptSecret(plaintext: string): string {
  const key = getEncryptionKeyBuffer();
  const iv = randomBytes(IV_LENGTH_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv, {
    authTagLength: AUTH_TAG_LENGTH_BYTES,
  });

  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();

  return `${SECRET_PREFIX}${iv.toString("base64")}:${tag.toString("base64")}:${encrypted.toString("base64")}`;
}

export function decryptSecret(ciphertext: string): string {
  if (!ciphertext.startsWith(SECRET_PREFIX)) {
    return ciphertext;
  }

  const parts = ciphertext.split(":");
  if (parts.length !== 4) {
    throw new Error("Segredo criptografado inválido: formato v1 malformado.");
  }

  const [, ivB64, tagB64, dataB64] = parts;
  if (!ivB64 || !tagB64 || dataB64 === undefined) {
    throw new Error("Segredo criptografado inválido: componentes ausentes.");
  }

  const iv = Buffer.from(ivB64, "base64");
  const tag = Buffer.from(tagB64, "base64");
  const encrypted = Buffer.from(dataB64, "base64");

  if (iv.length !== IV_LENGTH_BYTES || tag.length !== AUTH_TAG_LENGTH_BYTES) {
    throw new Error("Segredo criptografado inválido: IV ou AuthTag com tamanho incorreto.");
  }

  try {
    const key = getEncryptionKeyBuffer();
    const decipher = createDecipheriv("aes-256-gcm", key, iv, {
      authTagLength: AUTH_TAG_LENGTH_BYTES,
    });
    decipher.setAuthTag(tag);

    const decrypted = Buffer.concat([
      decipher.update(encrypted),
      decipher.final(),
    ]);
    return decrypted.toString("utf8");
  } catch {
    throw new Error("Falha ao descriptografar segredo: dados adulterados ou chave incompatível.");
  }
}

export function hmacHash(value: string): string {
  const secret = getHmacSecret();
  return createHmac("sha256", secret).update(value, "utf8").digest("hex");
}

export function timingSafeEqualString(a: string, b: string): boolean {
  const ephemeralKey = randomBytes(32);
  const digestA = createHmac("sha256", ephemeralKey).update(a, "utf8").digest();
  const digestB = createHmac("sha256", ephemeralKey).update(b, "utf8").digest();
  return timingSafeEqual(digestA, digestB);
}

export function maskIp(ip: string): string {
  const clean = ip.split(",")[0]?.trim() || "";
  if (!clean || clean.toLowerCase() === "unknown") {
    return "unknown";
  }

  const normalized = clean.startsWith("::ffff:") ? clean.slice(7) : clean;

  const ipv4Match = normalized.match(/^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/);
  if (ipv4Match) {
    return `${ipv4Match[1]}.${ipv4Match[2]}.*.*`;
  }

  if (normalized === "::1") {
    return "::1";
  }

  if (normalized.includes(":")) {
    const segments = normalized.split(":").filter(Boolean);
    if (segments.length >= 2) {
      return `${segments[0]}:${segments[1]}:*:*`;
    }
    return `${segments[0] || "0"}:*:*`;
  }

  return "masked";
}

const TAINTED_ENV_VARS = [
  "PLUGGY_CLIENT_SECRET",
  "PLUGGY_WEBHOOK_SECRET",
  "SUPABASE_SECRET_KEY",
  "GEMINI_API_KEY",
  "APP_ENCRYPTION_KEY",
  "RESEND_API_KEY",
] as const;

type TaintUniqueValueFn = (
  message: string | undefined,
  lifetime: object,
  value: string
) => void;

export function taintServerSecrets(): void {
  if (secretsTainted) {
    return;
  }

  const taintFn = (
    React as unknown as { experimental_taintUniqueValue?: TaintUniqueValueFn }
  ).experimental_taintUniqueValue;

  if (typeof taintFn !== "function") {
    secretsTainted = true;
    return;
  }

  try {
    for (const envName of TAINTED_ENV_VARS) {
      const value = process.env[envName];
      if (typeof value === "string" && value.length > 0) {
        taintFn(
          `Segredo do servidor (${envName}) não pode ser enviado para Client Components.`,
          TAINT_LIFETIME,
          value
        );
      }
    }
    secretsTainted = true;
  } catch {
    // Ignora caso o runtime atual não suporte tainting (ex: scripts CLI fora do RSC)
  }
}
