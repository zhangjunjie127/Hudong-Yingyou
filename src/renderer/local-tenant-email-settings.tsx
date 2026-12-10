import { useEffect, useId, useState, type FormEvent } from "react";
import {
  LOCAL_TENANT_EMAIL_PATH,
  type LocalTenantEmailCodeSent,
  type LocalTenantEmailStatus,
} from "../shared/local-tenant.js";
import { t } from "./i18n.js";
import { localTenantApiBase } from "./local-tenant-session.js";
import { useLocalTenantTurnstile } from "./local-tenant-turnstile.js";

export function LocalTenantEmailSettings() {
  const titleId = useId();
  const [status, setStatus] = useState<LocalTenantEmailStatus>();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<"send" | "verify">();
  const [error, setError] = useState<string>();
  const [cooldown, setCooldown] = useState(0);
  const cooling = cooldown > 0;
  const siteKey =
    status?.available
      ? status.turnstileSiteKey
      : undefined;
  const turnstile = useLocalTenantTurnstile(siteKey);

  useEffect(() => {
    const controller = new AbortController();
    void emailRequest<LocalTenantEmailStatus>("", undefined, controller.signal)
      .then((loaded) => {
        if (controller.signal.aborted) return;
        setStatus(loaded);
        setEmail(loaded.pendingEmail ?? loaded.verifiedEmail ?? "");
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setError(t("settings.emailVerification.loadFailed"));
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!cooling) return;
    const interval = window.setInterval(
      () => setCooldown((value) => Math.max(0, value - 1)),
      1000,
    );
    return () => window.clearInterval(interval);
  }, [cooling]);

  function showError(cause: unknown): void {
    setError(
      cause instanceof EmailRequestError
        ? cause.message
        : t("settings.emailVerification.requestFailed"),
    );
    if (cause instanceof EmailRequestError && cause.retryAfterSeconds)
      setCooldown(cause.retryAfterSeconds);
  }

  async function send(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (busy || cooling || !turnstile.token) return;
    const recipient = email.trim();
    setBusy("send");
    setError(undefined);
    try {
      const sent = await emailRequest<LocalTenantEmailCodeSent>("/send-code", {
        email: recipient,
        turnstileToken: turnstile.token,
      });
      setStatus(
        (current) => current && { ...current, pendingEmail: recipient },
      );
      setCode("");
      setCooldown(sent.cooldownSeconds);
    } catch (cause) {
      showError(cause);
    } finally {
      turnstile.reset();
      setBusy(undefined);
    }
  }

  async function verify(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (busy) return;
    setBusy("verify");
    setError(undefined);
    try {
      const verified = await emailRequest<LocalTenantEmailStatus>("/verify", { code });
      setStatus((current) => ({
        ...verified,
        turnstileSiteKey: verified.turnstileSiteKey ?? current?.turnstileSiteKey,
      }));
      setEmail(verified.verifiedEmail ?? "");
      setCode("");
    } catch (cause) {
      showError(cause);
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <section className="settings-account-email" aria-labelledby={titleId}>
      <h4 id={titleId}>{t("settings.emailVerification.title")}</h4>
      {status?.verifiedEmail ? (
        <p className="settings-success" role="status">
          {t("settings.emailVerification.verified", { email: status.verifiedEmail })}
        </p>
      ) : null}
      {status ? (
        <>
          {siteKey ? (
            <form onSubmit={(event) => void send(event)}>
              <label className="settings-detail-field">
                {t(status.verifiedEmail ? "settings.account.newEmail" : "signIn.email")}
                <input
                  className="settings-search-input"
                  type="email"
                  name="email"
                  autoComplete="email"
                  value={email}
                  onChange={(event) => setEmail(event.currentTarget.value)}
                  maxLength={254}
                  required
                  disabled={!!busy}
                  placeholder={status.verifiedEmail}
                />
              </label>
              <div ref={turnstile.container} />
              {turnstile.state === "waiting" ? (
                <p role="status">
                  {t("settings.emailVerification.challengeRequired")}
                </p>
              ) : turnstile.state === "failed" ? (
                <div>
                  <p className="settings-error" role="alert">
                    {t("settings.emailVerification.challengeFailed")}
                  </p>
                  <button
                    className="settings-secondary-button"
                    type="button"
                    disabled={!!busy}
                    onClick={turnstile.reset}
                  >
                    {t("settings.emailVerification.retryChallenge")}
                  </button>
                </div>
              ) : null}
              <button
                className="settings-primary-button"
                type="submit"
                disabled={!!busy || cooling || !turnstile.token || email.trim().toLowerCase() === status.verifiedEmail?.toLowerCase()}
              >
                {busy === "send"
                  ? t("settings.emailVerification.sending")
                  : cooling
                    ? t("settings.emailVerification.resendIn", {
                        seconds: cooldown,
                      })
                    : t("settings.emailVerification.sendCode")}
              </button>
            </form>
          ) : (
            <p>
              {t(
                status.available
                  ? "settings.emailVerification.challengeNotConfigured"
                  : "settings.emailVerification.unavailable",
              )}
            </p>
          )}
          {status.pendingEmail ? (
            <form onSubmit={(event) => void verify(event)}>
              <p role="status">
                {t("settings.emailVerification.sent", {
                  email: status.pendingEmail,
                })}
              </p>
              <label className="settings-detail-field">
                {t("settings.emailVerification.code")}
                <input
                  className="settings-search-input"
                  type="text"
                  name="code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  value={code}
                  required
                  disabled={!!busy}
                  onChange={(event) =>
                    setCode(event.currentTarget.value.replace(/\D/g, ""))
                  }
                />
              </label>
              <button
                className="settings-primary-button"
                type="submit"
                disabled={!!busy || code.length !== 6}
              >
                {t("settings.emailVerification.verify")}
              </button>
            </form>
          ) : null}
        </>
      ) : !error ? (
        <p role="status">{t("settings.emailVerification.loading")}</p>
      ) : null}
      {error ? (
        <p className="settings-error" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}

class EmailRequestError extends Error {
  constructor(
    message: string,
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
  }
}

async function emailRequest<T>(
  action: string,
  payload?: object,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch(
    localTenantApiBase() + LOCAL_TENANT_EMAIL_PATH + action,
    {
      credentials: "same-origin",
      signal,
      ...(payload
        ? {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(payload),
          }
        : {}),
    },
  );
  if (response.ok) return response.json() as Promise<T>;
  const problem = await response.json().catch(() => null);
  throw new EmailRequestError(
    emailErrorText(problem?.code),
    typeof problem?.retryAfterSeconds === "number"
      ? problem.retryAfterSeconds
      : undefined,
  );
}

function emailErrorText(code: unknown): string {
  switch (code) {
    case "invalid_email":
      return t("settings.emailVerification.invalidEmail");
    case "mail_unavailable":
      return t("settings.emailVerification.unavailable");
    case "mail_failed":
      return t("settings.emailVerification.sendFailed");
    case "challenge_required":
      return t("settings.emailVerification.challengeExpired");
    case "challenge_unavailable":
      return t("settings.emailVerification.challengeFailed");
    case "email_taken":
      return t("settings.emailVerification.emailInUse");
    case "already_verified":
      return t("settings.emailVerification.alreadyVerified");
    case "rate_limited":
      return t("settings.emailVerification.tooFrequent");
    case "code_invalid":
      return t("settings.emailVerification.incorrectCode");
    case "code_expired":
      return t("settings.emailVerification.expiredCode");
    case "code_attempts":
      return t("settings.emailVerification.tooManyCodes");
    default:
      return t("settings.emailVerification.requestFailed");
  }
}
