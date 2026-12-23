import { EggApiSettings } from "./eggapi-settings.js";
import { PersonalChatSettings } from "./personal-chat-settings.js";
import { localTenantMode } from "./local-tenant-session.js";
import { ArrowLeft, ChevronDown, ChevronRight, Code2, ExternalLink, LoaderCircle, Pencil, Search, Server, Plus, Plug, RefreshCw, Settings, Trash2, UserRound } from "./icons.js";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import type {
  CustomProviderDetails,
  CustomProviderModel,
  ModelAuthMethod,
  ModelAuthNotification,
  ImageModel,
  ModelProviderSummary,
  ProviderCapability,
  ProviderSummary,
  VideoModel,
} from "../shared/contracts.js";
import {
  getCustomProvider,
  discoverCustomProviderModels,
  saveCustomProvider,
  removeProvider,
  setProviderEnabled,
  getOpenAIEndpointSettings,
  listProviders,
  listImageModelCatalog,
  notifyAgentModelsChanged,
  updateOpenAIEndpointSettings,
  updateMinimaxApiKey,
  updateSeedanceApiKey,
  updateVolcengineTtsApiKey,
  updateVolcengineSeedAudioApiKey,
  getVolcengineTtsSettings,
  saveVolcengineTtsDefaultVoiceId,
  previewVolcengineTtsSpeech,
  listVideoModelCatalog,
  listAudioModelCatalog,
} from "./api.js";
import { AUDIO_VOICE_ID_MAX_LENGTH, AUDIO_VOICE_ID_PATTERN, VOLCENGINE_TTS_VOICES, type AudioModel } from "../shared/audio.js";
import { CustomProviderDialog, PROVIDER_API_LABELS, type CustomProviderField } from "./custom-provider-dialog.js";
import { ProviderModels } from "./provider-models.js";
import { OpenAIImageModels } from "./openai-image-models.js";
import { ProviderResponsesTransport } from "./responses-transport-settings.js";
import { GlobalMediaModelDefaults } from "./media-model-defaults.js";
import { openModelAuthExternal as openExternal, useModelProviderAuth } from "./use-model-provider-auth.js";
import { SegmentedControl } from "./segmented-control.js";
import { useAuth } from "./auth.js";
import { MODELS_CHANGED_EVENT } from "./api.js";
import { isLocalModelProvider, LOCAL_MODEL_PROVIDERS, withLocalModelProviders, type LocalModelProviderId } from "./local-model-providers.js";
import { groupProviders } from "./provider-groups.js";
import { language, t } from "./i18n.js";
import { directAPIs, defaultVideoSettings, wanRegions, isWanEndpoint } from "../shared/custom-models.js";

const sources = [
  { value: "official", label: language === "en" ? "Official API" : "官方 API" },
  { value: "relay", label: language === "en" ? "Third-party API" : "第三方 API" },
  { value: "local", label: t("providers.group.local") },
] as const;
type Source = typeof sources[number]["value"];
const videos = {
  HappyWan: { protocol:"happywan", id:"happywan", name:"HappyWan · 阿里云百炼" },
  SandAI: { protocol:"seedance", id:"magi-2", name:"Sand AI · MAGI-2" },
  PixVerse: { protocol: "pixverse", id: "v7", name: "PixVerse V7" },
  Kling: { protocol: "kling", id: "kling-4.5-preview", name: language === "en" ? "Kling 4.5 Preview" : "可灵 Kling 4.5 Preview" },
} as const;
type Vendor = keyof typeof videos;
const videoVendors = Object.keys(videos) as Vendor[];
const families: Record<string, string> = { openai: "GPT / GPT Image", google: "Gemini", anthropic: "Claude", deepseek: "DeepSeek",
  "volcengine-ark": language==="en" ? "Seedream / Seedance 2.6" : "火山引擎 · 即梦 Seedream / Seedance 2.6" };
const keyEndpoints = new Map([
  ["openai", { baseUrl: directAPIs.OpenAI, api: "openai-completions" }],
  ["google", { baseUrl: directAPIs.Gemini, api: "google-generative-ai" }],
  ["deepseek", { baseUrl: directAPIs.DeepSeek, api: "openai-completions" }],
]);
function officialTemplate(vendor: Vendor, workspace:string, region:string) {
  const video = videos[vendor];
  const baseUrl = vendor === "HappyWan" ? `https://${workspace}.${region}.maas.aliyuncs.com/api/v1` : directAPIs[vendor];
  if (vendor === "HappyWan" && !isWanEndpoint(baseUrl)) throw new Error("请检查百炼工作空间 ID 和地域");
  const config = defaultVideoSettings(video.protocol);
  if (vendor === "SandAI") {
    config.resolutions = ["1080p"];
    config.durations = Array.from({length:27},(_,i)=>i+4);
    config.referenceModes = ["frame"];
  }
  return {
    name: vendor, baseUrl, authentication: "api_key" as const,
    api: "openai-completions", modelConfigurationVersion: 2 as const,
    models: [{
      id: video.id, name: video.name,
      api: "openai-completions", contextWindow: 128000, maxTokens: 16384,
      reasoning: false, supportsImages: false, usages: { video: config },
    }],
  };
}

async function loadProviderRows(): Promise<ProviderSummary[]> {
  const rows = await listProviders();
  const saved = await Promise.all(rows.filter(p => p.custom && p.apiSource === "official")
    .map(p => getCustomProvider(p.id)));
  if (mediaOnlySettings) {
    const limited: ProviderSummary[] = [];
    for (const vendor of ["OpenAI","PixVerse"] as const) {
      const image = vendor==="OpenAI";
      const name = image ? "GPT Image 2.6" : "PixVerse V7";
      const entry = saved.find(p=>p.baseUrl===directAPIs[vendor] && p.models.length===1 &&
        (image ? p.models[0]?.id==="gpt-image-2.6" && p.models[0].usages?.image :
          p.models[0]?.id==="v7" && p.models[0].usages?.video?.protocol==="pixverse"));
      const row = entry && rows.find(p=>p.id===entry.id);
      limited.push({
        ...(row ?? {id:`official-${vendor}`,apiSource:"official",configured:false,methods:[],status:"not_configured"}),
        name,capabilities:[image?"image":"video"],
      });
    }
    return limited;
  }
  if (!saved.some(p=>p.baseUrl===directAPIs.OpenAI && p.models.some(m=>/^gpt-(6\.3|image-2\.6)(-|$)/i.test(m.id)))) {
    rows.unshift({id:"official-OpenAI",name:"OpenAI · GPT-6.3 / GPT Image 2.6",apiSource:"official",configured:false,
      methods:[],capabilities:["language","image"],status:"not_configured"});
  }
  for (const vendor of videoVendors) {
    const video = videos[vendor];
    const existing = saved.find(p => (vendor==="HappyWan" ? isWanEndpoint(p.baseUrl) : p.baseUrl === directAPIs[vendor]) && p.models.some(m => m.id === video.id && m.usages?.video?.protocol === video.protocol));
    if (existing) {
      const row = rows.find(p => p.id === existing.id);
      if (row && row.name === vendor) row.name = video.name;
    } else rows.unshift({ id: `official-${vendor}`, name: video.name, apiSource: "official", configured: false,
      methods: [], capabilities: ["video"], status: "not_configured" });
  }
  return rows;
}

const mediaOnlySettings = true;

function OfficialModelKeySettings({ vendor, onBack, existingId }: { vendor: Vendor | "OpenAI"; onBack: () => void; existingId?:string }) {
  const verify = vendor==="Kling" || vendor==="PixVerse" || vendor==="OpenAI";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  async function connect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const apiKey = String(new FormData(event.currentTarget).get("key") ?? "").trim();
    if (!apiKey) return;
    setBusy(true);
    setError(undefined);
    try {
      if (vendor==="OpenAI") {
        const connection = {baseUrl:directAPIs.OpenAI,api:"openai-responses",authentication:"api_key" as const,apiKey};
        const catalog = await discoverCustomProviderModels(connection);
        const models = catalog.models.filter(m=>mediaOnlySettings ? m.id==="gpt-image-2.6" : /^gpt-(6\.3|image-2\.6)(-|$)/i.test(m.id));
        if (!models.length) throw new Error(language==="en"?"No matching models available":mediaOnlySettings?"当前密钥未列出 GPT Image 2.6":"当前密钥未列出 GPT-6.3 或 GPT Image 2.6");
        if (existingId) await saveCustomProvider({...await getCustomProvider(existingId),apiKey},existingId);
        else await saveCustomProvider({...connection,name:mediaOnlySettings?"GPT Image 2.6":"OpenAI · GPT-6.3 / GPT Image 2.6",modelConfigurationVersion:2,models});
        onBack();
        return;
      }
      const form = new FormData(event.currentTarget);
      const settings = officialTemplate(vendor,String(form.get("workspace")).trim(),String(form.get("region")));
      const { baseUrl, api, authentication } = settings;
      if (verify) {
        const check = await discoverCustomProviderModels({ baseUrl, api, authentication, apiKey });
        if (check.source !== "verified") throw new Error(language === "en" ? "Key not verified" : "未能验证密钥");
      }
      await saveCustomProvider({ ...(existingId ? await getCustomProvider(existingId) : settings), apiKey },existingId);
      onBack();
    } catch (cause) { setError(errorMessage(cause)); setBusy(false); }
  }
  return <section className="settings-panel settings-provider-detail">
    <h3>{vendor==="OpenAI"?(mediaOnlySettings?"GPT Image 2.6":"OpenAI · GPT-6.3 / GPT Image 2.6"):videos[vendor].name}</h3>
    <form className="settings-detail-section" onSubmit={connect}>
      {vendor==="HappyWan" && <>
        <label className="settings-detail-field">{language==="en"?"Workspace ID":"百炼工作空间 ID"}
          <input required className="settings-search-input" name="workspace" disabled={busy} />
        </label>
        <label className="settings-detail-field">{language==="en"?"Region":"地域"}
          <select name="region" disabled={busy}>{wanRegions.map(region=><option key={region}>{region}</option>)}</select>
        </label>
      </>}
      <label className="settings-detail-field">{t("providers.apiKey")}
        <input autoFocus required className="settings-search-input" name="key" type="password" autoComplete="new-password" disabled={busy} />
      </label>
      {error && <p className="settings-error" role="alert">{error}</p>}
      <div className="settings-form-actions">
        <button className="settings-secondary-button" type="button" disabled={busy} onClick={onBack}>{t("common.cancel")}</button>
        <button className="settings-primary-button" disabled={busy}>{busy ? t("providers.status.checking") : !verify ? (language==="en"?"Save":"保存") : language === "en" ? "Verify and save" : "验证并保存"}</button>
      </div>
    </form>
  </section>;
}

