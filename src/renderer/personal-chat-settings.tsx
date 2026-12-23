import { useState, useEffect } from "react";
import { localTenantApiBase } from "./local-tenant-session.js";
import { t } from "./i18n.js";

export function PersonalChatSettings() {
  const url = localTenantApiBase() + "/personal-chat";
  const [config, setConfig] = useState<{ baseUrl?: string; model?: string }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => {
    void fetch(url)
      .then(async (response) => {
        if (response.status === 404) return;
        if (!response.ok) throw new Error();
        setConfig(await response.json());
      })
      .catch(() => setError(true));
  }, [url]);
  async function save(input: Record<string, unknown>) {
    if (!window.confirm(t("providers.chatRestart"))) return;
    setBusy(true);
    setError(false);
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(input),
      });
      if (!response.ok) throw new Error();
      window.location.reload();
    } catch {
      setError(true);
      setBusy(false);
    }
  }
  const problem = error && (
    <p role="alert" className="settings-error">
      {t("providers.chatError")}
    </p>
  );
  if (!config) return problem || null;
  return (
    <form
      className="settings-detail-section"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        void save(
          Object.fromEntries(
            Array.from(data, ([key, value]) => [key, String(value).trim()]),
          ),
        );
      }}
    >
      <h3>{t("providers.chatTitle")}</h3>
      <p>{config.model ? t("providers.chatSaved") : t("providers.chatHelp")}</p>
      <label className="settings-detail-field">
        {t("providers.chatUrl")}
        <input
          className="settings-search-input"
          name="baseUrl"
          type="url"
          required
          defaultValue={config.baseUrl}
          placeholder="https://api.openai.com/v1"
        />
      </label>
      <label className="settings-detail-field">
        {t("providers.chatModel")}
        <input
          className="settings-search-input"
          name="model"
          required
          defaultValue={config.model}
          maxLength={200}
          placeholder="gpt-4.1"
        />
      </label>
      <label className="settings-detail-field">
        {t("providers.apiKey")}
        <input
          className="settings-search-input"
          name="apiKey"
          required
          type="password"
          autoComplete="new-password"
          maxLength={2048}
        />
      </label>
      {problem}
      <div className="settings-form-actions">
        {config.model && (
          <button
            className="settings-secondary-button"
            type="button"
            disabled={busy}
            onClick={() => void save({ remove: true })}
          >
            {t("providers.chatRemove")}
          </button>
        )}
        <button className="settings-primary-button" disabled={busy}>
          {t("providers.chatSave")}
        </button>
      </div>
    </form>
  );
}
