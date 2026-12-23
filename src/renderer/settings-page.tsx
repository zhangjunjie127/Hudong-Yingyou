import { useEffect, useState, type FormEvent } from "react";
import { ArrowLeft, Check, ChevronRight, ExternalLink } from "./icons.js";
import { useAuth } from "./auth.js";
import { localTenantMode } from "./local-tenant-session.js";
import { LocalTenantEmailSettings } from "./local-tenant-email-settings.js";
import { ModelsSettings, type ModelsView } from "./models-settings.js";
import { AgentsSettings, type AgentsView } from "./agents-settings.js";
import type { SettingsSection } from "./routes.js";
import { UserAvatar } from "./user-avatar.js";
import { readAppearance, setAppearance as persistAppearance, type Appearance } from "./appearance.js";
import { SegmentedControl } from "./segmented-control.js";
import { PluginsSettings } from "./plugins.js";
import type { PluginDetail } from "../shared/plugins.js";
import { readLanguagePreference, setLanguagePreference, t, type LanguagePreference } from "./i18n.js";
import brandMark from "../shared/assets/ohmygame-mark-v2.svg";

const BILLING_DASHBOARD_URL = "https://account.ohmygame.ai/account/billing";
const LANGUAGE_OPTIONS: readonly { value: LanguagePreference; label: string }[] = [
  // Language names stay in their own language so people can find theirs.
  { value: "en", label: "English" },
  { value: "zh-CN", label: "简体中文" },
];

export function SettingsPage({ section, pluginId, onBack, onSectionChange, onPluginChange, onTryPlugin }: {
  section: SettingsSection;
  pluginId?: string;
  onBack: () => void;
  onSectionChange: (section: SettingsSection) => void;
  onPluginChange: (pluginId?: string) => void;
  onTryPlugin: (plugin: PluginDetail, prompt: string, projectId?: string) => Promise<void>;
}) {
  const [modelsView, setModelsView] = useState<ModelsView>({ page: "providers" });
  const [agentsView, setAgentsView] = useState<AgentsView>({ page: "agents" });
  const visibleSection: SettingsSection =
    section === "web-search" || section === "network" ? "account" : section;

  function chooseSection(next: SettingsSection): void {
    if (next === "providers") setModelsView({ page: "providers" });
    if (next === "agents") setAgentsView({ page: "agents" });
    onSectionChange(next);
  }

  return (
    <main className="settings-page-shell">
      <header className="settings-page-header">
        <button className="settings-page-back" type="button" onClick={onBack}>
          <ArrowLeft size={17} />
          <span>{t("settings.backToApp")}</span>
        </button>
      </header>
      <section className="settings-page-content">
        <div className={`settings-page-inner${visibleSection === "plugins" ? " settings-page-inner-plugins" : ""}`}>
          {visibleSection === "account" ? <AccountSettings /> : null}
          {visibleSection === "billing" ? <BillingSettings /> : null}
          {visibleSection === "appearance" ? <AppearanceSettings onOpenProviders={() => chooseSection("providers")} /> : null}
          {visibleSection === "providers" ? <ModelsSettings view={modelsView} onViewChange={setModelsView} onOpenAgents={() => chooseSection("agents")} /> : null}
          {visibleSection === "agents" ? <AgentsSettings view={agentsView} onViewChange={setAgentsView} onOpenProviders={() => chooseSection("providers")} /> : null}
          {visibleSection === "plugins" ? <PluginsSettings pluginId={pluginId} onPluginChange={onPluginChange} onTryPlugin={onTryPlugin} /> : null}
          {visibleSection === "about" ? <AboutSettings /> : null}
        </div>
      </section>
    </main>
  );
}

async function openBillingDashboard(): Promise<void> {
  window.open(BILLING_DASHBOARD_URL, "_blank", "noopener,noreferrer");
}

function BillingSettings() {
  return (
    <section className="settings-panel settings-overview-panel settings-billing-panel">
      <header className="settings-panel-header"><h3>{t("settings.billing.title")}</h3></header>
      <p>{t("settings.billing.description")}</p>
      <button className="settings-primary-button" type="button" onClick={() => void openBillingDashboard()}>
        <span>{t("settings.billing.open")}</span>
        <ExternalLink size={14} aria-hidden="true" />
      </button>
    </section>
  );
}