export type ModelsView = { page: "providers" } | { page: "provider"; provider: ProviderSummary };

const SEEDANCE_PROVIDER_IDS = new Set(["volcengine-ark", "byteplus-modelark"]);
const MINIMAX_PROVIDER_IDS = new Set(["minimax-video-cn", "minimax-video-global"]);
const PROVIDER_CAPABILITY_FILTERS: Array<{ value: "all" | ProviderCapability; label: string }> = [
  { value: "all", label: t("common.all") },
  { value: "language", label: language === "en" ? "Language" : "语言模型" },
  { value: "image", label: language === "en" ? "Image" : "生图模型" },
  { value: "video", label: language === "en" ? "Video" : "生视频模型" },
  { value: "audio", label: language === "en" ? "Audio" : "音频模型" },
];
/** Searches that look for a coding agent, which lives in Agents rather than here. */
const CODING_AGENT_SEARCH = /claude|codex|opencode|\bcli\b|agent|智能体/;
const PROVIDER_CAPABILITY_LABELS: Record<ProviderCapability, string> = {
  language: t("capability.language"),
  image: t("capability.image"),
  video: t("capability.video"),
  audio: t("capability.audio"),
};

export function ModelsSettings({ view, onViewChange, onOpenAgents }: { view: ModelsView; onViewChange: (view: ModelsView) => void; onOpenAgents: () => void }) {
  const openProvider = (provider: ProviderSummary): void => onViewChange({ page: "provider", provider });
  if (mediaOnlySettings && view.page==="provider") {
    const vendor = view.provider.name==="PixVerse V7" ? "PixVerse" : view.provider.name==="GPT Image 2.6" ? "OpenAI" : undefined;
    if (vendor) return <OfficialModelKeySettings vendor={vendor} existingId={view.provider.custom ? view.provider.id : undefined} onBack={()=>onViewChange({page:"providers"})}/>;
    return <ProviderList onProvider={openProvider} onOpenAgents={onOpenAgents}/>;
  }
  if (view.page === "providers") return <ProviderList onProvider={openProvider} onOpenAgents={onOpenAgents} />;
  return <ProviderAuthView provider={view.provider} onBack={() => onViewChange({ page: "providers" })} onCompleted={() => onViewChange({ page: "providers" })} />;
}

function ProviderList({ onProvider, onOpenAgents }: { onProvider: (provider: ProviderSummary) => void; onOpenAgents: () => void }) {
  const auth = useAuth();
  const userId = auth.state.status === "signed-in" ? auth.state.user.id : undefined;
  const [providers, setProviders] = useState<ProviderSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const [query, setQuery] = useState("");
  const [moreOpen, setMoreOpen] = useState(false);
  const [adding, setAdding] = useState<"custom" | LocalModelProviderId>();
  const [source, setSource] = useState<Source>(() => sources.find(s => s.value === sessionStorage.getItem("models-api-source"))?.value ?? "official");
  const [pending, setPending] = useState<Set<string>>(new Set());
  const [capability, setCapability] = useState<"all" | ProviderCapability>("all");
  useEffect(() => {
    let active = true, inFlight = false, rerun = false;
    const load = () => {
      if (inFlight) { rerun = true; return; }
      inFlight = true;
      void loadProviderRows().then((loaded) => {
        if (active) { setProviders(loaded); setError(undefined); }
      }).catch((cause) => {
        if (active) setError(errorMessage(cause));
      }).finally(() => {
        inFlight = false;
        if (active) {
          setLoading(false);
          if (rerun) { rerun = false; load(); }
        }
      });
    };
    load();
    window.addEventListener(MODELS_CHANGED_EVENT, load);
    window.addEventListener("focus", load);
    const timer = setInterval(load, 30_000);
    return () => { active = false; clearInterval(timer); window.removeEventListener(MODELS_CHANGED_EVENT, load); window.removeEventListener("focus", load); };
  }, [userId]);
  async function toggleProvider(provider: ProviderSummary, enabled: boolean): Promise<void> {
    setPending((current) => new Set(current).add(provider.id));
    setError(undefined);
    setProviders((current) => current.map((item) => item.id === provider.id ? { ...item, enabled } : item));
    try {
      const saved = await setProviderEnabled(provider.id, enabled);
      if (mediaOnlySettings) {setProviders(await loadProviderRows());return;}
      setProviders((current) => current.map((item) => item.id === provider.id ? saved : item));
    } catch (cause) {
      setProviders((current) => current.map((item) => item.id === provider.id ? provider : item));
      setError(errorMessage(cause));
    } finally {
      setPending((current) => { const next = new Set(current); next.delete(provider.id); return next; });
    }
  }
  const rowActions = { onToggle: (provider: ProviderSummary, enabled: boolean) => void toggleProvider(provider, enabled), pending };
  const openProvider = (provider: ProviderSummary): void => {
    if (!provider.custom && isLocalModelProvider(provider)) setAdding(provider.preset);
    else onProvider(provider);
  };
  const availableProviders = loading ? providers : withLocalModelProviders(providers);
  const normalizedQuery = query.trim().toLowerCase();
  const visibleProviders = availableProviders.filter((provider) => (
    (isLocalModelProvider(provider) ? "local" : provider.apiSource ?? (provider.custom || provider.id === "openrouter" ? "relay" : "official")) === source
    && (capability === "all" || provider.capabilities.includes(capability))
    && (!normalizedQuery || [
      provider.name,
      families[provider.id] ?? "",
      ...(isLocalModelProvider(provider) ? [LOCAL_MODEL_PROVIDERS[provider.preset].name] : []),
      providerDescription(provider),
      ...provider.capabilities.map((item) => PROVIDER_CAPABILITY_LABELS[item]),
    ].some((value) => value.toLowerCase().includes(normalizedQuery)))
  ));
  const {
    connected: connectedProviders, popular: popularProviders, local: localProviders, more: moreProviders,
  } = groupProviders(visibleProviders, {
    isConnected: (provider) => provider.status === "connected",
    isLocal: isLocalModelProvider,
  });
  const filteredProviders = [...connectedProviders, ...popularProviders, ...localProviders, ...moreProviders];
  const filtering = capability !== "all" || Boolean(normalizedQuery);
  if (mediaOnlySettings) return <section className="settings-panel settings-overview-panel">
    <header className="settings-panel-header"><h3>{t("providers.title")}</h3></header>
    <div className="settings-provider-list">
      {localTenantMode && <EggApiSettings />}
      {localTenantMode && <PersonalChatSettings />}
      <GlobalMediaModelDefaults capability="all" limited />
      {providers.map(provider=><ProviderRow key={provider.id} {...rowActions} provider={provider} onProvider={onProvider}/>)}
      {loading && <LoaderCircle className="spin" size={18}/>}
      {error && <p className="settings-error" role="alert">{error}</p>}
    </div>
  </section>;
  return (
    <section className="settings-panel settings-overview-panel">
      <header className="settings-panel-header">
        <h3>{t("providers.title")}</h3>
        <label className="settings-provider-search">
          <Search size={14} />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("providers.search")} aria-label={t("providers.search")} />
        </label>
      </header>
      {adding ? <CustomProviderDialog initialProvider={adding === "custom" ? undefined : LOCAL_MODEL_PROVIDERS[adding]} onClose={() => setAdding(undefined)} onSaved={() => {
        setAdding(undefined);
        setQuery("");
        setCapability("all");
        void loadProviderRows().then(setProviders).catch((cause) => setError(errorMessage(cause)));
      }} /> : null}
      <div className="settings-provider-list">
        <div className="settings-provider-toolbar">
          <SegmentedControl<Source> className="settings-provider-filters" label="API" options={sources} value={source} onChange={next => {
            setSource(next); sessionStorage.setItem("models-api-source", next); setQuery(""); setCapability("all");
          }} />
          {source === "relay" && <button className="settings-add-button settings-provider-add" type="button" onClick={() => setAdding("custom")}><Plus size={13} />{t("providers.add")}</button>}
        </div>
        <div className="settings-provider-toolbar">
          <SegmentedControl className="settings-provider-filters" label={t("providers.filterLabel")} options={PROVIDER_CAPABILITY_FILTERS} value={capability} onChange={setCapability} />
        </div>
        {capability !== "language" ? <GlobalMediaModelDefaults capability={capability} /> : null}
        {capability === "language" || CODING_AGENT_SEARCH.test(normalizedQuery) ? (
          <p className="settings-agents-pointer">
            {t("agents.providersPointer")}{" "}
            <button className="coding-agent-link" type="button" onClick={onOpenAgents}>{t("agents.open")}</button>
          </p>
        ) : null}
        {loading ? <div className="settings-loading"><LoaderCircle className="spin" size={18} />{t("providers.loadingProviders")}</div> : null}
        {!loading && visibleProviders.length === 0 ? <p className="settings-empty">{t("providers.noMatch")}</p> : null}
        {filtering && filteredProviders.length ? <ProviderGroup {...rowActions} title={t("providers.group.providers")} providers={filteredProviders} onProvider={openProvider} /> : null}
        {!filtering && connectedProviders.length ? <ProviderGroup {...rowActions} title={t("providers.group.connected")} providers={connectedProviders} onProvider={openProvider} /> : null}
        {!filtering && popularProviders.length ? <ProviderGroup {...rowActions} title={t("providers.group.popular")} providers={popularProviders} onProvider={openProvider} /> : null}
        {!filtering && localProviders.length ? <ProviderGroup {...rowActions} title={t("providers.group.local")} providers={localProviders} onProvider={openProvider} /> : null}
        {!filtering && moreProviders.length ? (
          <section className="settings-provider-group">
            <button className="settings-provider-more" type="button" aria-expanded={moreOpen} onClick={() => setMoreOpen((open) => !open)}>
              <span>{t("providers.group.more")} <small>({moreProviders.length})</small></span>
              <ChevronDown size={14} />
            </button>
            {moreOpen ? moreProviders.map((provider) => <ProviderRow {...rowActions} provider={provider} onProvider={openProvider} key={provider.id} />) : null}
          </section>
        ) : null}
        {error ? <p className="settings-error" role="alert">{error}</p> : null}
      </div>
    </section>
  );
}

