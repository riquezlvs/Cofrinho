import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import * as nodeModule from "node:module";
import * as path from "node:path";
import { pathToFileURL } from "node:url";

interface ResolveContext {
  parentURL?: string;
}

type NextResolve = (specifier: string, context: ResolveContext) => unknown;

interface ModuleWithHooks {
  registerHooks?: (hooks: {
    resolve?: (
      specifier: string,
      context: ResolveContext,
      nextResolve: NextResolve
    ) => unknown;
  }) => void;
}

function registerServerOnlyStub(): void {
  const stubUrl = "data:text/javascript,export default {};";
  const modWithHooks = nodeModule as unknown as ModuleWithHooks;

  if (typeof modWithHooks.registerHooks === "function") {
    modWithHooks.registerHooks({
      resolve(specifier, context, nextResolve) {
        if (specifier === "server-only") {
          return { shortCircuit: true, url: stubUrl };
        }
        return nextResolve(specifier, context);
      },
    });
    return;
  }

  const loaderCode = `export async function resolve(specifier, context, nextResolve) {
  if (specifier === "server-only") {
    return { shortCircuit: true, url: "${stubUrl}" };
  }
  return nextResolve(specifier, context);
}`;
  nodeModule.register(
    `data:text/javascript,${encodeURIComponent(loaderCode)}`,
    import.meta.url
  );
}

