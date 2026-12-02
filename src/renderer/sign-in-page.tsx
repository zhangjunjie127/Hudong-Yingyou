import { useId, useState, type FormEvent, type ReactNode } from "react";
import brandMark from "../shared/assets/ohmygame-mark-v2.svg";
import signInPoster from "../shared/assets/sign-in-poster.webp";
import { LOCAL_TENANT_LOGIN_MAX, LOCAL_TENANT_PASSWORD_MAX, LOCAL_TENANT_PASSWORD_MIN, LOCAL_TENANT_USERNAME_MAX, LOCAL_TENANT_USERNAME_MIN } from "../shared/local-tenant.js";
import { ArrowLeft, Eye, EyeClosed, LoaderCircle } from "./icons.js";
import { ProviderButton, type SignInProvider } from "./sign-in-dialog.js";
import { t } from "./i18n.js";

export type SignInPageMode = "loading" | "sign-in" | "sign-up" | "reset" | "recovery";

interface SignInPageProps {
  mode: SignInPageMode;
  configured: boolean;
  localDebug: boolean;
  localAccount?: boolean;
  manualAccounts?: boolean;
  registrationForm?: ReactNode;
  busy: boolean;
  error?: string;
  notice?: string;
  pendingProvider?: SignInProvider;
  onModeChange: (mode: SignInPageMode) => void;
  onSubmit: (identifier: string, password: string, confirmation?: string) => Promise<void>;
  onLocalSignIn: () => void;
  onSignIn: (provider: SignInProvider) => void;
  onCancelProvider: () => void;
  onCancelRecovery: () => void;
}

