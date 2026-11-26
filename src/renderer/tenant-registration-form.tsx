import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import {
  LOCAL_TENANT_API,
  LOCAL_TENANT_PASSWORD_MIN,
  LOCAL_TENANT_PASSWORD_MAX,
  LOCAL_TENANT_USERNAME_MIN,
  LOCAL_TENANT_USERNAME_MAX,
  REGISTRATION_HUMAN_ACTION,
  type RegistrationStarted,
} from "../shared/local-tenant.js";
import { t } from "./i18n.js";
import { useLocalTenantTurnstile } from "./local-tenant-turnstile.js";

type Step = "email" | "human" | "send" | "finish";
class SignupError extends Error {
  constructor(
    readonly code: string,
    readonly retrySeconds?: number,
  ) {
    super(code);
  }
}
async function post<T>(action: string, body: object): Promise<T> {
  const response = await fetch(LOCAL_TENANT_API + "/" + action, {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    const reason = await response.json().catch(() => null);
    const delay = Number(response.headers.get("retry-after"));
    throw new SignupError(
      reason?.code ??
        (response.status === 429 ? "rate_limited" : "registration_unavailable"),
      delay > 0 ? delay : undefined,
    );
  }
  return response.json() as Promise<T>;
}

function message(code: string) {
  switch (code) {
    case "invalid_email":
      return t("settings.emailVerification.invalidEmail");
    case "challenge_invalid":
      return t("signIn.signupHumanInvalid");
    case "challenge_required":
    case "registration_expired":
    case "registration_required":
      return t("signIn.signupExpired");
    case "challenge_unavailable":
      return t("settings.emailVerification.challengeFailed");
    case "email_code_required":
    case "code_invalid":
      return t("settings.emailVerification.incorrectCode");
    case "code_attempts":
      return t("settings.emailVerification.tooManyCodes");
    case "mail_failed":
      return t("settings.emailVerification.sendFailed");
    case "email_taken":
      return t("signIn.signupEmailTaken");
    case "username_taken":
      return t("signIn.localUsernameTaken");
    case "invalid_username":
      return t("signIn.invalidLocalUsername");
    case "invalid_password":
      return t("signIn.invalidLocalPassword");
    case "password_mismatch":
      return t("signIn.passwordMismatch");
    case "account_limit":
      return t("signIn.localAccountLimit");
    case "rate_limited":
      return t("settings.emailVerification.tooFrequent");
    default:
      return t("signIn.signupUnavailable");
  }
}

export function TenantRegistrationForm({
  onRegistered,
  onBusy,
}: {
  onRegistered: () => void;
  onBusy: (value: boolean) => void;
}) {
  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState("");
  const [started, setStarted] = useState<RegistrationStarted>();
  const [answer, setAnswer] = useState("");
  const [code, setCode] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [retryUntil, setRetryUntil] = useState(0);
  const [remaining, setRemaining] = useState(0);
  const lock = useRef(false);
  const id = useId();
  const prompt = started?.challenge;
  const turnstile = useLocalTenantTurnstile(
    step === "human" && prompt?.kind === "turnstile"
      ? prompt.siteKey
      : undefined,
    REGISTRATION_HUMAN_ACTION,
  );

  useEffect(() => {
    if (!retryUntil) return;
    const tick = () => {
      const seconds = Math.max(0, Math.ceil((retryUntil - Date.now()) / 1000));
      setRemaining(seconds);
      if (!seconds) setRetryUntil(0);
    };
    tick();
    const handle = window.setInterval(tick, 1000);
    return () => window.clearInterval(handle);
  }, [retryUntil]);

  function cooldown(seconds: number) {
    setRemaining(seconds);
    setRetryUntil(Date.now() + seconds * 1000);
  }
  async function begin() {
    setStarted(undefined);
    setAnswer("");
    setCode("");
    const data = await post<RegistrationStarted>("registration/start", {
      email: email.trim(),
    });
    setStarted(data);
    setStep("human");
  }
  async function run(action: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    onBusy(true);
    setError("");
    try {
      await action();
    } catch (cause) {
      const key =
        cause instanceof SignupError ? cause.code : "registration_unavailable";
      setError(message(key));
      if (cause instanceof SignupError && cause.retrySeconds)
        cooldown(cause.retrySeconds);
      if (
        [
          "challenge_invalid",
          "challenge_required",
          "challenge_unavailable",
          "registration_expired",
          "registration_required",
          "code_attempts",
          "mail_failed",
          "rate_limited",
        ].includes(key)
      ) {
        setStarted(undefined);
        setStep("email");
        setAnswer("");
        setCode("");
      }
    } finally {
      lock.current = false;
      setBusy(false);
      onBusy(false);
    }
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    void run(async () => {
      if (step === "email") return begin();
      if (!started) throw new SignupError("registration_expired");
      if (step === "human") {
        await post("registration/human", {
          flow: started.flow,
          answer:
            prompt?.kind === "turnstile" ? turnstile.token : answer.trim(),
        });
        setStep("send");
        return;
      }
      if (step === "send") {
        const { cooldownSeconds } = await post<{ cooldownSeconds: number }>(
          "registration/send-code",
          { flow: started.flow },
        );
        cooldown(cooldownSeconds);
        setStep("finish");
        return;
      }
      if (password !== confirmation) throw new SignupError("password_mismatch");
      await post("sign-up", {
        flow: started.flow,
        code,
        username: username.trim(),
        password,
      });
      onRegistered();
    });
  }
  const label =
    step === "email"
      ? t("signIn.signupStartHuman")
      : step === "human"
        ? t("signIn.signupCheckHuman")
        : step === "send"
          ? t("signIn.signupSendCode")
          : t("signIn.signupFinish");
  const ready =
    step !== "human" ||
    (prompt?.kind === "turnstile"
      ? Boolean(turnstile.token)
      : answer.trim().length === 5);
  return (
    <form
      className="sign-in-form signup-verification"
      onSubmit={submit}
      aria-busy={busy}
    >
      {step === "email" ? (
        <>
          <label htmlFor={id + "-email"}>{t("signIn.email")}</label>
          <input
            id={id + "-email"}
            name="email"
            type="email"
            required
            maxLength={254}
            autoComplete="email"
            value={email}
            disabled={busy}
            onChange={(e) => setEmail(e.currentTarget.value)}
          />
        </>
      ) : (
        <p className="sign-in-message">
          {t("signIn.signupMailbox", { email: email.trim() })}{" "}
          <button
            type="button"
            className="sign-in-text-action"
            disabled={busy}
            onClick={() => {
              setStep("email");
              setStarted(undefined);
              setError("");
              setCode("");
              setRemaining(0);
              setRetryUntil(0);
            }}
          >
            {t("signIn.signupChangeEmail")}
          </button>
        </p>
      )}
      {step === "human" && prompt?.kind === "image" ? (
        <>
          <label htmlFor={id + "-human"}>{t("signIn.signupImageLabel")}</label>
          <div className="signup-image-row">
            <img
              src={prompt.image}
              width="210"
              height="68"
              alt={t("signIn.signupImageAlt")}
            />
            <button
              className="sign-in-text-action"
              type="button"
              disabled={busy}
              onClick={() => void run(begin)}
            >
              {t("signIn.signupNewImage")}
            </button>
          </div>
          <input
            id={id + "-human"}
            name="human-answer"
            required
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={5}
            value={answer}
            disabled={busy}
            onChange={(e) => setAnswer(e.currentTarget.value)}
          />
        </>
      ) : null}
      {step === "human" && prompt?.kind === "turnstile" ? (
        <>
          <div ref={turnstile.container} />
          {turnstile.state === "failed" ? (
            <button
              type="button"
              className="sign-in-text-action"
              onClick={turnstile.reset}
            >
              {t("settings.emailVerification.retryChallenge")}
            </button>
          ) : null}
        </>
      ) : null}
      {step === "send" ? (
        <p role="status" className="sign-in-message">
          {t("signIn.signupHumanPassed")}
        </p>
      ) : null}
      {step === "finish" ? (
        <>
          <p role="status" className="sign-in-message">
            {t("settings.emailVerification.sent", { email: email.trim() })}
          </p>
          <label htmlFor={id + "-code"}>{t("signIn.signupMailCode")}</label>
          <input
            id={id + "-code"}
            name="email-code"
            required
            pattern="[0-9]{6}"
            maxLength={6}
            inputMode="numeric"
            autoComplete="one-time-code"
            value={code}
            disabled={busy}
            onChange={(e) => setCode(e.currentTarget.value)}
          />
          <button
            type="button"
            className="sign-in-text-action"
            disabled={busy || remaining > 0}
            onClick={() => void run(begin)}
          >
            {remaining
              ? t("settings.emailVerification.resendIn", { seconds: remaining })
              : t("signIn.signupResend")}
          </button>
          <label htmlFor={id + "-username"}>{t("signIn.username")}</label>
          <input
            id={id + "-username"}
            name="username"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            required
            minLength={LOCAL_TENANT_USERNAME_MIN}
            maxLength={LOCAL_TENANT_USERNAME_MAX}
            value={username}
            disabled={busy}
            onChange={(e) => setUsername(e.currentTarget.value)}
          />
          <label htmlFor={id + "-pwd"}>{t("signIn.password")}</label>
          <input
            id={id + "-pwd"}
            name="password"
            type="password"
            autoComplete="new-password"
            required
            minLength={LOCAL_TENANT_PASSWORD_MIN}
            maxLength={LOCAL_TENANT_PASSWORD_MAX}
            value={password}
            disabled={busy}
            onChange={(e) => setPassword(e.currentTarget.value)}
          />
          <label htmlFor={id + "-confirm"}>{t("signIn.confirmPassword")}</label>
          <input
            id={id + "-confirm"}
            name="confirm-password"
            type="password"
            autoComplete="new-password"
            required
            minLength={LOCAL_TENANT_PASSWORD_MIN}
            maxLength={LOCAL_TENANT_PASSWORD_MAX}
            value={confirmation}
            disabled={busy}
            onChange={(e) => setConfirmation(e.currentTarget.value)}
          />
        </>
      ) : null}
      {error ? (
        <p role="alert" className="sign-in-message is-error">
          {error}
        </p>
      ) : null}
      <button
        type="submit"
        className="sign-in-submit"
        disabled={busy || !ready || (step === "email" && remaining > 0)}
      >
        {step === "email" && remaining > 0
          ? t("settings.emailVerification.resendIn", { seconds: remaining })
          : label}
      </button>
    </form>
  );
}