type ProviderRowActions = { onToggle: (provider: ProviderSummary, enabled: boolean) => void; pending: Set<string> };

function ProviderGroup({ detail, onProvider, providers, title, ...actions }: { detail?: string; onProvider: (provider: ProviderSummary) => void; providers: ProviderSummary[]; title: string } & ProviderRowActions) {
  return (
    <section className="settings-provider-group">
      <h4>{title}</h4>
      {providers.map((provider) => <ProviderRow {...actions} provider={provider} detail={detail} featured={provider.id === "openrouter"} onProvider={onProvider} key={provider.id} />)}
    </section>
  );
}

function ProviderRow({ detail, featured = false, onProvider, provider, onToggle, pending }: { detail?: string; featured?: boolean; onProvider: (provider: ProviderSummary) => void; provider: ProviderSummary } & ProviderRowActions) {
  const ActionIcon = provider.status === "connecting" ? LoaderCircle : provider.status === "error" ? RefreshCw : provider.configured ? Settings : Plug;
  const actionLabel = t("providers.rowAction", { action: providerAction(provider), name: provider.name });
  return (
    <div className={`settings-provider-row${featured ? " is-featured" : ""}`}>
      <ProviderMark />
      <span className="settings-provider-copy">
        <strong className="settings-provider-name"><span>{provider.name}</span>{featured ? <small>{t("providers.recommended")}</small> : null}</strong>
        <span className="settings-provider-details">
          <span className="settings-provider-description">{families[provider.id] ?? providerDescription(provider)}{detail ? <><i>·</i>{detail}</> : null}</span>
          <span className="settings-provider-capabilities" aria-label={t("providers.labels", { labels: [...provider.capabilities.map((capability) => PROVIDER_CAPABILITY_LABELS[capability]), ...(provider.custom && !isLocalModelProvider(provider) ? [t("providers.custom")] : [])].join(", ") })}>
            {provider.capabilities.map((capability) => <small key={capability}>{PROVIDER_CAPABILITY_LABELS[capability]}</small>)}
            {provider.custom && !isLocalModelProvider(provider) ? <small>{t("providers.custom")}</small> : null}
          </span>
        </span>
      </span>
      {provider.configured ? <label className="settings-toggle settings-provider-toggle" title={provider.enabled !== false ? t("common.enabled") : t("common.disabled")}>
        <input type="checkbox" role="switch" aria-label={t("providers.enableProvider", { name: provider.name })} checked={provider.enabled !== false} disabled={pending.has(provider.id)} onChange={(event) => onToggle(provider, event.target.checked)} /><span aria-hidden="true" />
      </label> : provider.status === "not_configured" ? null : <em className={`settings-provider-status is-${provider.status}`}>{providerStatus(provider)}</em>}
      <button className="settings-provider-action" type="button" aria-label={actionLabel} disabled={provider.status === "connecting" || pending.has(provider.id)} onClick={() => onProvider(provider)}>
        <ActionIcon size={15} className={provider.status === "connecting" ? "spin" : undefined} aria-hidden="true" />
        {provider.status === "not_configured" && (provider.id.startsWith("official-") || provider.methods.some(m => m.type === "api_key"))
          ? (language === "en" ? "Enter key" : "填写密钥") : providerAction(provider)}
      </button>
    </div>
  );
}

function ProviderMark() {
  return <span className="settings-provider-mark" aria-hidden="true"><Server size={20} /></span>;
}

function ProviderAuthView({ provider, onBack, onCompleted }: { provider: ProviderSummary; onBack: () => void; onCompleted: () => void }) {
  const vendor = videoVendors.find(v => provider.id === `official-${v}`);
  if (vendor || provider.id==="official-OpenAI") return <OfficialModelKeySettings vendor={vendor ?? "OpenAI"} onBack={onBack} />;
  if (!provider.configured && provider.apiSource === "official" && keyEndpoints.has(provider.id) && provider.methods.some(m => m.type === "api_key"))
    return <OfficialKeyAuth provider={provider} onBack={onBack} onCompleted={onCompleted} />;
  if (provider.custom) return <CustomProviderDetail provider={provider} onBack={onBack} onRemoved={onCompleted} />;
  if (SEEDANCE_PROVIDER_IDS.has(provider.id)) return <SeedanceAuthView provider={provider} onBack={onBack} onCompleted={onCompleted} />;
  if (MINIMAX_PROVIDER_IDS.has(provider.id)) return <MinimaxAuthView provider={provider} onBack={onBack} onCompleted={onCompleted} />;
  if (provider.id === "volcengine-tts") return <VolcengineTtsAuthView provider={provider} onBack={onBack} onCompleted={onCompleted} />;
  if (provider.id === "volcengine-seed-audio") return <VolcengineSeedAudioAuthView provider={provider} onBack={onBack} onCompleted={onCompleted} />;
  const [method, setMethod] = useState<ModelAuthMethod | undefined>(provider.configured ? undefined : provider.methods.length === 1 ? provider.methods[0]?.type : undefined);
  if (provider.configured || provider.id === "openai") return <ConnectedProvider provider={provider} onBack={onBack} onRemoved={onCompleted} />;
  if (!method) return <AuthMethodChoice provider={provider} onBack={onBack} onChoose={setMethod} />;
  return <ActiveProviderAuth provider={provider} method={method} onBack={onBack} onCompleted={onCompleted} />;
}

function OfficialKeyAuth({ provider, onBack, onCompleted }: { provider: ProviderSummary; onBack: () => void; onCompleted: () => void }) {
  const [method, setMethod] = useState<ModelAuthMethod>("api_key");
  return <>
    {provider.methods.some(m => m.type === "oauth") && <SegmentedControl<ModelAuthMethod> className="settings-provider-filters" label={provider.name}
      options={[{value: "api_key", label: t("providers.apiKey")}, {value: "oauth", label: t("providers.browserSignIn")}]} value={method} onChange={setMethod} />}
    <ActiveProviderAuth key={method} provider={provider} method={method} onBack={onBack} onCompleted={onCompleted} />
  </>;
}