export function SignInPage({
  mode,
  configured,
  localDebug,
  localAccount = false,
  manualAccounts = false,
  registrationForm,
  busy,
  error,
  notice,
  pendingProvider,
  onModeChange,
  onSubmit,
  onLocalSignIn,
  onSignIn,
  onCancelProvider,
  onCancelRecovery,
}: SignInPageProps) {
  const identifierId = useId();
  const passwordId = useId();
  const confirmationId = useId();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [confirmationVisible, setConfirmationVisible] = useState(false);
  const isLoading = mode === "loading";
  const needsPassword = mode === "sign-in" || mode === "sign-up" || mode === "recovery";
  const needsConfirmation = mode === "sign-up" || mode === "recovery";
  const passwordMinimum = localAccount ? LOCAL_TENANT_PASSWORD_MIN : 8;
  const title = mode === "sign-up"
    ? t("signIn.createAccount")
    : mode === "reset"
      ? t("signIn.resetTitle")
      : mode === "recovery"
        ? t("signIn.newPasswordTitle")
        : t("signIn.welcome");
  const submitLabel = mode === "sign-up"
    ? t("signIn.createAccount")
    : mode === "reset"
      ? t("signIn.sendReset")
      : mode === "recovery"
        ? t("signIn.savePassword")
        : t("signIn.continue");
  const pageDescription = mode === "sign-up"
    ? t(localAccount ? "signIn.localCreateDescription" : "signIn.createDescription")
    : mode === "reset"
      ? t("signIn.resetDescription")
      : mode === "recovery"
        ? t("signIn.newPasswordDescription")
        : t(!configured && localDebug ? "signIn.localDebugWelcome" : manualAccounts ? "signIn.manualLoginDescription" : localAccount ? "signIn.localLoginDescription" : "signIn.loginDescription");

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    void onSubmit(identifier.trim(), password, confirmation);
  }

  function changeMode(nextMode: SignInPageMode): void {
    setPassword("");
    setConfirmation("");
    setPasswordVisible(false);
    setConfirmationVisible(false);
    onModeChange(nextMode);
  }

  return (
    <main className="sign-in-page" data-ui>
      <section className="sign-in-brand-panel" aria-label="PuTeng Game">
        <img className="sign-in-poster" src={signInPoster} alt="" fetchPriority="high" />
        <div className="sign-in-brand-header">
          <img className="sign-in-brand-mark" src={brandMark} alt="" />
          <span className="sign-in-brand-name">PuTeng Game</span>
        </div>
        <div className="sign-in-brand-copy">
          <h1>{t("signIn.brandLead")}<br />{t("signIn.brandLink")}<em>{t("signIn.brandFocus")}</em>{t("signIn.brandEnd")}</h1>
          <p className="sign-in-brand-caption">Interactive Film &amp; Game Studio</p>
        </div>
      </section>

      <section className="sign-in-form-panel">
        {isLoading ? (
          <div className="sign-in-loading" role="status">
            <LoaderCircle className="spin" size={20} aria-hidden="true" />
            <span>{t("signIn.restoringSession")}</span>
          </div>
        ) : (
          <div className="sign-in-form-content">
            <header className="sign-in-form-heading">
              {mode === "recovery" ? (
                <button className="sign-in-back" type="button" onClick={onCancelRecovery}>
                  <ArrowLeft size={15} aria-hidden="true" />
                  {t("signIn.backToSignIn")}
                </button>
              ) : null}
              <h2>{title}</h2>
              <p>{pageDescription}</p>
            </header>

            {configured ? (
              <>
                {localAccount && mode === "sign-up" ? registrationForm : <form className="sign-in-form" onSubmit={submit} aria-busy={busy}>
                  {mode !== "recovery" ? (
                    <>
                      <label htmlFor={identifierId}>{t(manualAccounts ? "signIn.username" : localAccount ? "signIn.usernameOrEmail" : "signIn.email")}</label>
                      <input
                        id={identifierId}
                        name={localAccount ? "username" : "email"}
                        type={localAccount ? "text" : "email"}
                        autoComplete={localAccount ? "username" : "email"}
                        autoCapitalize={localAccount ? "none" : undefined}
                        spellCheck={localAccount ? false : undefined}
                        minLength={localAccount && mode === "sign-up" ? LOCAL_TENANT_USERNAME_MIN : undefined}
                        maxLength={localAccount ? (mode === "sign-up" ? LOCAL_TENANT_USERNAME_MAX : LOCAL_TENANT_LOGIN_MAX) : undefined}
                        required
                        value={identifier}
                        onChange={(event) => setIdentifier(event.currentTarget.value)}
                        disabled={busy}
                      />
                    </>
                  ) : null}
                  {needsPassword ? (
                    <>
                      <label htmlFor={passwordId}>{mode === "recovery" ? t("signIn.newPassword") : t("signIn.password")}</label>
                      <div className="sign-in-password-control">
                        <input
                          id={passwordId}
                          name={mode === "recovery" ? "new-password" : "password"}
                          type={passwordVisible ? "text" : "password"}
                          autoComplete={mode === "sign-in" ? "current-password" : "new-password"}
                          minLength={mode === "sign-in" ? undefined : passwordMinimum}
                          maxLength={localAccount ? LOCAL_TENANT_PASSWORD_MAX : undefined}
                          required
                          value={password}
                          onChange={(event) => setPassword(event.currentTarget.value)}
                          disabled={busy}
                        />
                        <button
                          className="sign-in-password-toggle"
                          type="button"
                          aria-label={t(passwordVisible ? "signIn.hidePassword" : "signIn.showPassword")}
                          title={t(passwordVisible ? "signIn.hidePassword" : "signIn.showPassword")}
                          aria-controls={passwordId}
                          aria-pressed={passwordVisible}
                          disabled={busy}
                          onClick={() => setPasswordVisible((visible) => !visible)}
                        >
                          {passwordVisible ? <EyeClosed size={19} aria-hidden="true" /> : <Eye size={19} aria-hidden="true" />}
                        </button>
                      </div>
                    </>
                  ) : null}
                  {needsConfirmation ? (
                    <>
                      <label htmlFor={confirmationId}>{t("signIn.confirmPassword")}</label>
                      <div className="sign-in-password-control">
                        <input
                          id={confirmationId}
                          name="confirm-password"
                          type={confirmationVisible ? "text" : "password"}
                          autoComplete="new-password"
                          minLength={passwordMinimum}
                          maxLength={localAccount ? LOCAL_TENANT_PASSWORD_MAX : undefined}
                          required
                          value={confirmation}
                          onChange={(event) => setConfirmation(event.currentTarget.value)}
                          disabled={busy}
                        />
                        <button
                          className="sign-in-password-toggle"
                          type="button"
                          aria-label={t(confirmationVisible ? "signIn.hidePassword" : "signIn.showPassword")}
                          title={t(confirmationVisible ? "signIn.hidePassword" : "signIn.showPassword")}
                          aria-controls={confirmationId}
                          aria-pressed={confirmationVisible}
                          disabled={busy}
                          onClick={() => setConfirmationVisible((visible) => !visible)}
                        >
                          {confirmationVisible ? <EyeClosed size={19} aria-hidden="true" /> : <Eye size={19} aria-hidden="true" />}
                        </button>
                      </div>
                    </>
                  ) : null}
                  {mode === "sign-in" && !localAccount ? (
                    <button className="sign-in-text-action" type="button" onClick={() => changeMode("reset")}>
                      {t("signIn.forgotPassword")}
                    </button>
                  ) : null}
                  {error ? <p className="sign-in-message is-error" role="alert">{error}</p> : null}
                  {notice ? <p className="sign-in-message" role="status">{notice}</p> : null}
                  <button className="sign-in-submit" type="submit" disabled={busy || Boolean(pendingProvider)}>
                    {busy ? <LoaderCircle className="spin" size={16} aria-hidden="true" /> : null}
                    {submitLabel}
                  </button>
                </form>}

                {mode === "sign-in" && !localAccount ? (
                  <>
                    <div className="sign-in-divider"><span>{t("signIn.or")}</span></div>
                    <div className="sign-in-actions">
                      <ProviderButton provider="google" configured={configured} pendingProvider={pendingProvider} onSignIn={onSignIn} />
                      <ProviderButton provider="github" configured={configured} pendingProvider={pendingProvider} onSignIn={onSignIn} />
                    </div>
                    {pendingProvider ? <p className="sign-in-message" role="status">{t("signIn.completeInBrowser", { provider: pendingProvider === "google" ? "Google" : "GitHub" })}</p> : null}
                    {pendingProvider ? (
                      <button className="sign-in-back" type="button" onClick={onCancelProvider}>{t("signIn.cancelSignIn")}</button>
                    ) : null}
                  </>
                ) : null}

                {!manualAccounts && (mode === "sign-in" || mode === "sign-up") ? (
                  <p className="sign-in-switch">
                    {mode === "sign-in" ? t("signIn.noAccount") : t("signIn.haveAccount")}
                    <button type="button" disabled={localAccount && busy} onClick={() => changeMode(mode === "sign-in" ? "sign-up" : "sign-in")}>
                      {mode === "sign-in" ? t("signIn.signUpAction") : t("signIn.signInAction")}
                    </button>
                  </p>
                ) : null}
                {mode === "reset" ? (
                  <button className="sign-in-back sign-in-back-bottom" type="button" onClick={() => changeMode("sign-in")}>
                    <ArrowLeft size={15} aria-hidden="true" />
                    {t("signIn.backToSignIn")}
                  </button>
                ) : null}
              </>
            ) : localDebug ? (
              <div className="sign-in-local">
                <p>{t("signIn.localDebugDescription")}</p>
                <button className="sign-in-submit" type="button" onClick={onLocalSignIn}>{t("signIn.localDebugAction")}</button>
              </div>
            ) : (
              <p className="sign-in-message is-error" role="alert">{t("signIn.unavailable")}</p>
            )}
          </div>
        )}
      </section>
    </main>
  );
}