function AppearanceSettings({ onOpenProviders }: { onOpenProviders: () => void }) {
  const [appearance, setAppearance] = useState<Appearance>(readAppearance);
  const [language, updateLanguage] = useState<LanguagePreference>(readLanguagePreference);

  function chooseAppearance(next: Appearance): void {
    setAppearance(next);
    persistAppearance(next);
  }

  function chooseLanguage(next: LanguagePreference): void {
    updateLanguage(next);
    setLanguagePreference(next);
  }

  return (
    <section className="settings-panel settings-overview-panel settings-appearance-panel">
      <header className="settings-panel-header"><h3>{t("settings.nav.settings")}</h3></header>
      <div className="settings-appearance-group">
        <h4 className="settings-section-heading">{t("settings.appearance.theme")}</h4>
        <fieldset className="settings-theme-options" aria-label={t("settings.appearance.theme")}>
          <ThemeOption appearance="light" selected={appearance === "light"} onSelect={chooseAppearance} />
          <ThemeOption appearance="dark" selected={appearance === "dark"} onSelect={chooseAppearance} />
        </fieldset>
      </div>
      <div className="settings-appearance-group">
        <h4 className="settings-section-heading">{t("settings.appearance.workspace")}</h4>
        <div className="settings-chat-layout-row">
          <span className="settings-chat-layout-label">{t("settings.appearance.language")}</span>
          <SegmentedControl className="settings-language-control" label={t("settings.appearance.languageLabel")} options={LANGUAGE_OPTIONS} value={language} onChange={chooseLanguage} />
        </div>
        <div className="settings-chat-layout-row">
          <span className="settings-chat-layout-label">{t("providers.title")}</span>
          <button type="button" className="settings-secondary-button" onClick={onOpenProviders}>
            {t("modelSelector.manage")} <ChevronRight size={14} aria-hidden="true" />
          </button>
        </div>
      </div>
    </section>
  );
}

function ThemeOption({ appearance, selected, onSelect }: {
  appearance: Appearance;
  selected: boolean;
  onSelect: (appearance: Appearance) => void;
}) {
  const label = t(`settings.appearance.${appearance}`);
  return (
    <button
      className={`settings-theme-option is-${appearance}${selected ? " is-selected" : ""}`}
      type="button"
      aria-pressed={selected}
      onClick={() => onSelect(appearance)}
    >
      <ThemePreview appearance={appearance} />
      <span className="settings-theme-option-label">
        <span>{label}</span>
        {selected ? <Check size={16} aria-hidden="true" /> : null}
      </span>
    </button>
  );
}

function ThemePreview({ appearance }: { appearance: Appearance }) {
  return <span className="settings-theme-preview" aria-hidden="true">
    <span className="settings-theme-preview-sidebar" />
    <ThemePreviewContent />
  </span>;
}

function ThemePreviewContent() {
  return <span className="settings-theme-preview-content">
    <i />
    <i />
    <i />
  </span>;
}

function AccountSettings() {
  const auth = useAuth();
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  return (
    <section className="settings-panel settings-overview-panel settings-account-panel">
      <header className="settings-panel-header"><h3>{t("settings.nav.account")}</h3></header>
      {auth.state.status === "signed-in" ? (
        <>
          <div className="settings-account-row">
            <div className="settings-account-profile">
              <UserAvatar className="settings-account-avatar" name={auth.state.user.name} avatarUrl={auth.state.user.avatarUrl} />
              <span className="settings-account-copy">
                <small>{t("settings.account.signedInAs")}</small>
                <strong>{auth.state.user.name}</strong>
                {auth.state.user.email ? <span>{auth.state.user.email}</span> : null}
              </span>
            </div>
          </div>
          {auth.accountManagement === "unavailable" ? (
            <p className="settings-account-hint">{t("settings.account.unavailable")}</p>
          ) : (
            <AccountEditForms
              key={auth.state.user.id}
              user={auth.state.user}
              management={auth.accountManagement}
              onError={setError}
              onNotice={setNotice}
            />
          )}
        </>
      ) : (
        <button className="settings-primary-button" type="button" onClick={auth.openSignIn}>{t("common.signIn")}</button>
      )}
      {error ? <p className="settings-error" role="alert">{error}</p> : null}
      {notice ? <p className="settings-success" role="status">{notice}</p> : null}
      {localTenantMode && auth.tenantAccountMode === "verified" && auth.state.status === "signed-in" ? <LocalTenantEmailSettings key={auth.state.user.id} /> : null}
    </section>
  );
}

