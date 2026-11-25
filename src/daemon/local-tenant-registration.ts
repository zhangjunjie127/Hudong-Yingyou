import {
  createHmac,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from "node:crypto";
import type { RegistrationPrompt } from "../shared/local-tenant.js";
import { normalizeTenantEmail } from "./local-tenant-email-verification.js";
import type { LocalTenantEmailSender } from "./local-tenant-mail.js";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

export class RegistrationError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    readonly retryAfterSeconds?: number,
  ) {
    super(code);
  }
}

export interface HumanCheck {
  prompt: RegistrationPrompt;
  verify(
    answer: unknown,
    hostname: string,
  ): Promise<"passed" | "invalid" | "unavailable">;
}

interface Flow {
  email: string;
  expires: number;
  human?: HumanCheck;
  allowedToSendUntil?: number;
  code?: Buffer;
  guesses: number;
  completing?: boolean;
}

/** A flow ID is a private, random capability held in the current tab, never a login session. */
export class TenantRegistration {
  private readonly flows = new Map<string, Flow>();
  private readonly secret = randomBytes(32);
  private sent: { email: string; time: number }[] = [];
  private preparing = 0;

  constructor(
    private readonly human: (() => Promise<HumanCheck>) | undefined,
    private readonly sender: LocalTenantEmailSender | undefined,
    private readonly now: () => number = Date.now,
  ) {}

  async start(input: unknown) {
    if (!this.sender || !this.human)
      throw new RegistrationError("registration_unavailable", 503);
    const email = typeof input === "string" && normalizeTenantEmail(input);
    if (!email) throw new RegistrationError("invalid_email", 400);
    const now = this.now();
    for (const [key, flow] of this.flows)
      if (flow.expires <= now) this.flows.delete(key);
    if (this.flows.size + this.preparing >= 512 || this.preparing >= 8)
      throw new RegistrationError("rate_limited", 429, 15);
    this.preparing++;
    try {
      const challenge = await this.human();
      const id = randomBytes(32).toString("base64url");
      this.flows.set(id, {
        email,
        human: challenge,
        guesses: 0,
        expires: now + 5 * MINUTE,
      });
      return { flow: id, challenge: challenge.prompt };
    } finally {
      this.preparing--;
    }
  }

  async passHuman(id: unknown, answer: unknown, hostname: string) {
    const flow = this.get(id);
    const challenge = flow.human;
    if (!challenge) throw new RegistrationError("challenge_required", 403);
    // Reserve before awaiting a remote verifier. Each challenge gets one submission.
    delete flow.human;
    const result = await challenge.verify(answer, hostname);
    if (result !== "passed")
      throw new RegistrationError(
        result === "invalid" ? "challenge_invalid" : "challenge_unavailable",
        result === "invalid" ? 400 : 503,
      );
    if (flow.expires <= this.now())
      throw new RegistrationError("registration_expired", 400);
    flow.allowedToSendUntil = this.now() + 2 * MINUTE;
  }

  async sendCode(id: unknown) {
    const flow = this.get(id);
    if (!this.sender)
      throw new RegistrationError("registration_unavailable", 503);
    const now = this.now();
    if (!flow.allowedToSendUntil || flow.allowedToSendUntil <= now)
      throw new RegistrationError("challenge_required", 403);
    // The decision to send and the quota reservation are atomic within the gateway.
    delete flow.allowedToSendUntil;
    this.sent = this.sent.filter((x) => x.time > now - DAY);
    const mailbox = flow.email.toLowerCase();
    const emails = this.sent.filter((x) => x.email === mailbox);
    const hourly = this.sent.filter((x) => x.time > now - 60 * MINUTE);
    const retryAt = Math.max(
      (emails.at(-1)?.time ?? -MINUTE) + MINUTE,
      emails.length >= 5 ? emails[0]!.time + DAY : 0,
      hourly.length >= 60 ? hourly[0]!.time + 60 * MINUTE : 0,
      this.sent.length >= 240 ? this.sent[0]!.time + DAY : 0,
    );
    if (retryAt > now)
      throw new RegistrationError(
        "rate_limited",
        429,
        Math.ceil((retryAt - now) / 1000),
      );
    this.sent.push({ email: mailbox, time: now });
    const code = String(randomInt(1_000_000)).padStart(6, "0");
    try {
      await this.sender(flow.email, code);
    } catch {
      throw new RegistrationError("mail_failed", 503);
    }
    // Only the latest delivered code for this mailbox can complete registration.
    for (const [otherId, other] of this.flows) {
      if (other !== flow && other.code && other.email.toLowerCase() === mailbox)
        this.flows.delete(otherId);
    }
    flow.code = this.digest(id as string, code);
    flow.expires = this.now() + 10 * MINUTE;
    flow.guesses = 0;
    return { cooldownSeconds: 60 };
  }

  async finish<T>(
    id: unknown,
    code: unknown,
    create: (verifiedEmail: string) => Promise<T>,
  ): Promise<T> {
    const flow = this.get(id);
    if (!flow.code || flow.completing)
      throw new RegistrationError("email_code_required", 403);
    if (flow.guesses >= 5) throw new RegistrationError("code_attempts", 429);
    if (
      typeof code !== "string" ||
      !/^\d{6}$/.test(code) ||
      !timingSafeEqual(this.digest(id as string, code), flow.code)
    ) {
      flow.guesses++;
      throw new RegistrationError(
        flow.guesses >= 5 ? "code_attempts" : "code_invalid",
        400,
      );
    }
    flow.completing = true;
    try {
      const account = await create(flow.email);
      this.flows.delete(id as string);
      return account;
    } finally {
      flow.completing = false;
    }
  }

  private get(id: unknown): Flow {
    if (typeof id !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(id))
      throw new RegistrationError("registration_required", 403);
    const flow = this.flows.get(id);
    if (!flow || flow.expires <= this.now()) {
      this.flows.delete(id);
      throw new RegistrationError("registration_expired", 400);
    }
    return flow;
  }

  private digest(id: string, code: string): Buffer {
    return createHmac("sha256", this.secret)
      .update(id)
      .update(":")
      .update(code)
      .digest();
  }
}