async function runTests(): Promise<void> {
  registerServerOnlyStub();

  const cryptoUrl = pathToFileURL(
    path.resolve(process.cwd(), "lib/security/crypto.ts")
  ).href;
  const validationUrl = pathToFileURL(
    path.resolve(process.cwd(), "lib/security/validation.ts")
  ).href;

  const cryptoMod = (await import(cryptoUrl)) as typeof import("../lib/security/crypto");
  const validationMod = (await import(validationUrl)) as typeof import("../lib/security/validation");

  const {
    encryptSecret,
    decryptSecret,
    hmacHash,
    timingSafeEqualString,
    maskIp,
  } = cryptoMod;

  const {
    detectInjectionAttempt,
    transactionCreateSchema,
    uuidSchema,
    loginSchema,
    pluggySyncSchema,
    pluggyWebhookSchema,
    securitySettingsUpdateSchema,
  } = validationMod;

  let passed = 0;
  function test(name: string, fn: () => void): void {
    fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  }

  // 1. encryptSecret / decryptSecret
  test("encryptSecret/decryptSecret: round-trip com UUID real e prefixo v1:", () => {
    const sampleUuid = randomUUID();
    const encrypted = encryptSecret(sampleUuid);
    assert.ok(encrypted.startsWith("v1:"), "Ciphertext deve iniciar com v1:");
    const parts = encrypted.split(":");
    assert.equal(parts.length, 4, "Formato v1 deve conter 4 partes");
    assert.equal(decryptSecret(encrypted), sampleUuid);

    const encryptedAgain = encryptSecret(sampleUuid);
    assert.notEqual(
      encrypted,
      encryptedAgain,
      "IV aleatório deve gerar ciphertexts distintos"
    );
  });

  test("decryptSecret: rejeita adulteração na tag ou ciphertext", () => {
    const encrypted = encryptSecret("9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d");
    const parts = encrypted.split(":");
    assert.equal(parts.length, 4);

    // Adulterar tag (parts[2])
    const tagBuf = Buffer.from(parts[2], "base64");
    tagBuf[0] ^= 0xff;
    const tamperedTag = [parts[0], parts[1], tagBuf.toString("base64"), parts[3]].join(":");
    assert.throws(() => decryptSecret(tamperedTag));

    // Adulterar ciphertext (parts[3])
    const dataBuf = Buffer.from(parts[3], "base64");
    dataBuf[0] ^= 0xff;
    const tamperedData = [parts[0], parts[1], parts[2], dataBuf.toString("base64")].join(":");
    assert.throws(() => decryptSecret(tamperedData));

    // Formato v1 malformado
    assert.throws(() => decryptSecret("v1:invalido"));
  });

  test("decryptSecret: suporte a texto legado sem prefixo v1:", () => {
    const legacy = "legacy-pluggy-item-id-123";
    assert.equal(decryptSecret(legacy), legacy);
  });

  // 2. hmacHash & timingSafeEqualString
  test("hmacHash: consistência determinística e formato hex SHA-256", () => {
    const h1 = hmacHash("usuario@cofrinho.app");
    const h2 = hmacHash("usuario@cofrinho.app");
    const h3 = hmacHash("outro@cofrinho.app");

    assert.equal(h1, h2);
    assert.notEqual(h1, h3);
    assert.match(h1, /^[0-9a-f]{64}$/);
  });

  test("timingSafeEqualString: igualdade e comprimentos diferentes", () => {
    assert.equal(timingSafeEqualString("segredo-123", "segredo-123"), true);
    assert.equal(timingSafeEqualString("segredo-123", "segredo-124"), false);
    assert.equal(timingSafeEqualString("abc", "abcd"), false);
    assert.equal(timingSafeEqualString("", "a"), false);
    assert.equal(timingSafeEqualString("", ""), true);
  });

  // 3. maskIp
  test("maskIp: mascara IPv4 e IPv6 corretamente", () => {
    assert.equal(maskIp("192.168.10.42"), "192.168.*.*");
    assert.equal(maskIp("203.0.113.9, 10.0.0.1"), "203.0.*.*");
    assert.equal(maskIp("::ffff:172.16.5.4"), "172.16.*.*");
    assert.equal(maskIp("2001:db8:85a3::8a2e:370:7334"), "2001:db8:*:*");
    assert.equal(maskIp("::1"), "::1");
    assert.equal(maskIp("unknown"), "unknown");
  });

  // 4. detectInjectionAttempt
  test("detectInjectionAttempt: bloqueia payloads maliciosos conhecidos", () => {
    const maliciousPayloads = [
      "' OR 1=1 --",
      "1 UNION SELECT password FROM auth.users",
      "pg_sleep(5)",
      "'; DROP TABLE transactions; --",
      "<script>alert(1)</script>",
      "javascript:alert(1)",
      "\u0000",
    ];

    for (const payload of maliciousPayloads) {
      const result = detectInjectionAttempt(payload);
      assert.equal(
        result.detected,
        true,
        `Deveria bloquear payload malicioso: ${JSON.stringify(payload)}`
      );
    }

    const nested = detectInjectionAttempt({
      user: { description: "'; DROP TABLE transactions; --" },
    });
    assert.equal(nested.detected, true);
  });

  test("detectInjectionAttempt: não gera falso positivo em textos financeiros legítimos", () => {
    const safePayloads = [
      "Restaurante D'Angelo",
      "Mercado São João - 2/10",
      "Pix p/ Ana & Carlos",
      "Uber - Casa/Trabalho",
      "Café 100% Arábica",
    ];

    for (const payload of safePayloads) {
      const result = detectInjectionAttempt(payload);
      assert.equal(
        result.detected,
        false,
        `Falso positivo para texto seguro: ${JSON.stringify(payload)} (motivo: ${result.reason})`
      );
    }
  });

  // 5. Schemas Zod
  test("uuidSchema: aceita UUID válido e rejeita inválidos", () => {
    assert.equal(
      uuidSchema.safeParse("550e8400-e29b-41d4-a716-446655440000").success,
      true
    );
    assert.equal(uuidSchema.safeParse("nao-e-uuid").success, false);
    assert.equal(uuidSchema.safeParse("").success, false);
    assert.equal(uuidSchema.safeParse("123456").success, false);
  });

  test("transactionCreateSchema: rejeita valores negativos, UUIDs inválidos e datas inválidas", () => {
    const valid = transactionCreateSchema.safeParse({
      description: "Mercado São João - 2/10",
      amount: 149.9,
      type: "expense",
      paymentMethod: "pix",
      transactionDate: "2026-12-07",
      categoryId: "550e8400-e29b-41d4-a716-446655440000",
    });
    assert.equal(valid.success, true);

    assert.equal(
      transactionCreateSchema.safeParse({
        description: "Teste negativo",
        amount: -10,
        type: "expense",
        paymentMethod: "pix",
        transactionDate: "2026-12-07",
      }).success,
      false
    );

    assert.equal(
      transactionCreateSchema.safeParse({
        description: "Teste zero",
        amount: 0,
        type: "expense",
        paymentMethod: "pix",
        transactionDate: "2026-12-07",
      }).success,
      false
    );

    assert.equal(
      transactionCreateSchema.safeParse({
        description: "UUID inválido",
        amount: 25,
        type: "expense",
        paymentMethod: "pix",
        transactionDate: "2026-12-07",
        categoryId: "invalid-uuid",
      }).success,
      false
    );

    for (const badDate of ["2026-02-30", "2026/12/07", "data-invalida"]) {
      assert.equal(
        transactionCreateSchema.safeParse({
          description: "Data inválida",
          amount: 25,
          type: "expense",
          paymentMethod: "pix",
          transactionDate: badDate,
        }).success,
        false,
        `Data deveria falhar: ${badDate}`
      );
    }
  });

  test("loginSchema: rejeita e-mails malformados e senhas curtas", () => {
    assert.equal(
      loginSchema.safeParse({
        email: "usuario@cofrinho.app",
        password: "Password123!",
      }).success,
      true
    );

    for (const badEmail of ["invalido", "user@", "@dominio.com", "a b@c.com"]) {
      assert.equal(
        loginSchema.safeParse({
          email: badEmail,
          password: "Password123!",
        }).success,
        false,
        `E-mail deveria falhar: ${badEmail}`
      );
    }

    assert.equal(
      loginSchema.safeParse({
        email: "usuario@cofrinho.app",
        password: "123",
      }).success,
      false
    );
  });

  test("pluggySyncSchema e pluggyWebhookSchema: validam formatos e bloqueiam inputs inválidos", () => {
    assert.equal(
      pluggySyncSchema.safeParse({
        itemId: "item_abc-123",
        institutionName: "Nubank",
        auto: true,
      }).success,
      true
    );
    assert.equal(
      pluggySyncSchema.safeParse({ itemId: "../etc/passwd" }).success,
      false
    );

    assert.equal(
      pluggyWebhookSchema.safeParse({
        event: "transactions/created",
        eventId: "evt_123.abc-1",
        itemId: "550e8400-e29b-41d4-a716-446655440000",
      }).success,
      true
    );
    assert.equal(
      pluggyWebhookSchema.safeParse({
        event: "",
        itemId: "bad/item",
      }).success,
      false
    );
    assert.equal(
      pluggyWebhookSchema.safeParse({
        event: "item/error",
        eventId: "invalid id with spaces",
      }).success,
      false
    );
  });

  test("securitySettingsUpdateSchema: rejeita threshold negativo/zero e e-mail malformado", () => {
    assert.equal(
      securitySettingsUpdateSchema.safeParse({
        alert_email: "seguranca@cofrinho.app",
        notify_on_large_transaction: true,
        large_transaction_threshold: 500,
      }).success,
      true
    );

    assert.equal(
      securitySettingsUpdateSchema.safeParse({
        large_transaction_threshold: -100,
      }).success,
      false
    );

    assert.equal(
      securitySettingsUpdateSchema.safeParse({
        large_transaction_threshold: 0,
      }).success,
      false
    );

    assert.equal(
      securitySettingsUpdateSchema.safeParse({
        alert_email: "email-malformado",
      }).success,
      false
    );
  });

  console.log(`\nTodas as ${passed} verificações de segurança passaram.`);
}

runTests().catch((err) => {
  console.error("Falha nos testes de segurança:", err);
  process.exit(1);
});
