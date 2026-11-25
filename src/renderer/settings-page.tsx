import { useEffect, useRef, useState, type CSSProperties } from "react";
import { ArrowLeft, Bot, Check, ExternalLink, Globe2, InfoCircle, Package, Palette, Plug, UserRound, Wifi } from "./icons.js";
import { useAuth } from "./auth.js";
import { localTenantMode } from "./local-tenant-session.js";
import { LocalTenantEmailSettings } from "./local-tenant-email-settings.js";
import { readSidebarWidth } from "./app-sidebar.js";
import { ModelsSettings, type ModelsView } from "./models-settings.js";
import { AgentsSettings, type AgentsView } from "./agents-settings.js";
import type { SettingsSection } from "./routes.js";
import { UserAvatar } from "./user-avatar.js";
import { readAppearance, setAppearance as persistAppearance, type Appearance } from "./appearance.js";
import { WebSearchSettingsPanel } from "./web-search-settings.js";
import { NetworkSettingsPanel } from "./network-settings.js";
import { readChatLayout, setChatLayout, type ChatLayout } from "./chat-layout.js";
import { SegmentedControl } from "./segmented-control.js";
import { PluginsSettings } from "./plugins.js";
import type { PluginDetail } from "../shared/plugins.js";
import { readLanguagePreference, setLanguagePreference, t, type LanguagePreference } from "./i18n.js";
import { ChangelogPanel } from "./changelog-panel.js";
import brandMark from "../shared/assets/ohmygame-mark-v2.svg";

const BILLING_DASHBOARD_URL = "https://account.ohmygame.ai/account/billing";
const CHAT_LAYOUT_OPTIONS: readonly { value: ChatLayout; label: string }[] = [
  { value: "left", label: t("settings.appearance.left") },
  { value: "right", label: t("settings.appearance.right") },
];
const LANGUAGE_OPTIONS: readonly { value: LanguagePreference; label: string }[] = [
  // Language names stay in their own language so people can find theirs.
  { value: "en", label: "English" },
  { value: "zh-CN", label: "简体中文" },
];

const SETTINGS_SECTIONS: Array<{ section: SettingsSection; label: string; icon: typeof UserRound }> = [
  { section: "agents", label: t("settings.nav.agents"), icon: Bot },
  { section: "account", label: t("settings.nav.account"), icon: UserRound },
  { section: "appearance", label: t("settings.nav.appearance"), icon: Palette },
  { section: "web-search", label: t("settings.nav.webSearch"), icon: Globe2 },
  { section: "network", label: t("settings.nav.network"), icon: Wifi },
  { section: "plugins", label: t("settings.nav.plugins"), icon: Package },
  { section: "about", label: t("settings.nav.about"), icon: InfoCircle },
];

