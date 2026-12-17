import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { CUSTOM_MODEL_APIS, type CustomProviderModel, type ProviderModelSettings, type ModelRef } from "../shared/contracts.js";
import { addCustomProviderModel, getProviderModels, listModels, removeCustomProviderModel, setProviderModelVisibility } from "./api.js";
import { Check, ChevronDown, ExternalLink, LoaderCircle, Pencil, Plus, Search, Trash2, X } from "./icons.js";
import { SegmentedControl } from "./segmented-control.js";
import { t } from "./i18n.js";
import { request } from "./api.js";

const MODEL_FILTER_OPTIONS = [
  { value: "all", label: t("common.all") },
  { value: "shown", label: t("models.filter.shown") },
  { value: "custom", label: t("models.filter.custom") },
] as const;

export function ProviderModels({ providerId, onEditModels }: { providerId: string; onEditModels?: () => void }) {
  const [settings, setSettings] = useState<ProviderModelSettings>();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "shown" | "custom">("all");
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [deleting, setDeleting] = useState<ModelRef>();
  const [defaultModel, setDefaultModel] = useState<ModelRef>();
  const [hiddenOpen, setHiddenOpen] = useState(false);
  const [probe, setProbe] = useState("");
  async function check(model: ModelRef) {
    if (busy || !window.confirm(t("providers.checkCost", { name: model.id }))) return;
    setBusy(true);
    setProbe("");
    try {
      const { result } = await request<{ result: "ok" | "auth" | "disabled" | "unavailable" | "quota" | "rate" | "timeout" | "format" | "failed" }>(
        "/settings/models/check-screenplay", { method: "POST", body: JSON.stringify({ provider: model.provider, id: model.id }) });
      if (providerRef.current === providerId) setProbe(`${model.id}: ${t(`providers.probe.${result}`)}`);
    } catch {
      if (providerRef.current === providerId) setProbe(`${model.id}: ${t("providers.probe.failed")}`);
    } finally {
      if (providerRef.current === providerId) setBusy(false);
    }
  }
  const providerRef = useRef(providerId);
  useEffect(() => {
    let active = true;
    // Only marks the default; the list works without it.
    void listModels().then((catalog) => { if (active) setDefaultModel(catalog.defaultModel); }).catch(() => undefined);
    return () => { active = false; };
  }, [providerId]);
  providerRef.current = providerId;
  useEffect(() => {
    let active = true, sequence = 0;
    setSettings(undefined);
    setProbe("");
    setEditing(false);
    setAdding(false);
    setDeleting(undefined);
    setBusy(false);
    setQuery("");
    setFilter("all");
    setError(undefined);
    const load = async () => {
      const revision = ++sequence;
      setBusy(true);
      try {
        const loaded = await getProviderModels(providerId);
        if (active && revision === sequence) { setSettings(loaded); setError(undefined); }
      } catch (cause) { if (active && revision === sequence) setError(errorMessage(cause)); }
      finally { if (active && revision === sequence) setBusy(false); }
    };
    void load();
    return () => { active = false; };
  }, [providerId]);

  async function update(operation: () => Promise<ProviderModelSettings>): Promise<boolean> {
    const id = providerId;
    setBusy(true);
    setError(undefined);
    try {
      const loaded = await operation();
      if (providerRef.current !== id) return false;
      setSettings(loaded);
      return true;
    } catch (cause) {
      if (providerRef.current !== id) return false;
      setError(errorMessage(cause));
      return false;
    } finally { if (providerRef.current === id) setBusy(false); }
  }

  const search = query.trim().toLowerCase();
  const matches = (model: ProviderModelSettings["models"][number]) => !search || `${model.name} ${model.id}`.toLowerCase().includes(search);
  const isDefault = (model: ModelRef) => model.provider === defaultModel?.provider && model.id === defaultModel.id;
  const browsing = !editing && !onEditModels;
  const listed = settings?.models.filter((model) => (
    (onEditModels ? true : editing ? filter === "all" || (filter === "shown" ? model.visible : model.custom) : model.visible) && matches(model)
  )) ?? [];
  // While browsing, the default model leads the list; editing keeps the catalog order.
  const models = browsing ? [...listed.filter(isDefault), ...listed.filter((model) => !isDefault(model))] : listed;
  const hiddenModels = browsing ? settings?.models.filter((model) => !model.visible && matches(model)) ?? [] : [];
  const shown = settings?.models.filter((model) => model.visible).length ?? 0;
  function toggleEditing(): void {
    setEditing((value) => !value);
    setError(undefined);
    setAdding(false);
    setDeleting(undefined);
    setQuery("");
    setFilter("all");
  }
  function changeVisibility(models: ProviderModelSettings["models"], visible: boolean): void {
    void update(() => setProviderModelVisibility(providerId, models.map((model) => model.id), visible));
  }
  return <section className={`settings-detail-section provider-models${editing ? " is-editing" : ""}`} aria-label={t("models.title")}>
    <div className="provider-models-heading">
      <h4>{t("models.title")} <small>{settings ? shown : ""}</small></h4>
      {settings ? <div className="provider-models-heading-actions">
        {(editing || !settings.models.length) && settings.canAddCustomModel ? <button className="settings-secondary-button" type="button" disabled={busy || adding} onClick={onEditModels ?? (() => { setAdding(true); setError(undefined); })} aria-expanded={onEditModels ? undefined : adding}>
          <Plus size={13} /><span>{t("models.add")}</span>
        </button> : null}
        <button className="settings-secondary-button" type="button" disabled={busy} onClick={onEditModels ?? toggleEditing} aria-label={editing ? t("models.doneEditing") : t("models.editModels")} aria-pressed={onEditModels ? undefined : editing}>
          {editing ? <Check size={13} /> : <Pencil size={13} />}<span>{editing ? t("common.done") : t("common.edit")}</span>
        </button>
      </div> : null}
    </div>
    {error ? <p className="settings-error" role="alert">{error}</p> : null}
    {probe && <p className="settings-detail-hint" role="status">{probe}</p>}
    {settings?.catalogNotice ? <details className="settings-detail-hint provider-catalog-info"><summary>{t("models.catalogInfo")}</summary><p>{settings.catalogNotice}</p>{settings.catalogDocsUrl ? <a href={settings.catalogDocsUrl} target="_blank" rel="noreferrer">{t("models.officialVersions")} <ExternalLink size={11} /></a> : null}</details> : null}
    {adding && settings ? <CustomModelForm key={providerId} settings={settings} busy={busy} onCancel={() => { setAdding(false); setError(undefined); }} onAdd={async (model) => {
      if (await update(() => addCustomProviderModel(providerId, model))) { setAdding(false); setQuery(""); setFilter("all"); }
    }} /> : null}
    {settings ? <>
      <div className="provider-models-controls">
        <label className="settings-provider-search"><Search size={14} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("models.search")} aria-label={t("models.search")} /></label>
        {editing ? <SegmentedControl className="settings-provider-filters" label={t("models.filter.label")} options={MODEL_FILTER_OPTIONS} value={filter} onChange={setFilter} /> : null}
      </div>
      {editing ? <div className="provider-models-list-actions">
        <span>{t("models.shownCount", { shown, total: settings.models.length })}</span>
        <button type="button" disabled={busy || !models.some((model) => !model.visible)} onClick={() => changeVisibility(models, true)}>{t("common.showAll")}</button>
        <button type="button" disabled={busy || !models.some((model) => model.visible)} onClick={() => changeVisibility(models, false)}>{t("models.hideAll")}</button>
      </div> : null}
      <div className="provider-models-list" role="list" aria-label={editing ? t("models.providerModels") : t("models.shownProviderModels")} aria-busy={busy}>
        {[...models, ...(hiddenOpen ? hiddenModels : [])].map((model) => {
          const description = model.description ? `${model.id} · ${model.description}` : model.name !== model.id ? model.id : undefined;
          const copy = <span className="provider-model-copy"><strong title={model.name}>{model.name}</strong>{isDefault(model) ? <small className="provider-model-default">{t("models.default")}</small> : null}{description ? <small title={description}>{description}</small> : null}</span>;
          const selected = (ref?: ModelRef) => ref?.provider === model.provider && ref.id === model.id;
          return <div className={`provider-model-row${model.visible ? "" : " is-hidden"}${description === model.id ? " is-compact" : ""}`} key={`${model.provider}/${model.id}`} role="listitem">
            {editing || onEditModels ? <label>
              <input type="checkbox" checked={model.visible} disabled={busy || model.capabilities?.length === 0} onChange={(event) => changeVisibility([model], event.target.checked)} aria-label={t("plugins.enableName", { name: model.name })} />
              {copy}
            </label> : <div className="provider-model-readonly">{copy}</div>}
            {model.capabilities ? <span className="custom-model-usage-badges">{model.capabilities.length ? model.capabilities.map((usage) => <small key={usage}>{t(`capability.${usage}`)}</small>) : <small>{t("models.unassigned")}</small>}</span> : model.custom ? <small className="provider-model-custom">{t("models.filter.custom")}</small> : null}
            {model.source ? <small className="provider-model-custom">{model.source === "preset" ? t("models.source.official") : t("models.filter.custom")}</small> : null}
            {!editing && model.visible && (!model.capabilities || model.capabilities.includes("language")) &&
              <button type="button" className="settings-secondary-button" disabled={busy}
                onClick={() => void check(model)}>{t("providers.checkScript")}</button>}
            {editing && model.custom ? selected(deleting) ? <div className="provider-model-delete-confirm">
              <button type="button" className="settings-danger-button" disabled={busy} onClick={() => void update(() => removeCustomProviderModel(model.provider, model.id)).then((removed) => { if (removed) setDeleting(undefined); })}>{t("common.delete")}</button>
              <button type="button" className="icon-button" title={t("models.cancelDeletion")} aria-label={t("models.cancelDeletion")} disabled={busy} onClick={() => setDeleting(undefined)}><X size={13} /></button>
            </div> : <button className="icon-button provider-model-delete" type="button" disabled={busy} title={t("common.deleteName", { name: model.name })} aria-label={t("common.deleteName", { name: model.name })} onClick={() => setDeleting(model)}><Trash2 size={14} /></button> : null}
          </div>;
        })}
        {!models.length ? <p className="settings-empty">{!settings.models.length ? t("models.empty.none") : !editing && !shown ? t("models.empty.noneShown") : t("models.empty.noMatch")}</p> : null}
      </div>
      {hiddenModels.length ? <button className="provider-models-hidden-toggle" type="button" aria-expanded={hiddenOpen} onClick={() => setHiddenOpen((open) => !open)}>
        {t("models.hiddenCount", { count: hiddenModels.length })}<ChevronDown size={12} aria-hidden="true" />
      </button> : null}
    </> : !error ? <div className="settings-loading"><LoaderCircle className="spin" size={16} />{t("providers.loadingModels")}</div> : null}
  </section>;
}