function SeedanceAuthView({ provider, onBack, onCompleted }: { provider: ProviderSummary; onBack: () => void; onCompleted: () => void }) {
  const deletion = useProviderDeletion(provider.id, onCompleted);
  const [apiKey, setApiKey] = useState("");
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [modelsRevision, setModelsRevision] = useState(0);
  async function save(event: FormEvent): Promise<void> {
    event.preventDefault();
    setSaving(true);
    setError(undefined);
    try {
      await updateSeedanceApiKey(provider.id, apiKey);
      onCompleted();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setSaving(false);
    }
  }
  const inputId = `${provider.id}-api-key`;
  return (
    <section className="settings-panel settings-provider-detail">
      <ProviderDetailHeader provider={provider} onBack={onBack}>
        {provider.configured ? <><ProviderEnableControl provider={provider} disabled={deletion.busy} onChanged={() => setModelsRevision((value) => value + 1)} /><ProviderDeleteButton deletion={deletion} disabled={saving} /></> : null}
      </ProviderDetailHeader>
      <ProviderDeleteConfirmation provider={provider} deletion={deletion} disabled={saving} />
      <form className="settings-detail-field" onSubmit={(event) => void save(event)}>
        <label className="settings-search-field-label" htmlFor={inputId}>{t("providers.apiKey")}</label>
        <div className="settings-detail-inline">
          <input
            id={inputId}
            className="settings-search-input"
            type="password"
            value={apiKey}
            onChange={(event) => setApiKey(event.target.value)}
            placeholder={provider.configured ? t("providers.replaceKeyPlaceholder") : t("providers.keyPlaceholder", { name: provider.name })}
            disabled={saving || deletion.busy}
          />
          <button className="settings-primary-button" type="submit" disabled={saving || deletion.busy || !apiKey.trim()}>
            {saving ? t("common.saving") : t("common.save")}
          </button>
        </div>
      </form>
      {error || deletion.error ? <p className="settings-error" role="alert">{deletion.error ?? error}</p> : null}
      {provider.configured && provider.id === "volcengine-ark" ? <ProviderImageModels key={`seedream-${modelsRevision}`} providerId={provider.id} /> : null}
      {provider.configured ? <SeedanceModels key={`seedance-${modelsRevision}`} providerId={provider.id} /> : null}
    </section>
  );
}

function MinimaxAuthView({ provider, onBack, onCompleted }: { provider: ProviderSummary; onBack: () => void; onCompleted: () => void }) {
  const deletion = useProviderDeletion(provider.id, onCompleted);
  const [apiKey, setApiKey] = useState("");
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [modelsRevision, setModelsRevision] = useState(0);
  async function save(event: FormEvent): Promise<void> {
    event.preventDefault();
    setSaving(true);
    setError(undefined);
    try {
      await updateMinimaxApiKey(provider.id, apiKey);
      onCompleted();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setSaving(false);
    }
  }
  const inputId = `${provider.id}-api-key`;
  return (
    <section className="settings-panel settings-provider-detail">
      <ProviderDetailHeader provider={provider} onBack={onBack}>
        {provider.configured ? <><ProviderEnableControl provider={provider} disabled={deletion.busy} onChanged={() => setModelsRevision((value) => value + 1)} /><ProviderDeleteButton deletion={deletion} disabled={saving} /></> : null}
      </ProviderDetailHeader>
      <ProviderDeleteConfirmation provider={provider} deletion={deletion} disabled={saving} />
      <form className="settings-detail-field" onSubmit={(event) => void save(event)}>
        <label className="settings-search-field-label" htmlFor={inputId}>{t("providers.apiKey")}</label>
        <div className="settings-detail-inline">
          <input
            id={inputId}
            className="settings-search-input"
            type="password"
            value={apiKey}
            onChange={(event) => setApiKey(event.target.value)}
            placeholder={provider.configured ? t("providers.replaceKeyPlaceholder") : t("providers.keyPlaceholder", { name: provider.name })}
            disabled={saving || deletion.busy}
          />
          <button className="settings-primary-button" type="submit" disabled={saving || deletion.busy || !apiKey.trim()}>
            {saving ? t("common.saving") : t("common.save")}
          </button>
        </div>
      </form>
      {error || deletion.error ? <p className="settings-error" role="alert">{deletion.error ?? error}</p> : null}
      {provider.configured ? <SeedanceModels key={`minimax-${modelsRevision}`} providerId={provider.id} /> : null}
    </section>
  );
}

function VolcengineTtsAuthView({ provider, onBack, onCompleted }: { provider: ProviderSummary; onBack: () => void; onCompleted: () => void }) {
  const deletion = useProviderDeletion(provider.id, onCompleted);
  const [apiKey, setApiKey] = useState("");
  const [keyError, setKeyError] = useState<string>();
  const [savingKey, setSavingKey] = useState(false);
  const [defaultVoiceId, setDefaultVoiceId] = useState("");
  const [voiceError, setVoiceError] = useState<string>();
  const [savingVoice, setSavingVoice] = useState(false);
  const [modelsRevision, setModelsRevision] = useState(0);
  const [previewText, setPreviewText] = useState(t("providers.previewSampleText"));
  const [previewUrl, setPreviewUrl] = useState<string>();
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewError, setPreviewError] = useState<string>();

  useEffect(() => {
    let active = true;
    void getVolcengineTtsSettings().then((settings) => {
      if (active) setDefaultVoiceId(settings.defaultVoiceId ?? "");
    }).catch(() => undefined);
    return () => { active = false; };
  }, []);
  useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl); }, [previewUrl]);

  async function saveKey(event: FormEvent): Promise<void> {
    event.preventDefault();
    setSavingKey(true);
    setKeyError(undefined);
    try {
      await updateVolcengineTtsApiKey(apiKey.trim());
      setApiKey("");
      onCompleted();
    } catch (cause) { setKeyError(errorMessage(cause)); }
    finally { setSavingKey(false); }
  }
  async function saveVoice(event: FormEvent): Promise<void> {
    event.preventDefault();
    setSavingVoice(true);
    setVoiceError(undefined);
    try {
      const settings = await saveVolcengineTtsDefaultVoiceId(defaultVoiceId.trim() || null);
      setDefaultVoiceId(settings.defaultVoiceId ?? "");
      setModelsRevision((value) => value + 1);
    } catch (cause) { setVoiceError(errorMessage(cause)); }
    finally { setSavingVoice(false); }
  }
  async function runPreview(): Promise<void> {
    if (previewBusy) return;
    setPreviewBusy(true);
    setPreviewError(undefined);
    try {
      const blob = await previewVolcengineTtsSpeech({
        text: previewText.trim(),
        ...(defaultVoiceId.trim() ? { voiceId: defaultVoiceId.trim() } : {}),
      });
      setPreviewUrl(URL.createObjectURL(blob));
    } catch (cause) { setPreviewError(errorMessage(cause)); }
    finally { setPreviewBusy(false); }
  }

  const voiceGroups = [
    { language: "zh-cn" as const, label: t("providers.chineseVoices") },
    { language: "en" as const, label: t("providers.englishVoices") },
  ];
  const knownVoice = VOLCENGINE_TTS_VOICES.some((voice) => voice.id === defaultVoiceId);
  const inputId = "volcengine-tts-api-key";
  return (
    <section className="settings-panel settings-provider-detail">
      <ProviderDetailHeader provider={provider} description={t("providers.audioDescription")} onBack={onBack}>
        {provider.configured ? <><ProviderEnableControl provider={provider} disabled={deletion.busy} onChanged={() => setModelsRevision((value) => value + 1)} /><ProviderDeleteButton deletion={deletion} disabled={savingKey} /></> : null}
      </ProviderDetailHeader>
      {provider.configured ? <ProviderDeleteConfirmation provider={provider} deletion={deletion} disabled={savingKey} /> : null}
      <form className="settings-detail-field" onSubmit={(event) => void saveKey(event)}>
        <label className="settings-search-field-label" htmlFor={inputId}>{t("providers.apiKey")}</label>
        <div className="settings-detail-inline">
          <input
            id={inputId}
            className="settings-search-input"
            type="password"
            value={apiKey}
            onChange={(event) => setApiKey(event.target.value)}
            placeholder={provider.configured ? t("providers.replaceKeyPlaceholder") : t("providers.keyPlaceholder", { name: provider.name })}
            disabled={savingKey || deletion.busy}
          />
          <button className="settings-primary-button" type="submit" disabled={savingKey || deletion.busy || !apiKey.trim()}>
            {savingKey ? t("common.saving") : t("common.save")}
          </button>
        </div>
      </form>
      {keyError ? <p className="settings-error" role="alert">{keyError}</p> : null}
      {provider.configured ? (
        <form className="settings-detail-field" onSubmit={(event) => void saveVoice(event)}>
          <label className="settings-search-field-label" htmlFor="volcengine-tts-voice-select">{t("providers.defaultVoiceId")}</label>
          <select
            id="volcengine-tts-voice-select"
            className="settings-search-input"
            value={knownVoice ? defaultVoiceId : ""}
            onChange={(event) => setDefaultVoiceId(event.target.value)}
            disabled={savingVoice || deletion.busy}
          >
            <option value="">{t("providers.voiceSelectCustom")}</option>
            {voiceGroups.map((group) => (
              <optgroup key={group.language} label={group.label}>
                {VOLCENGINE_TTS_VOICES.filter((voice) => voice.language === group.language).map((voice) => (
                  <option key={voice.id} value={voice.id} title={voice.id}>{voice.name}</option>
                ))}
              </optgroup>
            ))}
          </select>
          <label className="settings-search-field-label" htmlFor="volcengine-tts-voice-id">{t("providers.voiceIdInputLabel")}</label>
          <div className="settings-detail-inline">
            <input
              id="volcengine-tts-voice-id"
              className="settings-search-input"
              value={defaultVoiceId}
              onChange={(event) => setDefaultVoiceId(event.target.value)}
              maxLength={AUDIO_VOICE_ID_MAX_LENGTH}
              pattern={AUDIO_VOICE_ID_PATTERN}
              placeholder={t("providers.defaultVoiceIdPlaceholder")}
              disabled={savingVoice || deletion.busy}
            />
            <button className="settings-primary-button" type="submit" disabled={savingVoice || deletion.busy}>
              {savingVoice ? t("common.saving") : t("common.save")}
            </button>
          </div>
          <p className="settings-detail-hint">{t("providers.defaultVoiceIdHint")}</p>
          {voiceError ? <p className="settings-error" role="alert">{voiceError}</p> : null}
        </form>
      ) : null}
      {provider.configured ? (
        <section className="settings-detail-section" aria-label={t("providers.previewTitle")}>
          <div className="provider-models-heading">
            <h4>{t("providers.previewTitle")}</h4>
          </div>
          <label className="settings-search-field-label" htmlFor="volcengine-tts-preview-text">{t("providers.previewTextLabel")}</label>
          <div className="settings-detail-inline">
            <input
              id="volcengine-tts-preview-text"
              className="settings-search-input"
              value={previewText}
              onChange={(event) => setPreviewText(event.target.value)}
              maxLength={500}
              disabled={previewBusy}
            />
            <button className="settings-primary-button" type="button" disabled={previewBusy || !previewText.trim()} onClick={() => void runPreview()}>
              {previewBusy ? <span className="settings-loading-inline"><LoaderCircle className="spin" size={14} />{t("common.saving")}</span> : t("providers.previewAction")}
            </button>
          </div>
          {previewUrl ? <audio controls src={previewUrl} className="settings-audio-preview" /> : null}
          {previewError ? <p className="settings-error" role="alert">{previewError}</p> : null}
          <p className="settings-detail-hint">{t("providers.previewHint")}</p>
        </section>
      ) : null}
      {provider.configured ? <AudioModels key={`audio-${modelsRevision}`} providerId={provider.id} /> : null}
    </section>
  );
}

