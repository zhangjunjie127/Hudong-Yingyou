import { chatChoice } from "./chat-choice.js";
import { useState, useEffect } from "react";
import { localTenantApiBase } from "./local-tenant-session.js";
import { t } from "./i18n.js";

export function PersonalChatSettings() {
  const url = localTenantApiBase() + "/personal-chat";
  const [config, setConfig] = useState<{ baseUrl?: string; model?: string }>();
  const [models, setModels] = useState<string[]>([]);
  const [manual, setManual] = useState(false);
  const [message, setMessage] = useState("");
  function reset() {
    setModels([]);
    setManual(false);
    setMessage("");
    setError(false);
  }
  async function discover(input: Record<string, unknown>, choose: boolean) {
    reset();
    setBusy(true);
    try {
      const response = await fetch(url + "/models", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(input),
      });
      if (response.status === 401) {
        setMessage(t("providers.chatDenied"));
        return;
      }
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (!data.models.length) throw new Error();
      const current =
        input.baseUrl === config?.baseUrl ? config?.model : undefined;
      const model = chatChoice(data.models, current);
      setModels(data.models);
      if (!choose && model) await save({ ...input, model });
    } catch {
      setMessage(t("providers.chatUnavailable"));
      setManual(true);
    } finally {
      setBusy(false);
    }
  }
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
        const input = Object.fromEntries(
          Array.from(data, ([key, value]) => [key, String(value).trim()]),
        );
        if (manual || models.length) void save(input);
        else
          void discover(
            input,
            (event.nativeEvent as SubmitEvent).submitter?.id === "choose-chat",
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
          disabled={busy}
          onChange={reset}
          defaultValue={config.baseUrl}
          placeholder="https://api.openai.com/v1"
        />
      </label>
      <label className="settings-detail-field">
        {t("providers.apiKey")}
        <input
          className="settings-search-input"
          name="apiKey"
          disabled={busy}
          onChange={reset}
          required
          type="password"
          autoComplete="new-password"
          maxLength={2048}
        />
      </label>
      {config.model && (
        <p>
          {t("providers.chatCurrent")}: {config.model}
        </p>
      )}
      {message && (
        <p role="alert" className="settings-error">
          {message}
        </p>
      )}
      {(manual || models.length > 0) && (
        <label className="settings-detail-field">
          {t("providers.chatModel")}
          {manual ? (
            <input
              name="model"
              className="settings-search-input"
              required
              maxLength={200}
              placeholder="gpt-4.1"
            />
          ) : (
            <select
              className="settings-search-input"
              name="model"
              required
              defaultValue={chatChoice(models, config.model) ?? ""}
            >
              <option disabled value="">
                {t("providers.chatChoose")}
              </option>
              {models.map((id) => (
                <option key={id} value={id}>
                  {id}
                </option>
              ))}
            </select>
          )}
        </label>
      )}
      {problem}
      <div className="settings-form-actions">
        <button
          type="button"
          className="settings-secondary-button"
          disabled={busy}
          onClick={() => {
            reset();
            setManual(!manual);
          }}
        >
          {manual ? t("providers.chatAuto") : t("providers.chatManual")}
        </button>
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
          {busy
            ? t("providers.chatBusy")
            : manual || models.length
              ? t("providers.chatSave")
              : t("providers.chatConnect")}
        </button>
        {!manual && !models.length && (
          <button
            type="submit"
            id="choose-chat"
            className="settings-secondary-button"
            disabled={busy}
          >
            {t("providers.chatFetch")}
          </button>
        )}
      </div>
    </form>
  );
}