function CustomModelForm({ settings, busy, onAdd, onCancel }: { settings: ProviderModelSettings; busy: boolean; onAdd: (model: CustomProviderModel) => Promise<void>; onCancel: () => void }) {
  const fieldId = useId();
  const [advanced, setAdvanced] = useState(!settings.defaultBaseUrl);
  const [model, setModel] = useState<CustomProviderModel>({ id: "", name: "", api: settings.defaultApi, baseUrl: "", contextWindow: 128_000, maxTokens: 16_384, reasoning: false, supportsImages: false });
  const apis = [...new Set([settings.defaultApi, ...CUSTOM_MODEL_APIS])];
  const field = <K extends keyof CustomProviderModel>(key: K, value: CustomProviderModel[K]) => setModel((current) => ({ ...current, [key]: value }));
  function submit(event: FormEvent): void {
    event.preventDefault();
    void onAdd({ ...model, id: model.id.trim(), name: model.name.trim() || model.id.trim() });
  }
  return <form className="provider-model-form" aria-label={t("models.add")} onSubmit={submit}>
    <label className="settings-detail-field" htmlFor={`${fieldId}-id`}><span className="settings-search-field-label">{t("models.modelId")}</span><input id={`${fieldId}-id`} className="settings-search-input" value={model.id} onChange={(event) => field("id", event.target.value)} placeholder={t("models.modelId")} maxLength={200} required disabled={busy} autoFocus autoComplete="off" spellCheck={false} /></label>
    {advanced ? <div className="provider-model-form-advanced" id={`${fieldId}-advanced`}>
      <div className="provider-model-form-grid">
        <label className="settings-detail-field" htmlFor={`${fieldId}-name`}><span className="settings-search-field-label">{t("models.displayName")}</span><input id={`${fieldId}-name`} className="settings-search-input" value={model.name} onChange={(event) => field("name", event.target.value)} placeholder={model.id || t("models.displayName")} maxLength={200} disabled={busy} /></label>
        <label className="settings-detail-field" htmlFor={`${fieldId}-api`}><span className="settings-search-field-label">{t("providers.api")}</span><select id={`${fieldId}-api`} className="settings-search-input" value={model.api} onChange={(event) => field("api", event.target.value)} disabled={busy}>{apis.map((api) => <option key={api} value={api}>{api}</option>)}</select></label>
        <label className="settings-detail-field provider-model-url-field" htmlFor={`${fieldId}-url`}><span className="settings-search-field-label">{t("providers.baseUrl")}</span><input id={`${fieldId}-url`} className="settings-search-input" type="url" value={model.baseUrl} onChange={(event) => field("baseUrl", event.target.value)} placeholder={settings.defaultBaseUrl ?? "https://api.example.com/v1"} required={!settings.defaultBaseUrl} disabled={busy} /></label>
        <label className="settings-detail-field" htmlFor={`${fieldId}-context`}><span className="settings-search-field-label">{t("models.contextWindow")}</span><input id={`${fieldId}-context`} className="settings-search-input" type="number" min={1} max={100_000_000} step={1} value={model.contextWindow} onChange={(event) => field("contextWindow", Number(event.target.value))} required disabled={busy} /></label>
        <label className="settings-detail-field" htmlFor={`${fieldId}-tokens`}><span className="settings-search-field-label">{t("models.maxOutputTokens")}</span><input id={`${fieldId}-tokens`} className="settings-search-input" type="number" min={1} max={model.contextWindow} step={1} value={model.maxTokens} onChange={(event) => field("maxTokens", Number(event.target.value))} required disabled={busy} /></label>
      </div>
      <div className="provider-model-capabilities">
        <label><input type="checkbox" checked={model.reasoning} onChange={(event) => field("reasoning", event.target.checked)} disabled={busy} />{t("models.reasoning")}</label>
        <label><input type="checkbox" checked={model.supportsImages} onChange={(event) => field("supportsImages", event.target.checked)} disabled={busy} />{t("models.imageInput")}</label>
      </div>
    </div> : null}
    <div className="provider-model-form-footer">
      <button className="provider-model-advanced-toggle" type="button" aria-expanded={advanced} aria-controls={advanced ? `${fieldId}-advanced` : undefined} disabled={busy} onClick={() => setAdvanced((value) => !value)}><ChevronDown size={12} /><span>{t("common.advanced")}</span></button>
      <div className="provider-model-form-actions">
        <button className="settings-secondary-button" type="button" disabled={busy} onClick={onCancel}>{t("common.cancel")}</button>
        <button className="settings-primary-button" type="submit" disabled={busy || !model.id.trim()}>{busy ? <LoaderCircle className="spin" size={13} /> : <Plus size={13} />}<span>{t("common.add")}</span></button>
      </div>
    </div>
  </form>;
}

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}