function VolcengineSeedAudioAuthView({ provider, onBack, onCompleted }: { provider: ProviderSummary; onBack: () => void; onCompleted: () => void }) {
  const deletion = useProviderDeletion(provider.id, onCompleted);
  const [apiKey, setApiKey] = useState("");
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [modelsRevision, setModelsRevision] = useState(0);

  async function save(event: FormEvent): Promise<void> {
    event.preventDefault();
    setSaving(true);
    setError(undefined);
    try {
      await updateVolcengineSeedAudioApiKey(apiKey.trim());
      setApiKey("");
      onCompleted();
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setSaving(false); }
  }

  const inputId = "volcengine-seed-audio-api-key";
  return (
    <section className="settings-panel settings-provider-detail">
      <ProviderDetailHeader provider={provider} description={t("providers.seedAudioDescription")} onBack={onBack}>
        {provider.configured ? <><ProviderEnableControl provider={provider} disabled={deletion.busy} onChanged={() => setModelsRevision((value) => value + 1)} /><ProviderDeleteButton deletion={deletion} disabled={saving} /></> : null}
      </ProviderDetailHeader>
      {provider.configured ? <ProviderDeleteConfirmation provider={provider} deletion={deletion} disabled={saving} /> : null}
      <form className="settings-detail-field" onSubmit={(event) => void save(event)}>
        <label className="settings-search-field-label" htmlFor={inputId}>{t("providers.apiKey")}</label>
        <div className="settings-detail-inline">
          <input
            id={inputId}
            className="settings-search-input"
            type="password"
            value={apiKey}
            onChange={(event) => setApiKey(event.target.value)}
            placeholder={provider.configured ? t("providers.replaceKeyPlaceholder") : t("providers.keyPlaceholder", { name: provider.name })}
            disabled={saving || deletion.busy}
          />
          <button className="settings-primary-button" type="submit" disabled={saving || deletion.busy || !apiKey.trim()}>
            {saving ? t("common.saving") : t("common.save")}
          </button>
        </div>
        <p className="settings-detail-hint">{t("providers.seedAudioHint")}</p>
      </form>
      {error || deletion.error ? <p className="settings-error" role="alert">{deletion.error ?? error}</p> : null}
      {provider.configured ? <AudioModels key={`seed-audio-${modelsRevision}`} providerId={provider.id} /> : null}
    </section>
  );
}

function AudioModels({ providerId }: { providerId: string }) {
  const [models, setModels] = useState<AudioModel[]>();
  const [emptyMessage, setEmptyMessage] = useState(t("providers.noAudioModels"));
  const [error, setError] = useState<string>();
  useEffect(() => {
    let active = true;
    void listAudioModelCatalog().then((catalog) => {
      if (!active) return;
      const status = catalog.providers.find((provider) => provider.provider === providerId);
      setModels(catalog.models.filter((model) => model.provider === providerId));
      setEmptyMessage(status?.message ?? t("providers.noAudioModels"));
      setError(status?.state === "error" ? status.message : undefined);
    }).catch((cause) => {
      if (active) setError(errorMessage(cause));
    });
    return () => { active = false; };
  }, [providerId]);

  return (
    <section className="settings-detail-section provider-models" aria-label={t("providers.audioModels")}>
      <div className="provider-models-heading">
        <h4>{t("providers.audioModels")} <small>{models?.length ?? ""}</small></h4>
      </div>
      {error ? <p className="settings-error" role="alert">{error}</p> : null}
      {models ? (
        <div className="provider-models-list" role="list" aria-label={t("providers.audioModels")}>
          {models.map((model) => (
            <div className="provider-model-row" key={model.id} role="listitem">
              <div className="provider-model-readonly">
                <span className="provider-model-copy">
                  <strong title={model.name}>{model.name}</strong>
                  <small title={model.id}>{model.id}</small>
                </span>
              </div>
            </div>
          ))}
          {!models.length && !error ? <p className="settings-empty">{emptyMessage}</p> : null}
        </div>
      ) : !error ? <div className="settings-loading"><LoaderCircle className="spin" size={16} />{t("providers.loadingModels")}</div> : null}
    </section>
  );
}

function ProviderImageModels({ providerId }: { providerId: string }) {
  const [models, setModels] = useState<ImageModel[]>();
  const [emptyMessage, setEmptyMessage] = useState(t("providers.noImageModels"));
  const [error, setError] = useState<string>();
  useEffect(() => {
    let active = true;
    void listImageModelCatalog().then((catalog) => {
      if (!active) return;
      const status = catalog.providers.find((provider) => provider.provider === providerId);
      setModels(catalog.models.filter((model) => model.provider === providerId));
      setEmptyMessage(status?.message ?? t("providers.noImageModels"));
      setError(status?.state === "error" ? status.message : undefined);
    }).catch((cause) => {
      if (active) setError(errorMessage(cause));
    });
    return () => { active = false; };
  }, [providerId]);

  return (
    <section className="settings-detail-section provider-models" aria-label={t("providers.imageModels")}>
      <div className="provider-models-heading">
        <h4>{t("providers.imageModels")} <small>{models?.length ?? ""}</small></h4>
      </div>
      {error ? <p className="settings-error" role="alert">{error}</p> : null}
      {models ? (
        <div className="provider-models-list" role="list" aria-label={t("providers.imageModels")}>
          {models.map((model) => (
            <div className="provider-model-row" key={model.id} role="listitem">
              <label>
                <span className="provider-model-copy">
                  <strong title={model.name}>{model.name}</strong>
                  <small title={model.id}>{model.id}</small>
                </span>
              </label>
            </div>
          ))}
          {!models.length && !error ? <p className="settings-empty">{emptyMessage}</p> : null}
        </div>
      ) : !error ? <div className="settings-loading"><LoaderCircle className="spin" size={16} />{t("providers.loadingModels")}</div> : null}
    </section>
  );
}

function SeedanceModels({ providerId }: { providerId: string }) {
  const [models, setModels] = useState<VideoModel[]>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    let active = true;
    void listVideoModelCatalog().then((catalog) => {
      if (active) setModels(catalog.models.filter((model) => model.provider === providerId));
    }).catch((cause) => {
      if (active) setError(errorMessage(cause));
    });
    return () => { active = false; };
  }, [providerId]);

  return (
    <section className="settings-detail-section provider-models" aria-label={t("providers.videoModels")}>
      <div className="provider-models-heading">
        <h4>{t("providers.videoModels")} <small>{models?.length ?? ""}</small></h4>
      </div>
      {error ? <p className="settings-error" role="alert">{error}</p> : null}
      {models ? (
        <div className="provider-models-list" role="list" aria-label={t("providers.videoModels")}>
          {models.map((model) => (
            <div className="provider-model-row" key={model.id} role="listitem">
              <div className="provider-model-readonly">
                <span className="provider-model-copy">
                  <strong title={model.name}>{model.name}</strong>
                  <small title={model.id}>{model.id}</small>
                </span>
              </div>
            </div>
          ))}
          {!models.length ? <p className="settings-empty">{t("providers.noVideoModels")}</p> : null}
        </div>
      ) : !error ? <div className="settings-loading"><LoaderCircle className="spin" size={16} />{t("providers.loadingModels")}</div> : null}
    </section>
  );
}

