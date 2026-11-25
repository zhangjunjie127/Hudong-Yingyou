import {
  createHash,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from "node:crypto";
import type {
  LocalTenantEmailCodeSent,
  LocalTenantEmailStatus,
} from "../shared/local-tenant.js";
import type {
  LocalTenantAccount,
  LocalTenantAccounts,
} from "./local-tenant-accounts.js";
import type { LocalTenantEmailSender } from "./local-tenant-mail.js";

const TEN_MINUTES = 10 * 60_000;
const DAY_MS = 24 * 60 * 60_000;
const COOLDOWN_MS = 60_000;
const MAX_GUESSES = 5;

interface Challenge {
  email: string;
  salt: Buffer;
  hash: Buffer;
  expiresAt: number;
  attempts: number;
}

export class LocalTenantEmailError extends Error {
  constructor(
    readonly code:
      | "invalid_email"
      | "mail_unavailable"
      | "mail_failed"
      | "already_verified"
      | "email_taken"
      | "rate_limited"
      | "code_invalid"
      | "code_expired"
      | "code_attempts",
    readonly status: 400 | 409 | 429 | 503,
    readonly retryAfterSeconds?: number,
  ) {
    super(code);
  }
}

export class LocalTenantEmailVerification {
  readonly #challenges = new Map<string, Challenge>();
  readonly #sending = new Set<string>();
  #usage: Array<{ accountId: string; email: string; at: number }> = [];

  constructor(
    private readonly accounts: Pick<
      LocalTenantAccounts,
      "hasVerifiedEmail" | "bindVerifiedEmail"
    >,
    private readonly sender: LocalTenantEmailSender | undefined,
  ) {}

  status(account: LocalTenantAccount): LocalTenantEmailStatus {
    const pending = this.#challenges.get(account.id);
    return {
      available: Boolean(this.sender),
      verifiedEmail: account.verifiedEmail,
      pendingEmail:
        pending && pending.expiresAt > Date.now() ? pending.email : undefined,
    };
  }

  async sendCode(
    account: LocalTenantAccount,
    input: string,
  ): Promise<LocalTenantEmailCodeSent> {
    if (!this.sender) throw new LocalTenantEmailError("mail_unavailable", 503);
    if (account.verifiedEmail)
      throw new LocalTenantEmailError("already_verified", 409);
    const email = normalizeTenantEmail(input);
    if (!email) throw new LocalTenantEmailError("invalid_email", 400);
    if (this.accounts.hasVerifiedEmail(email))
      throw new LocalTenantEmailError("email_taken", 409);
    const now = Date.now();
    this.#usage = this.#usage.filter((record) => record.at > now - DAY_MS);
    const sentByAccount = this.#usage.filter(
      (record) => record.accountId === account.id,
    );
    const normalized = email.toLowerCase();
    const sentToEmail = this.#usage.filter(
      (record) => record.email === normalized,
    );
    const retryAt = Math.max(
      (sentByAccount.at(-1)?.at ?? -COOLDOWN_MS) + COOLDOWN_MS,
      sentByAccount.length >= 10 ? sentByAccount[0]!.at + DAY_MS : 0,
      sentToEmail.length >= 5 ? sentToEmail[0]!.at + DAY_MS : 0,
      this.#sending.has(account.id) ? now + 5000 : 0,
    );
    if (retryAt > now)
      throw new LocalTenantEmailError(
        "rate_limited",
        429,
        Math.ceil((retryAt - now) / 1000),
      );

    const code = String(randomInt(1_000_000)).padStart(6, "0");
    const salt = randomBytes(16);
    this.#usage.push({ accountId: account.id, email: normalized, at: now });
    this.#sending.add(account.id);
    try {
      await this.sender(email, code);
    } catch {
      // SMTP errors may contain credentials or recipients. Do not surface them.
      throw new LocalTenantEmailError("mail_failed", 503);
    } finally {
      this.#sending.delete(account.id);
    }
    this.#challenges.set(account.id, {
      email,
      salt,
      hash: hashCode(salt, code),
      expiresAt: Date.now() + TEN_MINUTES,
      attempts: 0,
    });
    return { cooldownSeconds: COOLDOWN_MS / 1000 };
  }

  async verify(
    account: LocalTenantAccount,
    code: string,
  ): Promise<LocalTenantEmailStatus> {
    if (account.verifiedEmail) return this.status(account);
    const challenge = this.#challenges.get(account.id);
    if (!challenge || !/^\d{6}$/.test(code))
      throw new LocalTenantEmailError("code_invalid", 400);
    if (challenge.expiresAt <= Date.now())
      throw new LocalTenantEmailError("code_expired", 400);
    if (challenge.attempts >= MAX_GUESSES)
      throw new LocalTenantEmailError("code_attempts", 400);
    if (!timingSafeEqual(hashCode(challenge.salt, code), challenge.hash)) {
      challenge.attempts++;
      throw new LocalTenantEmailError(
        challenge.attempts >= MAX_GUESSES ? "code_attempts" : "code_invalid",
        400,
      );
    }
    this.#challenges.delete(account.id);
    const status = await this.accounts.bindVerifiedEmail(
      account,
      challenge.email,
    );
    if (status === "email_taken")
      throw new LocalTenantEmailError("email_taken", 409);
    return this.status(account);
  }
}

export function normalizeTenantEmail(input: string): string | undefined {
  const email = input.trim();
  if (email.length > 254) return;
  // Accept one plain mailbox, never a display name, address list or header.
  const match =
    /^([A-Za-z0-9.!#$%&'*+/=?^_\x60{|}~-]{1,64})@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)$/.exec(
      email,
    );
  const local = match?.[1];
  const domain = match?.[2];
  if (!local || !domain) return;
  if (
    local.startsWith(".") ||
    local.endsWith(".") ||
    local.includes("..") ||
    domain
      .split(".")
      .some(
        (part) =>
          part.length > 63 || part.startsWith("-") || part.endsWith("-"),
      )
  )
    return;
  return `${local}@${domain.toLowerCase()}`;
}

function hashCode(salt: Buffer, code: string): Buffer {
  return createHash("sha256").update(salt).update(code).digest();
}
