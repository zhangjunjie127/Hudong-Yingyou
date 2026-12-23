import { MODELS_CHANGED_EVENT } from "./api.js";
import { useEffect, useState } from "react";
import { localTenantApiBase } from "./local-tenant-session.js";
import { t } from "./i18n.js";

export function EggApiSettings() {
  const url = localTenantApiBase() + "/eggapi";
  const [configured, setConfigured] = useState<boolean>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [key, setKey] = useState("");
  useEffect(() => {
    void fetch(url)
      .then(async (r) => {
        if (r.status === 404) return;
        if (!r.ok) throw new Error();
        setConfigured((await r.json()).configured);
      })
      .catch(() => setError(t("providers.eggFailed")));
  }, [url]);
  async function update(remove = false) {
    if (remove && !window.confirm(t("providers.eggConfirm"))) return;
    setBusy(true);
    setError("");
    try {
      const r = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(remove ? { remove } : { apiKey: key.trim() }),
      });
      if (!r.ok) {
        setError(
          t(r.status === 400 ? "providers.eggInvalid" : "providers.eggFailed"),
        );
        return;
      }
      setConfigured((await r.json()).configured);
      window.dispatchEvent(new Event(MODELS_CHANGED_EVENT));
      setKey("");
    } catch {
      setError(t("providers.eggFailed"));
    } finally {
      setBusy(false);
    }
  }
  if (configured === undefined)
    return error ? <p role="alert">{error}</p> : null;
  return (
    <form
      className="settings-detail-section"
      onSubmit={(e) => {
        e.preventDefault();
        void update();
      }}
    >
      <h3>EggAPI</h3>
      <p role="status">
        {t(configured ? "providers.eggSaved" : "providers.eggHelp")}
      </p>
      <label className="settings-detail-field">
        EggAPI API Key
        <input
          type="password"
          className="settings-search-input"
          autoComplete="new-password"
          required
          placeholder="egg_…"
          maxLength={516}
          disabled={busy}
          value={key}
          onChange={(e) => setKey(e.target.value)}
        />
      </label>
      {error && (
        <p className="settings-error" role="alert">
          {error}
        </p>
      )}
      <div className="settings-form-actions">
        {configured && (
          <button
            type="button"
            className="settings-secondary-button"
            disabled={busy}
            onClick={() => void update(true)}
          >
            {t("providers.chatRemove")}
          </button>
        )}
        <button
          className="settings-primary-button"
          disabled={busy || !key.trim()}
        >
          {t(busy ? "providers.chatBusy" : "providers.eggSave")}
        </button>
      </div>
    </form>
  );
}