function useProviderDeletion(providerId: string, onRemoved?: () => void) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  async function remove() {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try { await removeProvider(providerId); onRemoved?.(); }
    catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  }
  return { confirming, setConfirming, busy, error, remove };
}

function ProviderAdvanced({ children }: { children: ReactNode }) {
  return <details className="settings-provider-advanced" open>
    <summary>{t("common.advanced")}<ChevronDown size={12} aria-hidden="true" /></summary>
    <div className="settings-provider-advanced-body">{children}</div>
  </details>;
}

function ProviderDeleteButton({ deletion, disabled = false, label = t("providers.delete.button") }: { deletion: ReturnType<typeof useProviderDeletion>; disabled?: boolean; label?: string }) {
  return <button className="icon-button settings-provider-setting-edit settings-provider-delete" type="button" aria-label={label} data-tooltip={label} aria-expanded={deletion.confirming} disabled={deletion.busy || disabled} onClick={() => deletion.setConfirming((value) => !value)}><Trash2 size={15} aria-hidden="true" /></button>;
}

function ProviderDeleteConfirmation({ provider, deletion, disabled = false }: { provider: ProviderSummary; deletion: ReturnType<typeof useProviderDeletion>; disabled?: boolean }) {
  if (!deletion.confirming) return null;
  return <div className="settings-provider-delete-confirmation" role="group" aria-label={t("providers.delete.confirmation")}>
    <span>{provider.custom ? t("providers.delete.custom") : t("providers.delete.builtIn")}{!provider.custom && provider.credentialType === "oauth" ? t("providers.delete.subscriptionKept") : null}</span>
    <button className="settings-danger-button" type="button" disabled={deletion.busy || disabled} onClick={() => void deletion.remove()}>{deletion.busy ? t("common.deleting") : t("providers.delete.button")}</button>
    <button className="settings-secondary-button" type="button" disabled={deletion.busy} onClick={() => deletion.setConfirming(false)}>{t("common.cancel")}</button>
  </div>;
}

function CustomProviderDetail({ provider, onBack, onRemoved }: { provider: ProviderSummary; onBack: () => void; onRemoved: () => void }) {
  const deletion = useProviderDeletion(provider.id, onRemoved);
  const [settings, setSettings] = useState<CustomProviderDetails>();
  const [editing, setEditing] = useState<CustomProviderField>();
  const [openingEditor, setOpeningEditor] = useState(false);
  const [modelsRevision, setModelsRevision] = useState(0);
  const deleting = deletion.busy;
  const [error, setError] = useState<string>();
  useEffect(() => {
    let active = true;
    void (async () => {
      let value = await getCustomProvider(provider.id);
      if (value.modelConfigurationVersion !== 2) {
        await listImageModelCatalog().catch(() => undefined);
        value = await getCustomProvider(provider.id);
      }
      if (active) { setSettings(value); setModelsRevision((revision) => revision + 1); }
    })().catch((cause) => { if (active) setError(errorMessage(cause)); });
    return () => { active = false; };
  }, [provider.id]);
  async function openEditor(field: CustomProviderField): Promise<void> {
    if (openingEditor || deleting || editing) return;
    setOpeningEditor(true);
    setError(undefined);
    try {
      // Model edits on this page may have changed the settings since the detail first loaded.
      setSettings(await getCustomProvider(provider.id));
      setEditing(field);
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setOpeningEditor(false); }
  }
  const fields: Array<{ field: CustomProviderField; label: string; value: string }> = settings ? [
    { field: "apiKey", label: t("providers.apiKey"), value: settings.authentication === "api_key" ? "••••••••" : t("providers.notRequired") },
    { field: "baseUrl", label: t("providers.baseUrl"), value: settings.baseUrl },
    { field: "api", label: t("providers.api"), value: PROVIDER_API_LABELS[settings.api] ?? settings.api },
  ] : [];
  return <section className="settings-panel settings-provider-detail">
    <ProviderDetailHeader provider={{ ...provider, name: settings?.name ?? provider.name }} onBack={onBack}>
      <ProviderEnableControl provider={provider} disabled={deleting} onChanged={() => setModelsRevision((value) => value + 1)} />
      <ProviderDeleteButton deletion={deletion} disabled={openingEditor || Boolean(editing)} />
    </ProviderDetailHeader>
    <ProviderDeleteConfirmation provider={{ ...provider, name: settings?.name ?? provider.name }} deletion={deletion} disabled={openingEditor || Boolean(editing)} />
    {settings ? <div className="settings-provider-connection">
      {fields.map(({ field, label, value }) => <div className="settings-provider-setting-row" key={field}>
        <span className="settings-search-field-label">{label}</span>
        <span className="settings-provider-setting-value" title={field === "apiKey" ? undefined : value}>{value}</span>
        <button className="icon-button settings-provider-setting-edit" type="button" aria-label={t("providers.edit", { label })} data-tooltip={t("providers.edit", { label })} disabled={deleting || openingEditor || Boolean(editing)} onClick={() => void openEditor(field)}><Pencil size={15} aria-hidden="true" /></button>
      </div>)}
    </div> : !error ? <div className="settings-loading"><LoaderCircle className="spin" size={16} />{t("providers.loadingConfiguration")}</div> : null}
    {error || deletion.error ? <p className="settings-error" role="alert">{deletion.error ?? error}</p> : null}
    {settings ? <ProviderModels key={modelsRevision} providerId={provider.id} onEditModels={() => void openEditor("models")} /> : null}
    {editing && settings ? <CustomProviderDialog settings={settings} initialFocus={editing} onClose={() => setEditing(undefined)} onSaved={(value) => { setSettings(value); setEditing(undefined); setModelsRevision((revision) => revision + 1); }} /> : null}
    {settings && (settings.api === "openai-responses" || settings.models.some((model) => model.api === "openai-responses")) ? <ProviderAdvanced>
      <ProviderResponsesTransport key={provider.id} providerId={provider.id} disabled={deleting || openingEditor || Boolean(editing)} />
    </ProviderAdvanced> : null}
  </section>;
}

function authMethodLabel(method: ModelProviderSummary["methods"][number]): string {
  if (method.type === "api_key" && method.label.endsWith(" API key")) {
    return t("providers.connect.providerApiKey", { name: method.label.slice(0, -" API key".length) });
  }
  if (method.type === "api_key" && method.label === "API key") return t("providers.apiKey");
  if (method.type === "oauth" && method.label.startsWith("Sign in with ")) {
    return t("providers.connect.signInWith", { name: method.label.slice("Sign in with ".length) });
  }
  return method.label;
}

function oauthHint(providerId: string): string {
  if (providerId === "openai") return t("providers.connect.oauthHintOpenAI");
  if (providerId === "anthropic") return t("providers.connect.oauthHintAnthropic");
  return t("providers.connect.oauthHint");
}

