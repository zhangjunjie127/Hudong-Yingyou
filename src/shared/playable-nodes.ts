import type { PlayableStoryMap } from "./playable-story-map.js";
import type {
  PlayableSettingsService,
  PlayableTranscriptionService,
} from "./playable-settings.js";

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonValue[] | JsonObject;
export interface JsonObject {
  [key: string]: JsonValue;
}

export type PlayableNavigationMode = "replace" | "push";
export type PlayableAssetType = "image" | "video" | "audio";

export interface NodeSource {
  html: string;
  css: string;
  javascript: string;
}

export type PlayableAssetSource =
  { kind: "library"; assetId: string } | { kind: "workspace"; path: string };

export interface PlayableAssetDefinition {
  type: PlayableAssetType;
  source: PlayableAssetSource;
  /** Browser playtests may use this rendition. Other exports keep the source. */
  browserPreviewAssetId?: string;
}

export function playableBrowserAssetSource(asset: PlayableAssetDefinition): PlayableAssetSource {
  return asset.type === "video" && asset.browserPreviewAssetId
    ? { kind: "library", assetId: asset.browserPreviewAssetId }
    : asset.source;
}

export interface PlayableSignal {
  id: string;
  label: string;
  /**
   * What the Exit is for. Absent, it moves the story on. `navigation` marks a
   * way around the game, such as a Home button shown on many Scenes; the
   * canvas usually names its target instead of drawing a line. The Story Map
   * route remains visible so its generated Scene is visibly connected. Routing
   * ignores the navigation role. An unconnected `interaction` completes an
   * operation inside the current Scene without navigating or remounting it.
   */
  role?: "navigation" | "interaction";
  /**
   * One sentence saying when the Scene emits this Signal, such as "if trust
   * is 3 or more". The Agent writes it; the canvas shows it on the Exit row.
   * Display only: the Scene's code decides, and routing ignores it.
   */
  when?: string;
}

/**
 * How a Node shows on the Story Map, the map of the story a Node can show the
 * player with `context.story.map()`. Every field is optional; without them
 * the Node is on the map under its title, and it is an ending when it has no
 * Signals other than navigation ones.
 */
export interface PlayableStoryOptions {
  /** Keeps a Node that is not a step in the story, such as a menu, off the map. */
  hidden?: boolean;
  /** Overrides the guess of whether the Node is an ending. */
  ending?: boolean;
  /** The name players see on the map, when it should differ from the title. */
  label?: string;
}

export interface PlayableNode {
  id: string;
  title: string;
  source: NodeSource;
  assets: string[];
  signals: PlayableSignal[];
  /** When enabled, a single-play background video routes its sole story Exit only after it ends. */
  videoEndAutoAdvance?: boolean;
  /** This canvas Node was removed from story-tree management and is retained as an ordinary Scene. */
  storyTreeDetached?: boolean;
  story?: PlayableStoryOptions;
}

export interface PlayableEdge {
  id: string;
  source: {
    nodeId: string;
    signal: string;
  };
  targetNodeId: string;
  mode: PlayableNavigationMode;
}

export interface NodeGraph {
  version: 1;
  title: string;
  viewport: {
    width: number;
    height: number;
  };
  entryNodeId: string;
  initialState: JsonObject;
  /**
   * One-line descriptions of `initialState` keys (Variables), written by the
   * Agent and shown read-only in Project → Variables. Display only.
   */
  variables?: Record<string, string>;
  assets: Record<string, PlayableAssetDefinition>;
  /** One font family that overrides text and button fonts across every Scene. */
  globalFontFamily?: string;
  nodes: PlayableNode[];
  edges: PlayableEdge[];
}

export interface PlayableStateService {
  get(): Readonly<JsonObject>;
  get(key: string): JsonValue;
  set(key: string, value: JsonValue): Promise<void>;
  patch(values: JsonObject): Promise<void>;
  subscribe(listener: (state: Readonly<JsonObject>) => void): () => void;
}

export interface NodeRuntimeContext {
  root: ShadowRoot;
  globalFontFamily?: string;
  assets: {
    url(id: string): string;
    list?(): Array<{ id: string; type: PlayableAssetType }>;
  };
  state: PlayableStateService;
  session: {
    hasSave(): boolean;
    reset(): Promise<void>;
    continue(): Promise<void>;
    save(): Promise<void>;
    restart(): Promise<void>;
  };
  settings?: PlayableSettingsService;
  /** Optional host integration; unavailable until a transcription provider is configured. */
  transcription?: PlayableTranscriptionService;
  /** The story seen during this Runtime session. */
  story: { map(): PlayableStoryMap };
  lifecycle: {
    signal: AbortSignal;
    /** Registers async work that must finish before this Scene is left. */
    onExit?: (listener: () => void | Promise<void>) => () => void;
  };
}

export interface PlayableNodeContext extends NodeRuntimeContext {
  navigation: {
    emit(signal: string): Promise<void>;
    /** Emits a failure outcome unless this Node is configured to continue without input. */
    fail(signal: string): Promise<void>;
    back(): Promise<void>;
    /** The Node declares the Signal and an edge routes it, so emitting it goes somewhere. */
    connected(signal: string): boolean;
    /** A declared in-scene control with no authored route. */
    inScene?(signal: string): boolean;
    /** Whether the runtime owns single-video completion for this Scene. */
    autoAdvanceOnVideoEnd?: boolean;
  };
}

export type PlayableCleanup = () => void | Promise<void>;
export type PlayableMount = (
  context: PlayableNodeContext,
) => void | PlayableCleanup | Promise<void | PlayableCleanup>;