export function SettingsPage({ section, pluginId, onBack, onSectionChange, onPluginChange, onTryPlugin, onOpenOnboarding }: {
  section: SettingsSection;
  pluginId?: string;
  onBack: () => void;
  onSectionChange: (section: SettingsSection) => void;
  onPluginChange: (pluginId?: string) => void;
  onTryPlugin: (plugin: PluginDetail, prompt: string, projectId?: string) => Promise<void>;
  onOpenOnboarding?: () => void;
}) {
  const [modelsView, setModelsView] = useState<ModelsView>({ page: "providers" });
  const [agentsView, setAgentsView] = useState<AgentsView>({ page: "agents" });
  const navigation = useRef<HTMLElement>(null);
  const sidebarStyle = { "--sidebar-width": `${readSidebarWidth()}px` } as CSSProperties;

  useEffect(() => {
    if (window.matchMedia("(max-width: 720px)").matches) {
      navigation.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }, [section]);

  function chooseSection(next: SettingsSection): void {
    if (next === "providers") setModelsView({ page: "providers" });
    if (next === "agents") setAgentsView({ page: "agents" });
    onSectionChange(next);
  }

  return (
    <main className="home-shell settings-page-shell" style={sidebarStyle}>
      <aside className="home-sidebar settings-page-sidebar">
        <div className="home-sidebar-header-spacer" aria-hidden="true" />
        <button className="settings-page-back" type="button" onClick={onBack}>
          <ArrowLeft size={17} />
          <span>{t("settings.backToApp")}</span>
        </button>
        <nav className="settings-page-nav" aria-label={t("settings.nav.label")} ref={navigation}>
          <div className="home-nav-label">{t("settings.nav.heading")}</div>
          {SETTINGS_SECTIONS.map((item) => {
            const Icon = item.icon;
            const active = section === item.section;
            return (
              <button className={`settings-page-nav-item${active ? " is-active" : ""}`} type="button" aria-current={active ? "page" : undefined} onClick={() => chooseSection(item.section)} key={item.section}>
                <Icon size={17} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </aside>
      <section className="settings-page-content">
        <div className={`settings-page-inner${section === "plugins" ? " settings-page-inner-plugins" : ""}`}>
          {section === "account" ? <AccountSettings /> : null}
          {section === "billing" ? <BillingSettings /> : null}
          {section === "appearance" ? <AppearanceSettings /> : null}
          {section === "providers" ? <ModelsSettings view={modelsView} onViewChange={setModelsView} onOpenAgents={() => chooseSection("agents")} /> : null}
          {section === "agents" ? <AgentsSettings view={agentsView} onViewChange={setAgentsView} onOpenProviders={() => chooseSection("providers")} /> : null}
          {section === "web-search" ? <WebSearchSettingsPanel /> : null}
          {section === "network" ? <NetworkSettingsPanel /> : null}
          {section === "plugins" ? <PluginsSettings pluginId={pluginId} onPluginChange={onPluginChange} onTryPlugin={onTryPlugin} /> : null}
          {section === "about" ? <AboutSettings onOpenOnboarding={onOpenOnboarding} /> : null}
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

function AppearanceSettings() {
  const [appearance, setAppearance] = useState<Appearance>(readAppearance);
  const [chatLayout, updateChatLayout] = useState<ChatLayout>(readChatLayout);
  const [language, updateLanguage] = useState<LanguagePreference>(readLanguagePreference);

  function chooseAppearance(next: Appearance): void {
    setAppearance(next);
    persistAppearance(next);
  }

  function chooseChatLayout(next: ChatLayout): void {
    updateChatLayout(next);
    setChatLayout(next);
  }

  function chooseLanguage(next: LanguagePreference): void {
    updateLanguage(next);
    setLanguagePreference(next);
  }

  return (
    <section className="settings-panel settings-overview-panel settings-appearance-panel">
      <header className="settings-panel-header"><h3>{t("settings.nav.appearance")}</h3></header>
      <div className="settings-appearance-group">
        <h4 className="settings-section-heading">{t("settings.appearance.theme")}</h4>
        <fieldset className="settings-theme-options" aria-label={t("settings.appearance.theme")}>
          <ThemeOption appearance="system" selected={appearance === "system"} onSelect={chooseAppearance} />
          <ThemeOption appearance="light" selected={appearance === "light"} onSelect={chooseAppearance} />
          <ThemeOption appearance="dark" selected={appearance === "dark"} onSelect={chooseAppearance} />
        </fieldset>
      </div>
      <div className="settings-appearance-group">
        <h4 className="settings-section-heading">{t("settings.appearance.workspace")}</h4>
        <div className="settings-chat-layout-row">
          <span className="settings-chat-layout-label">{t("settings.appearance.chatPosition")}</span>
          <SegmentedControl className="settings-chat-layout-control" label={t("settings.appearance.chatPositionLabel")} options={CHAT_LAYOUT_OPTIONS} value={chatLayout} onChange={chooseChatLayout} />
        </div>
        <div className="settings-chat-layout-row">
          <span className="settings-chat-layout-label">{t("settings.appearance.language")}</span>
          <SegmentedControl className="settings-chat-layout-control" label={t("settings.appearance.languageLabel")} options={LANGUAGE_OPTIONS} value={language} onChange={chooseLanguage} />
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
  if (appearance === "system") {
    return <span className="settings-theme-preview is-system" aria-hidden="true">
      <span className="settings-theme-system-layer">
        <span className="settings-theme-preview-sidebar" />
        <ThemePreviewContent />
      </span>
      <span className="settings-theme-system-layer is-dark">
        <span className="settings-theme-preview-sidebar" />
        <ThemePreviewContent />
      </span>
    </span>;
  }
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
  return (
    <section className="settings-panel settings-overview-panel settings-account-panel">
      <header className="settings-panel-header"><h3>{t("settings.nav.account")}</h3></header>
      {auth.state.status === "signed-in" ? (
        <div className="settings-account-row">
          <div className="settings-account-profile">
            <UserAvatar className="settings-account-avatar" name={auth.state.user.name} avatarUrl={auth.state.user.avatarUrl} />
            <span className="settings-account-copy">
              <small>{t("settings.account.signedInAs")}</small>
              <strong>{auth.state.user.name}</strong>
              {!localTenantMode && auth.state.user.email ? <span>{auth.state.user.email}</span> : null}
            </span>
          </div>
          <button className="settings-danger-button" type="button" onClick={() => void auth.signOut().catch((cause) => setError(errorMessage(cause)))}>{t("common.signOut")}</button>
        </div>
      ) : (
        <button className="settings-primary-button" type="button" onClick={auth.openSignIn}>{t("common.signIn")}</button>
      )}
      {error ? <p className="settings-error" role="alert">{error}</p> : null}
      {localTenantMode && auth.tenantAccountMode === "verified" && auth.state.status === "signed-in" ? <LocalTenantEmailSettings key={auth.state.user.id} /> : null}
    </section>
  );
}

function AboutSettings({ onOpenOnboarding }: { onOpenOnboarding?: () => void }) {
  return (
    <>
      <section className="settings-panel settings-overview-panel">
        <header className="settings-panel-header"><h3>{t("settings.nav.about")}</h3></header>
        <div className="settings-about-summary">
          <div className="settings-about-identity">
            <img className="settings-about-logo" src={brandMark} alt="" />
            <div className="settings-about-copy">
              <div className="settings-about-product">
                <strong>puteng game</strong>
              <span>v{__APP_VERSION__}</span>
              </div>
            </div>
          </div>
        </div>
        <nav className="settings-about-links" aria-label={t("settings.about.projectLinks")}>
          <a href="https://github.com/WhiteTowerAI/ohmygame" target="_blank" rel="noreferrer">GitHub</a>
          <a href="https://github.com/WhiteTowerAI/ohmygame/issues" target="_blank" rel="noreferrer">{t("settings.about.reportIssue")}</a>
        </nav>
        {onOpenOnboarding ? <div><button className="settings-secondary-button" type="button" onClick={onOpenOnboarding}>{t("onboarding.reopen")}</button></div> : null}
      </section>
      <ChangelogPanel currentVersion={__APP_VERSION__} />
    </>
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