function AuthMethodChoice({ provider, onBack, onChoose }: { provider: ModelProviderSummary; onBack: () => void; onChoose: (method: ModelAuthMethod) => void }) {
  return (
    <section className="settings-panel settings-provider-detail">
      <ProviderDetailHeader provider={provider} onBack={onBack} />
      <div className="settings-detail-section">
        <DetailSectionHeader title={t("providers.connect.title")} description={t("providers.connect.description")} />
        <div className="settings-method-list">
          {provider.methods.map((method) => {
            const Icon = method.type === "oauth" ? UserRound : Code2;
            return (
              <button className="settings-method-row" type="button" key={method.type} onClick={() => onChoose(method.type)}>
                <span className="settings-method-icon"><Icon size={15} /></span>
                <span className="settings-method-copy">
                  <strong>{authMethodLabel(method)}</strong>
                  <small>{method.type === "oauth" ? oauthHint(provider.id) : t("providers.connect.apiKeyHint")}</small>
                </span>
                <ChevronRight size={14} />
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function ConnectedProvider({ provider, onBack, onRemoved }: { provider: ProviderSummary; onBack: () => void; onRemoved: () => void }) {
  const deletion = useProviderDeletion(provider.id, onRemoved);
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [editing, setEditing] = useState<ModelAuthMethod | "endpoint">();
  const [credentialType, setCredentialType] = useState(provider.credentialType ?? "api_key");
  const [chatConnected, setChatConnected] = useState(provider.languageConfigured ?? provider.configured);
  const [imageConnected, setImageConnected] = useState(provider.imageConfigured ?? false);
  const displayedProvider = provider.id === "openai" ? { ...provider, configured: chatConnected || imageConnected, languageConfigured: chatConnected, imageConfigured: imageConnected, credentialType: chatConnected ? credentialType : undefined } : provider;
  const [modelsRevision, setModelsRevision] = useState(0);
  const endpoint = useProviderEndpoint(provider.id);
  function edit(setting: ModelAuthMethod | "endpoint"): void {
    setNotice(undefined);
    setError(undefined);
    setEditing(setting);
  }
  function completeAuth(method: ModelAuthMethod): void {
    setChatConnected(true);
    setCredentialType(method);
    setEditing(undefined);
    setModelsRevision((value) => value + 1);
    setNotice(method === "oauth" ? t("providers.notice.oauth") : t("providers.notice.apiKey"));
  }
  async function saveEndpoint(event: FormEvent): Promise<void> {
    event.preventDefault();
    setError(undefined);
    setNotice(undefined);
    try {
      await endpoint.save();
      notifyAgentModelsChanged();
      setEditing(undefined);
      setNotice(t("providers.notice.baseUrl"));
      setModelsRevision((value) => value + 1);
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }
  const displayedError = deletion.error ?? error ?? endpoint.error;
  // Only API keys can go through a proxy; a ChatGPT sign-in always talks to OpenAI directly.
  const showsEndpoint = chatConnected && endpoint.supported && credentialType !== "oauth";
  const canEditKey = chatConnected && credentialType !== "oauth" && provider.methods.some((method) => method.type === "api_key");
  const alternateMethod = chatConnected && provider.methods.length > 1 ? provider.methods.find((method) => method.type !== credentialType)?.type : undefined;
  const oauthMethod = provider.methods.find((method) => method.type === "oauth");
  const oauthName = oauthMethod?.label.startsWith("Sign in with ") ? oauthMethod.label.slice("Sign in with ".length) : undefined;
  const authEditor = editing === "api_key" || editing === "oauth" ? <div className="settings-provider-setting-editor"><ActiveProviderAuth provider={{ ...provider, configured: chatConnected }} method={editing} inline onBack={() => setEditing(undefined)} onCompleted={() => completeAuth(editing)} onFailed={(message) => { setEditing(undefined); setError(message); }} /></div> : null;
  const showsTransport = provider.id === "openai" && chatConnected;
  return (
    <section className="settings-panel settings-provider-detail">
      <ProviderDetailHeader provider={displayedProvider} onBack={onBack}>
        {displayedProvider.configured ? <><ProviderEnableControl provider={displayedProvider} disabled={deletion.busy} onChanged={() => setModelsRevision((value) => value + 1)} /><ProviderDeleteButton deletion={deletion} disabled={Boolean(editing) || endpoint.saving} /></> : null}
      </ProviderDetailHeader>
      {displayedProvider.configured ? <ProviderDeleteConfirmation provider={{ ...displayedProvider, credentialType: chatConnected ? credentialType : undefined }} deletion={deletion} disabled={Boolean(editing) || endpoint.saving} /> : null}
      {!chatConnected ? <div className="settings-detail-section"><h4>{t("openAIImages.chatTitle")}</h4><p className="settings-detail-hint">{t("openAIImages.chatHint")}</p><div className="settings-form-actions">{provider.methods.map((method) => <button type="button" className="settings-secondary-button" key={method.type} disabled={Boolean(editing) || deletion.busy} onClick={() => edit(method.type)}>{authMethodLabel(method)}</button>)}</div>{authEditor}</div> : null}
      {chatConnected ? <section className="settings-detail-section" aria-label={t("providers.connection.title")}>
        <div className="provider-models-heading">
          <h4>{t("providers.connection.title")}</h4>
          {alternateMethod ? <div className="provider-models-heading-actions">
            <button className="settings-secondary-button" type="button" disabled={Boolean(editing) || deletion.busy} onClick={() => edit(alternateMethod)}>{alternateMethod === "oauth" ? t("providers.useBrowserSignIn") : t("providers.useApiKey")}</button>
          </div> : null}
        </div>
        <div className="settings-provider-connection">
          {credentialType === "oauth" ? <div className="settings-provider-setting-row settings-provider-auth-row">
            <span className="settings-search-field-label">{t("providers.signIn")}</span>
            <span className="settings-provider-setting-value">{oauthName ? t("providers.connection.signedInWith", { name: oauthName }) : t("providers.connection.signedIn")}</span>
            {oauthMethod ? <button className="settings-secondary-button" type="button" disabled={Boolean(editing) || deletion.busy} onClick={() => edit("oauth")}>{t("providers.connection.reconnect")}</button> : <span />}
          </div> : <div className="settings-provider-setting-row">
            <span className="settings-search-field-label">{t("providers.apiKey")}</span>
            <span className="settings-provider-setting-value" aria-label={t("providers.apiKeyConfigured")}>••••••••</span>
            {canEditKey ? <button className="icon-button settings-provider-setting-edit" type="button" aria-label={t("providers.editApiKey")} data-tooltip={t("providers.editApiKey")} aria-expanded={editing === "api_key"} disabled={Boolean(editing) || deletion.busy} onClick={() => edit("api_key")}><Pencil size={15} aria-hidden="true" /></button> : <span />}
          </div>}
          {authEditor}
        </div>
      </section> : null}
      {displayedError ? <p className="settings-error" role="alert">{displayedError}</p> : null}
      {notice ? <p className="settings-success" role="status">{notice}</p> : null}
      {chatConnected ? <ProviderModels key={modelsRevision} providerId={provider.id} /> : null}
      {provider.id === "openai" ? <OpenAIImageModels revision={modelsRevision} disabled={deletion.busy || Boolean(editing)} onChanged={setImageConnected} /> : provider.capabilities.includes("image") ? <ProviderImageModels key={`images-${modelsRevision}`} providerId={provider.id} /> : null}
      {showsEndpoint || showsTransport ? <ProviderAdvanced>
        {showsEndpoint ? <section aria-label={t("providers.baseUrlSettings")}>
          <div className="settings-provider-setting-row">
            <span className="settings-search-field-label">{t("providers.baseUrl")}</span>
            <span className="settings-provider-setting-value" title={endpoint.savedBaseUrl}>{endpoint.loading ? t("common.loading") : endpoint.savedBaseUrl || t("providers.unavailable")}</span>
            <button className="icon-button settings-provider-setting-edit" type="button" aria-label={t("providers.editBaseUrl")} data-tooltip={t("providers.editBaseUrl")} aria-expanded={editing === "endpoint"} disabled={Boolean(editing) || endpoint.loading || deletion.busy} onClick={() => edit("endpoint")}><Pencil size={15} aria-hidden="true" /></button>
          </div>
          {editing === "endpoint" ? <form className="settings-provider-setting-editor settings-detail-section" onSubmit={(event) => void saveEndpoint(event)}>
            <BaseUrlField endpoint={endpoint} />
            <div className="settings-form-actions">
              <button className="settings-secondary-button" type="button" disabled={endpoint.saving} onClick={() => { endpoint.reset(); setEditing(undefined); setError(undefined); }}>{t("common.cancel")}</button>
              <button className="settings-primary-button" type="submit" disabled={endpoint.loading || endpoint.saving || !endpoint.baseUrl.trim() || !endpoint.dirty}>{endpoint.saving ? t("common.saving") : t("common.save")}</button>
            </div>
          </form> : null}
        </section> : null}
        {showsTransport ? <ProviderResponsesTransport providerId={provider.id} disabled={deletion.busy || Boolean(editing)} /> : null}
      </ProviderAdvanced> : null}
    </section>
  );
}

export function ActiveProviderAuth({ provider, method, inline = false, onBack, onCompleted, onFailed }: { provider: ModelProviderSummary; method: ModelAuthMethod; inline?: boolean; onBack: () => void; onCompleted: () => void; onFailed?: (error: string) => void }) {
  const auth = useModelProviderAuth({ providerId: provider.id, method, onCompleted, onCancelled: onBack, onFailed });
  const { prompt, notification, external } = auth;
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState<string>();
  const endpoint = useProviderEndpoint(inline && provider.configured ? "" : provider.id);
  const editingKey = inline && provider.configured && method === "api_key";
  const apiKeyMethod = provider.methods.find((candidate) => candidate.type === "api_key");
  // Translate the SDK's standard key prompt, keeping multi-step/custom auth instructions intact.
  const standardKeyPrompt = method === "api_key" && prompt?.value.type === "secret"
    && apiKeyMethod && (apiKeyMethod.label === "API key" || apiKeyMethod.label.endsWith(" API key"))
    && prompt.value.message === `Enter ${apiKeyMethod.label}`;
  // A proxy Base URL only applies to API keys; never send a ChatGPT sign-in through it.
  const official = (provider as ProviderSummary).apiSource === "official" && method === "api_key" ? keyEndpoints.get(provider.id) : undefined;
  const [checking, setChecking] = useState(false);
  const editsEndpoint = !official && endpoint.supported && method === "api_key";
  const cancel = auth.cancel;

  useEffect(() => { setAnswer(""); }, [prompt?.id]);

  async function respond(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!prompt || auth.responding || checking) return;
    const value = prompt.value.type === "select" ? answer || prompt.value.options[0]?.id || "" : answer;
    setError(undefined);
    try {
      if (official && prompt.value.type === "secret") {
        setChecking(true);
        await discoverCustomProviderModels({ ...official, authentication: "api_key", apiKey: value.trim() });
      }
      if (editsEndpoint) await endpoint.save();
      await auth.respond(official ? value.trim() : value);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally { setChecking(false); }
  }

  const displayedError = error ?? auth.error ?? endpoint.error;
  // Browser sign-in also offers pasting the redirect URL, in case the callback never reaches the app.
  const browserFallback = prompt?.value.type === "manual_code" && Boolean(external);
  return (
    <section className={inline ? undefined : "settings-panel settings-provider-detail"}>
      {!inline ? <ProviderDetailHeader provider={provider} onBack={() => void cancel()} /> : null}
      {prompt && !browserFallback ? (
        <form className="settings-detail-section" onSubmit={(event) => void respond(event)}>
          {editsEndpoint ? <BaseUrlField endpoint={endpoint} /> : null}
          <label className="settings-detail-field">
            <span className="settings-search-field-label">{editingKey && prompt.value.type === "secret" ? t("providers.newApiKey") : standardKeyPrompt ? t("providers.connect.enterApiKey", { name: provider.name }) : prompt.value.message}</span>
            {prompt.value.type === "select" ? (
              <select className="settings-search-input" value={answer || prompt.value.options[0]?.id || ""} onChange={(event) => setAnswer(event.target.value)}>
                {prompt.value.options.map((option) => <option value={option.id} key={option.id}>{option.label}</option>)}
              </select>
            ) : (
              <input className="settings-search-input" type={prompt.value.type === "secret" ? "password" : "text"} value={answer} placeholder={editingKey && prompt.value.type === "secret" ? t("providers.replaceKeyPlaceholder") : standardKeyPrompt ? t("providers.keyPlaceholder", { name: provider.name }) : prompt.value.placeholder} onChange={(event) => setAnswer(event.target.value)} autoFocus autoComplete={prompt.value.type === "secret" ? "new-password" : "off"} spellCheck={false} />
            )}
          </label>
          <div className="settings-form-actions">
            <button className="settings-secondary-button" type="button" onClick={() => void cancel()}>{t("common.cancel")}</button>
            <button className="settings-primary-button" type="submit" disabled={checking || auth.responding || endpoint.loading || endpoint.saving || (editsEndpoint && !endpoint.baseUrl.trim()) || (prompt.value.type !== "select" && !prompt.value.optional && !answer.trim())}>{checking ? t("providers.status.checking") : official ? (language === "en" ? "Verify and save" : "验证并保存") : editingKey && prompt.value.type === "secret" ? t("providers.saveKey") : t("common.continue")}</button>
          </div>
        </form>
      ) : (
        <div className="settings-detail-section">
          <div className="settings-detail-status settings-detail-waiting">
            <LoaderCircle className="spin" size={16} />
            <span className="settings-detail-status-copy">
              <strong>{method === "oauth" ? t("providers.waitingSignIn") : t("providers.preparing")}</strong>
              <small>{external && method === "oauth" ? t("providers.finishInBrowser") : notificationText(notification)}</small>
            </span>
          </div>
          {notification?.type === "device_code" ? <div className="settings-device-code">{notification.userCode}</div> : null}
          <div className="settings-form-actions">
            <button className="settings-secondary-button" type="button" onClick={() => void cancel()}>{t("common.cancel")}</button>
            {external ? <button className="settings-primary-button" type="button" onClick={() => void openExternal(external)}><ExternalLink size={14} />{method === "oauth" ? t("providers.openBrowserAgain") : t("providers.openBrowser")}</button> : null}
          </div>
          {browserFallback && prompt ? (
            <form className="settings-detail-field settings-auth-fallback" onSubmit={(event) => void respond(event)}>
              <label className="settings-detail-hint" htmlFor="model-auth-redirect">{t("providers.redirectHint")}</label>
              <div className="settings-detail-inline">
                <input id="model-auth-redirect" className="settings-search-input" value={answer} placeholder={prompt.value.type === "manual_code" ? prompt.value.placeholder : undefined} onChange={(event) => setAnswer(event.target.value)} spellCheck={false} />
                <button className="settings-secondary-button" type="submit" disabled={auth.responding || !answer.trim()}>{t("common.continue")}</button>
              </div>
            </form>
          ) : null}
        </div>
      )}
      {displayedError ? <p className="settings-error" role="alert">{displayedError}</p> : null}
    </section>
  );
}

function ProviderDetailHeader({ provider, onBack, children, description }: { provider: ModelProviderSummary; onBack: () => void; children?: ReactNode; description?: string }) {
  return (
    <header className="settings-provider-detail-header">
      <button className="icon-button settings-provider-back" type="button" onClick={onBack} aria-label={t("common.back")}><ArrowLeft size={16} /></button>
      <ProviderMark />
      <span className="settings-provider-heading">
        <h3>{provider.name}</h3>
        <small>{description ?? providerDescription(provider)}</small>
      </span>
      {children}
    </header>
  );
}

function ProviderEnableControl({ provider, onChanged, disabled = false, label }: { provider: ProviderSummary; onChanged?: () => void; disabled?: boolean; label?: string }) {
  const [enabled, setEnabled] = useState(provider.enabled !== false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  useEffect(() => { setEnabled(provider.enabled !== false); }, [provider.id, provider.enabled]);
  async function toggle(next: boolean): Promise<void> {
    if (busy) return;
    const previous = enabled;
    setEnabled(next);
    setBusy(true);
    setError(undefined);
    try { setEnabled((await setProviderEnabled(provider.id, next)).enabled !== false); onChanged?.(); }
    catch (cause) { setEnabled(previous); setError(errorMessage(cause)); }
    finally { setBusy(false); }
  }
  return <div className="settings-provider-enable-control">
    <label className="settings-provider-enable-label" title={enabled ? t("providers.availableForRequests") : t("providers.disabledKept")}>
      <small>{enabled ? t("common.enabled") : t("common.disabled")}</small>
      <span className="settings-toggle"><input type="checkbox" role="switch" aria-label={label ?? t("providers.enableProvider", { name: provider.name })} checked={enabled} disabled={busy || disabled} onChange={(event) => void toggle(event.target.checked)} /><span aria-hidden="true" /></span>
    </label>
    {error ? <p className="settings-error" role="alert">{error}</p> : null}
  </div>;
}

function DetailSectionHeader({ title, description }: { title: string; description: string }) {
  return <div className="settings-search-section-header"><h4>{title}</h4><p>{description}</p></div>;
}

function BaseUrlField({ endpoint }: { endpoint: ReturnType<typeof useProviderEndpoint> }) {
  return (
    <div className="settings-detail-field">
      <label className="settings-search-field-label" htmlFor="model-provider-base-url">{t("providers.baseUrl")}</label>
      <div className="settings-detail-inline">
        <input id="model-provider-base-url" className="settings-search-input" value={endpoint.baseUrl} onChange={(event) => endpoint.setBaseUrl(event.target.value)} disabled={endpoint.loading || endpoint.saving} spellCheck={false} />
      </div>
      <small className="settings-detail-hint">{t("providers.baseUrlHint")}</small>
    </div>
  );
}

function useProviderEndpoint(providerId: string) {
  const supported = providerId === "openai";
  const [baseUrl, setBaseUrl] = useState("");
  const [savedBaseUrl, setSavedBaseUrl] = useState("");
  const [loading, setLoading] = useState(supported);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (!supported) return;
    let active = true;
    void getOpenAIEndpointSettings().then((settings) => {
      if (!active) return;
      setBaseUrl(settings.baseUrl);
      setSavedBaseUrl(settings.baseUrl);
    }).catch((cause) => {
      if (active) setError(errorMessage(cause));
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [supported]);

  async function save(): Promise<void> {
    if (!supported) return;
    setSaving(true);
    setError(undefined);
    try {
      const settings = await updateOpenAIEndpointSettings(baseUrl.trim());
      setBaseUrl(settings.baseUrl);
      setSavedBaseUrl(settings.baseUrl);
    } finally {
      setSaving(false);
    }
  }

  return { supported, baseUrl, savedBaseUrl, setBaseUrl, reset: () => setBaseUrl(savedBaseUrl), dirty: baseUrl.trim() !== savedBaseUrl, loading, saving, error, save };
}

function providerDescription(provider: Pick<ProviderSummary, "id" | "methods" | "custom" | "preset">): string {
  if (isLocalModelProvider(provider)) return t("providers.description.local");
  if (provider.custom) return t("providers.description.custom");
  const oauth = provider.methods.some((method) => method.type === "oauth");
  const apiKey = provider.methods.some((method) => method.type === "api_key");
  if (oauth && apiKey) return t("providers.description.oauthOrKey");
  if (oauth) return t("providers.browserSignIn");
  return t("providers.apiKey");
}

function providerStatus(provider: ProviderSummary): string {
  if (provider.status === "connected") return t("providers.status.connected");
  if (provider.status === "connecting") return t("providers.status.checking");
  if (provider.status === "error") return t("providers.status.failed");
  return t("providers.status.notConfigured");
}

function providerAction(provider: ProviderSummary): string {
  if (provider.status === "connected") return t("providers.action.manage");
  if (provider.status === "connecting") return t("providers.status.checking");
  if (provider.status === "error") return t("common.retry");
  return t("providers.action.connect");
}

function notificationText(notification: ModelAuthNotification | undefined): string {
  if (!notification) return t("providers.auth.starting");
  if (notification.type === "device_code") return t("providers.auth.deviceCode");
  if (notification.type === "auth_url") return notification.instructions ?? t("providers.auth.complete");
  return notification.message;
}
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