function AccountEditForms({ user, management, onError, onNotice }: {
  user: { name: string; email?: string };
  management: "supabase" | "local-tenant";
  onError: (message?: string) => void;
  onNotice: (message?: string) => void;
}) {
  const auth = useAuth();
  const [name, setName] = useState(user.name);
  const [email, setEmail] = useState(user.email ?? "");
  const [currentPassword, setCurrentPassword] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState<string>();

  useEffect(() => {
    setName(user.name);
  }, [user.name]);

  useEffect(() => {
    setEmail(user.email ?? "");
  }, [user.email]);

  async function run(key: string, action: () => Promise<void>, success: string): Promise<void> {
    setBusy(key);
    onError(undefined);
    onNotice(undefined);
    try {
      await action();
      onNotice(success);
    } catch (cause) {
      onError(errorMessage(cause));
    } finally {
      setBusy(undefined);
    }
  }

  async function saveName(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    await run("name", async () => {
      if (management === "supabase") await auth.updateName(name);
      else await auth.updateLocalAccount({ name });
    }, t("settings.account.nameSaved"));
  }

  async function saveEmail(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    await run("email", async () => {
      if (management !== "supabase") throw new Error(t("settings.account.emailViaVerification"));
      await auth.updateEmail(email);
    }, t("settings.account.emailSent"));
  }

  async function savePassword(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (password !== confirmation) {
      onError(t("settings.account.passwordMismatch"));
      return;
    }
    await run("password", async () => {
      if (management === "supabase") {
        await auth.updatePassword(currentPassword, password);
      } else {
        await auth.updateLocalAccount({ currentPassword, password });
      }
      setCurrentPassword("");
      setPassword("");
      setConfirmation("");
    }, t("settings.account.passwordSaved"));
  }

  return (
    <div className="settings-account-edit">
      <form className="settings-account-form" onSubmit={(event) => void saveName(event)}>
        <h4>{t("settings.account.profileTitle")}</h4>
        <label className="settings-detail-field">
          {t("settings.account.displayName")}
          <input className="settings-search-input" value={name} maxLength={80} required onChange={(event) => setName(event.currentTarget.value)} disabled={!!busy} />
        </label>
        <button className="settings-secondary-button" type="submit" disabled={!!busy || name.trim() === user.name}>{busy === "name" ? t("common.saving") : t("settings.account.saveName")}</button>
      </form>
      {management === "supabase" ? (
        <form className="settings-account-form" onSubmit={(event) => void saveEmail(event)}>
          <h4>{t("settings.account.emailTitle")}</h4>
          <label className="settings-detail-field">
            {t("settings.account.newEmail")}
            <input className="settings-search-input" type="email" autoComplete="email" value={email} maxLength={254} required onChange={(event) => setEmail(event.currentTarget.value)} disabled={!!busy} />
          </label>
          <button className="settings-secondary-button" type="submit" disabled={!!busy || email.trim() === user.email}>{busy === "email" ? t("common.saving") : t("settings.account.changeEmail")}</button>
        </form>
      ) : null}
      <form className="settings-account-form" onSubmit={(event) => void savePassword(event)}>
        <h4>{t("settings.account.passwordTitle")}</h4>
        <label className="settings-detail-field">
          {t("settings.account.currentPassword")}
          <input className="settings-search-input" type="password" autoComplete="current-password" value={currentPassword} required onChange={(event) => setCurrentPassword(event.currentTarget.value)} disabled={!!busy} />
        </label>
        <label className="settings-detail-field">
          {t("settings.account.newPassword")}
          <input className="settings-search-input" type="password" autoComplete="new-password" value={password} minLength={6} maxLength={128} required onChange={(event) => setPassword(event.currentTarget.value)} disabled={!!busy} />
        </label>
        <label className="settings-detail-field">
          {t("settings.account.confirmPassword")}
          <input className="settings-search-input" type="password" autoComplete="new-password" value={confirmation} minLength={6} maxLength={128} required onChange={(event) => setConfirmation(event.currentTarget.value)} disabled={!!busy} />
        </label>
        <button className="settings-secondary-button" type="submit" disabled={!!busy}>{busy === "password" ? t("common.saving") : t("settings.account.changePassword")}</button>
      </form>
    </div>
  );
}

function AboutSettings() {
  return (
    <section className="settings-panel settings-overview-panel">
      <header className="settings-panel-header"><h3>{t("settings.nav.about")}</h3></header>
      <div className="settings-about-summary">
        <div className="settings-about-identity">
          <img className="settings-about-logo" src={brandMark} alt="" />
          <div className="settings-about-copy">
            <div className="settings-about-product">
              <strong>PuTeng Game</strong>
              <span>v{__APP_VERSION__}</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
