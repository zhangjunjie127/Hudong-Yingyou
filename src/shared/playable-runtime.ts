import type {
  CompiledNodeGraph,
  CompiledPlayableSurface,
} from "./playable-compiled.js";
import {
  playableEdgeForSignal,
  playableNodeById,
} from "./playable-graph.js";
import {
  playableBackdropAsset,
  playableHtmlHasInteractiveContent,
} from "./playable-backdrop.js";
import {
  createPlayableNavigation,
  navigatePlayableBack,
  navigatePlayableSignal,
  PlayableNavigationError,
  type PlayableNavigationState,
} from "./playable-navigation.js";
import {
  type JsonObject,
  type JsonValue,
  type PlayableCleanup,
  type NodeGraph,
  type PlayableNavigationMode,
  type PlayableNodeContext,
  type NodeRuntimeContext,
  type PlayableSignal,
  type PlayableStateService,
} from "./playable-nodes.js";
import {
  emptyPlayableSeen,
  layoutPlayableStory,
  playableStoryMap,
  type PlayableSeen,
  type PlayableStoryLayout,
} from "./playable-story-map.js";
import {
  cloneJsonObject,
  createPlayableState,
  isJsonObject,
  patchPlayableState,
  PlayableStateError,
  setPlayableState,
} from "./playable-state.js";
import {
  createPlayableSettingsService,
  type PlayableSettingsService,
  type PlayableTranscriptionProvider,
} from "./playable-settings.js";

export interface PlayableSave {
  version: 1;
  graphVersion: 1;
  graphSignature: string;
  savedAt: string;
  currentNodeId: string;
  backStack: string[];
  /** The actual branch taken and its playhead, also retained while choosing again. */
  branchChoice?: { edgeId: string; time?: number };
  state: JsonObject;
}

type RuntimeNavigation = PlayableNavigationState & Pick<PlayableSave, "branchChoice">;

export interface PlayableSaveStore {
  load(): Promise<unknown | undefined>;
  save(save: PlayableSave): Promise<void>;
}

export interface PlayableMountedSurface {
  cleanup?: PlayableCleanup;
  choiceTime?(): number | undefined;
  restoreChoice?(signal: string, time?: number): void;
  destroy(): void | Promise<void>;
}

export interface PlayableSurfaceHost {
  mountNode(
    surface: CompiledPlayableSurface,
    context: Omit<PlayableNodeContext, "root">,
    onBackdropVideoEnded?: () => void,
  ): Promise<PlayableMountedSurface>;
}

/**
 * `follow` navigates on Signals (Playtest and exported Player). `report`
 * validates navigation requests and reports where they would lead while the
 * current Node stays mounted (Workbench preview).
 */
export type NodeRuntimePolicy = "follow" | "report";

export interface NodeRuntimeOptions {
  graph: NodeGraph;
  compiled: CompiledNodeGraph;
  graphSignature: string;
  surfaceHost: PlayableSurfaceHost;
  saveStore: PlayableSaveStore;
  assetUrls: Readonly<Record<string, string>>;
  /** Loads the destination Node's Assets before its surface mounts. */
  ensureAssets?: (assetIds: readonly string[], nodeId: string) => Promise<void>;
  policy?: NodeRuntimePolicy;
  /** Node to enter instead of `entryNodeId`. */
  startNodeId?: string;
  /** Overrides applied to `initialState` for this session; keys must be declared. */
  previewState?: JsonObject;
  /** Player preferences are independent from the story save slot. */
  settings?: PlayableSettingsService;
  /** Optional provider adapter for generating subtitle cues from declared video Assets. */
  transcriptionProvider?: PlayableTranscriptionProvider;
  now?: () => Date;
  onError?: (error: unknown) => void;
  /** Called whenever the diagnostics snapshot may have changed. */
  onChange?: () => void;
}

export type NodeRuntimeStatus =
  | "idle"
  | "starting"
  | "running"
  | "transitioning"
  | "failed"
  | "disposed";

export interface NodeRuntimeSignalRecord {
  nodeId: string;
  signal: string;
  edgeId?: string;
  targetNodeId?: string;
  at: string;
}

/** A navigation request that the `report` policy validated but did not follow. */
export type NodeRuntimeNavigationReport =
  | {
      kind: "signal";
      nodeId: string;
      signal: string;
      edgeId?: string;
      targetNodeId?: string;
      mode?: PlayableNavigationMode;
      at: string;
    }
  | { kind: "back"; nodeId: string; targetNodeId?: string; at: string }
  | { kind: "restart" | "continue"; targetNodeId: string; at: string };

export interface NodeRuntimeErrorRecord {
  /** Absent for Runtime-level errors. */
  nodeId?: string;
  code: string;
  message: string;
  at: string;
}

export interface NodeRuntimeStateAccess {
  /** Keys read; `"*"` when the whole State was read or subscribed to. */
  read: string[];
  wrote: string[];
}

export interface NodeRuntimeSnapshot {
  status: NodeRuntimeStatus;
  policy: NodeRuntimePolicy;
  currentNodeId: string;
  backStack: string[];
  state: JsonObject;
  recentSignals: NodeRuntimeSignalRecord[];
  reports: NodeRuntimeNavigationReport[];
  stateAccess: Record<string, NodeRuntimeStateAccess>;
  errors: NodeRuntimeErrorRecord[];
  /** `incompatible` when a save exists but belongs to another version of the graph. */
  save: { present: boolean; savedAt?: string; incompatible?: true };
}

const HISTORY_LIMIT = 20;

export type NodeRuntimeErrorCode =
  | "not-started"
  | "already-started"
  | "disposed"
  | "runtime-failed"
  | "navigation-in-progress"
  | "stale-surface"
  | "missing-compiled-surface"
  | "missing-asset-url"
  | "undeclared-asset"
  | "no-save"
  | "invalid-cleanup";

export class NodeRuntimeError extends Error {
  constructor(
    readonly code: NodeRuntimeErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "NodeRuntimeError";
  }
}

interface ActiveSurface {
  token: SurfaceToken;
  abortController: AbortController;
  exitHandlers: Set<() => void | Promise<void>>;
  mounted: PlayableMountedSurface;
}

interface SurfaceToken {
  /** Node ID. */
  surfaceId: string;
  active: boolean;
  navigationReady: boolean;
  onNavigationReady?: () => void;
}

export class NodeRuntime {
  readonly #graph: NodeGraph;
  readonly #compiled: CompiledNodeGraph;
  readonly #graphSignature: string;
  readonly #surfaceHost: PlayableSurfaceHost;
  readonly #saveStore: PlayableSaveStore;
  readonly #settings: PlayableSettingsService;
  readonly #transcriptionProvider?: PlayableTranscriptionProvider;
  readonly #ensureAssets?: NodeRuntimeOptions["ensureAssets"];
  #incompatibleSave = false;
  readonly #assetUrls: Readonly<Record<string, string>>;
  readonly #now: () => Date;
  readonly #onError: (error: unknown) => void;
  readonly #onChange: () => void;
  readonly #policy: NodeRuntimePolicy;
  readonly #stateListeners = new Set<(state: Readonly<JsonObject>) => void>();
  readonly #stateAccess = new Map<string, { read: Set<string>; wrote: Set<string> }>();
  readonly #recordedErrors = new WeakSet<object>();

  #navigation: RuntimeNavigation;
  #state: JsonObject;
  #recentSignals: NodeRuntimeSignalRecord[] = [];
  #reports: NodeRuntimeNavigationReport[] = [];
  #errors: NodeRuntimeErrorRecord[] = [];
  #cachedSave?: PlayableSave;
  #activeNode?: ActiveSurface;
  /**
   * Back stack depth at which the player left the story by a navigation
   * Signal. While set, the save keeps where they left it.
   */
  #leftStoryAt?: number;
  #started = false;
  #starting = false;
  #disposed = false;
  #failed = false;
  #transitioning = false;
  #activeOperation?: Promise<void>;
  #disposePromise?: Promise<void>;
  #saveQueue: Promise<void> = Promise.resolve();
  #seen: PlayableSeen = emptyPlayableSeen();
  #storyLayout?: PlayableStoryLayout;

  constructor(options: NodeRuntimeOptions) {
    this.#graph = options.graph;
    this.#compiled = options.compiled;
    this.#graphSignature = options.graphSignature;
    this.#surfaceHost = options.surfaceHost;
    this.#saveStore = options.saveStore;
    this.#settings = options.settings ?? createPlayableSettingsService();
    this.#transcriptionProvider = options.transcriptionProvider;
    this.#ensureAssets = options.ensureAssets;
    this.#assetUrls = options.assetUrls;
    this.#now = options.now ?? (() => new Date());
    this.#onError = options.onError ?? (() => undefined);
    this.#onChange = options.onChange ?? (() => undefined);
    this.#policy = options.policy ?? "follow";
    this.#navigation = createPlayableNavigation(options.graph);
    if (options.startNodeId !== undefined) {
      if (!playableNodeById(options.graph, options.startNodeId))
        throw new PlayableNavigationError(
          "unknown-node",
          `Start Node "${options.startNodeId}" does not exist.`,
        );
      this.#navigation = { currentNodeId: options.startNodeId, backStack: [] };
    }
    this.#state = options.previewState
      ? patchPlayableState(
          options.graph.initialState,
          options.graph.initialState,
          options.previewState,
        )
      : createPlayableState(options.graph.initialState);
  }

  async start(): Promise<void> {
    this.#assertNotDisposed();
    this.#assertNotFailed();
    if (this.#started || this.#starting)
      throw new NodeRuntimeError(
        "already-started",
        "Node Runtime has already started.",
      );
    this.#starting = true;
    this.#changed();
    const operation = this.#performStart();
    this.#activeOperation = operation;
    try {
      await operation;
    } catch (cause) {
      this.#recordError(cause, this.#navigation.currentNodeId);
      throw cause;
    } finally {
      this.#starting = false;
      if (this.#activeOperation === operation)
        this.#activeOperation = undefined;
      this.#changed();
    }
  }

  async #performStart(): Promise<void> {
    try {
      const stored = await this.#saveStore.load();
      this.#cachedSave = this.#parseSave(stored);
      this.#incompatibleSave = stored !== undefined && stored !== null && !this.#cachedSave;
      this.#assertNotDisposed();
      this.#started = true;
      this.#activeNode = await this.#mountNode(this.#navigation.currentNodeId);
      this.#assertNotDisposed();
      this.#activeNode.token.navigationReady = true;
      this.#activeNode.token.onNavigationReady?.();
      this.#see("nodes", this.#navigation.currentNodeId);
    } catch (cause) {
      if (!this.#disposed) this.#failed = true;
      await this.#disposeActiveSurface(this.#activeNode);
        this.#activeNode = undefined;
        this.#started = false;
      throw cause;
    }
  }

  snapshot(): NodeRuntimeSnapshot {
    return {
      status: this.#status(),
      policy: this.#policy,
      currentNodeId: this.#navigation.currentNodeId,
      backStack: [...this.#navigation.backStack],
      state: cloneJsonObject(this.#state),
      recentSignals: this.#recentSignals.map((entry) => ({ ...entry })),
      reports: this.#reports.map((entry) => ({ ...entry })),
      stateAccess: Object.fromEntries(
        [...this.#stateAccess].map(([surfaceId, access]) => [
          surfaceId,
          { read: [...access.read].sort(), wrote: [...access.wrote].sort() },
        ]),
      ),
      errors: this.#errors.map((entry) => ({ ...entry })),
      save: this.#cachedSave
        ? { present: true, savedAt: this.#cachedSave.savedAt }
        : { present: false, ...(this.#incompatibleSave ? { incompatible: true as const } : {}) },
    };
  }

  /** Returns to the project's entry Scene without resetting shared State. */
  async returnToEntry(): Promise<void> {
    this.#assertStarted();
    if (this.#policy === "report") return;
    if (
      this.#navigation.currentNodeId === this.#graph.entryNodeId &&
      this.#navigation.backStack.length === 0
    )
      return;
    await this.#navigate(() => ({
      currentNodeId: this.#graph.entryNodeId,
      backStack: [],
    }));
  }

  /** Opens the connected Story Map Scene, or falls back to story navigation. */
  async openStoryMap(): Promise<void> {
    this.#assertStarted();
    if (this.#policy === "report") return;
    const routes = this.#graph.nodes.flatMap((node) =>
      node.signals
        .filter(
          (signal) =>
            signal.id === "story-map" && signal.role === "navigation",
        )
        .flatMap((signal) => {
          const edge = playableEdgeForSignal(this.#graph, node.id, signal.id);
          return edge ? [{ sourceNodeId: node.id, edge }] : [];
        }),
    );
    const route =
      routes.find(
        (candidate) => candidate.sourceNodeId === this.#graph.entryNodeId,
      ) ??
      routes.find(
        (candidate) =>
          candidate.sourceNodeId === this.#navigation.currentNodeId,
      ) ??
      routes[0];
    if (route) {
      const currentNodeId = this.#navigation.currentNodeId;
      await this.#navigate(
        () => ({
          currentNodeId: route.edge.targetNodeId,
          backStack:
            route.edge.mode === "push"
              ? [...this.#navigation.backStack, currentNodeId]
              : [...this.#navigation.backStack],
        }),
        undefined,
        this.#navigation.backStack.length,
      );
      return;
    }
    if (this.#navigation.backStack.length) {
      await this.#navigate(
        () => navigatePlayableBack(this.#navigation),
        undefined,
        this.#leftStoryAt,
      );
      return;
    }
    await this.returnToEntry();
  }

  /**
   * Records an error raised by surface code outside a Runtime call, such as
   * an exception in an event handler. Errors already recorded are ignored.
   */
  recordError(error: unknown, nodeId = this.#navigation.currentNodeId): void {
    this.#recordError(error, nodeId);
  }

  #status(): NodeRuntimeStatus {
    if (this.#disposed) return "disposed";
    if (this.#failed) return "failed";
    if (this.#starting) return "starting";
    if (this.#transitioning) return "transitioning";
    return this.#started ? "running" : "idle";
  }

  registerSignal(
    nodeId: string,
    signal: { id: string; label: string; role?: PlayableSignal["role"] },
  ): boolean {
    const node = this.#graph.nodes.find((candidate) => candidate.id === nodeId);
    if (
      !node ||
      !/^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/.test(signal.id) ||
      !signal.label.trim() ||
      signal.label.length > 120 ||
      node.signals.some((candidate) => candidate.id === signal.id)
    )
      return false;
    node.signals.push({
      id: signal.id,
      label: signal.label,
      ...(signal.role ? { role: signal.role } : {}),
    });
    this.#changed();
    return true;
  }

  async dispose(): Promise<void> {
    if (this.#disposePromise) return this.#disposePromise;
    this.#disposed = true;
    this.#started = false;
    this.#changed();
    const activeOperation = this.#activeOperation;
    this.#disposePromise = this.#performDispose(activeOperation);
    return this.#disposePromise;
  }

  async #performDispose(
    activeOperation: Promise<void> | undefined,
  ): Promise<void> {
    try {
      await activeOperation;
    } catch {
      // The operation's caller receives its original error.
    }
    try {
      await this.#saveQueue;
    } catch {
      // The state or navigation caller receives the storage error.
    }
    await this.#disposeActiveSurface(this.#activeNode);
    this.#activeNode = undefined;
    this.#stateListeners.clear();
  }

  async #emit(token: SurfaceToken, signal: string): Promise<void> {
    this.#assertNavigationReady(token);
    const nodeId = this.#navigation.currentNodeId;
    const node = playableNodeById(this.#graph, nodeId);
    const declared = node?.signals.find((candidate) => candidate.id === signal);
    if (!declared) {
      throw new PlayableNavigationError(
        "unknown-signal",
        `Node "${nodeId}" did not declare Signal "${signal}".`,
      );
    }
    const edge = playableEdgeForSignal(this.#graph, nodeId, signal);
    if (!edge && declared.role === "interaction") return;
    const at = this.#now().toISOString();
    this.#recentSignals = [
      ...this.#recentSignals,
      {
        nodeId,
        signal,
        ...(edge ? { edgeId: edge.id, targetNodeId: edge.targetNodeId } : {}),
        at,
      },
    ].slice(-HISTORY_LIMIT);
    if (this.#policy === "report") {
      this.#report({
        kind: "signal",
        nodeId,
        signal,
        ...(edge
          ? { edgeId: edge.id, targetNodeId: edge.targetNodeId, mode: edge.mode }
          : {}),
        at,
      });
      return;
    }
    this.#changed();
    if (edge) this.#see("edges", edge.id);
    // A navigation Signal leads around the game, not on through the story.
    const leftStoryAt =
      declared.role === "navigation"
        ? (this.#leftStoryAt ?? this.#navigation.backStack.length)
        : undefined;
    await this.#navigate(() => {
      const next: RuntimeNavigation = navigatePlayableSignal(
        this.#graph, this.#navigation, signal,
      );
      if (edge && declared.role !== "navigation" && this.#isReturnBranch(next.currentNodeId)) {
        // Authored story links normally replace. Remember this particular choice
        // without changing the graph or adding a second entry for a push link.
        if (edge.mode === "replace") next.backStack.push(nodeId);
        next.branchChoice = {
          edgeId: edge.id,
          time: this.#activeNode?.mounted.choiceTime?.(),
        };
      }
      return next;
    }, undefined, leftStoryAt);
  }

  #isReturnBranch(nodeId: string): boolean {
    const html = this.#compiled.nodes[nodeId]?.html;
    return Boolean(
      html &&
      /<button\b[^>]*\sdata-putenggame-button-action\s*=\s*["']back["']/i.test(html) &&
      playableBackdropAsset(html)?.type === "video" &&
      !this.#graph.edges.some((edge) => edge.source.nodeId === nodeId),
    );
  }

  async #back(token: SurfaceToken): Promise<void> {
    this.#assertNavigationReady(token);
    if (this.#policy === "report") {
      const targetNodeId = this.#navigation.backStack.at(-1);
      this.#report({
        kind: "back",
        nodeId: this.#navigation.currentNodeId,
        ...(targetNodeId ? { targetNodeId } : {}),
        at: this.#now().toISOString(),
      });
      return;
    }
    // Back as far as where the player left the story is still around the game.
    const leftStoryAt =
      this.#leftStoryAt !== undefined &&
      this.#navigation.backStack.length > this.#leftStoryAt
        ? this.#leftStoryAt
        : undefined;
    await this.#navigate(() => {
      const { currentNodeId, backStack, branchChoice } = this.#navigation;
      if (this.#isReturnBranch(currentNodeId)) {
        if (branchChoice && backStack.length)
          return { ...navigatePlayableBack(this.#navigation), branchChoice };
        // Direct playtests and older saves may not have a recorded choice.
        // Only infer a route when its source is unambiguous.
        const incoming = this.#graph.edges.filter(({ source, targetNodeId }) => {
          if (targetNodeId !== currentNodeId) return false;
          if (backStack.length && source.nodeId !== backStack.at(-1)) return false;
          const node = playableNodeById(this.#graph, source.nodeId);
          return node?.signals.some(({ id, role }) => id === source.signal && role !== "navigation");
        });
        if (incoming.length === 1) {
          const edge = incoming[0]!;
          return {
            currentNodeId: edge.source.nodeId,
            backStack: backStack.slice(0, -1),
            branchChoice: { edgeId: edge.id },
          };
        }
      }
      return navigatePlayableBack(this.#navigation);
    }, undefined, leftStoryAt);
  }

  #report(report: NodeRuntimeNavigationReport): void {
    this.#reports = [...this.#reports, report].slice(-HISTORY_LIMIT);
    this.#changed();
  }

  async #navigate(
    resolve: () => RuntimeNavigation,
    prepare?: () => void,
    leftStoryAt?: number,
  ): Promise<void> {
    this.#assertStarted();
    if (this.#transitioning)
      throw new NodeRuntimeError(
        "navigation-in-progress",
        "A Playable navigation is already in progress.",
      );
    const next = resolve();
    this.#transitioning = true;
    this.#changed();
    const operation = this.#performNavigation(next, prepare, leftStoryAt);
    this.#activeOperation = operation;
    try {
      await operation;
    } finally {
      this.#transitioning = false;
      if (this.#activeOperation === operation)
        this.#activeOperation = undefined;
      this.#changed();
    }
  }

  async #performNavigation(
    next: RuntimeNavigation,
    prepare: (() => void) | undefined,
    leftStoryAt: number | undefined,
  ): Promise<void> {
    try {
      prepare?.();
      const previous = this.#activeNode;
      // Mount the destination before tearing down the current surface. A
      // malformed destination must not turn a playable scene into a blank
      // screen; the current scene remains available when mounting fails.
      const destination = await this.#mountNode(next.currentNodeId);
      try {
        this.#assertNotDisposed();
        const choice = next.branchChoice;
        if (choice) {
          const edge = this.#graph.edges.find((item) => item.id === choice.edgeId);
          if (edge?.source.nodeId === next.currentNodeId)
            destination.mounted.restoreChoice?.(edge.source.signal, choice.time);
        }
        this.#navigation = next;
        this.#activeNode = destination;
        await this.#disposeActiveSurface(previous, true);
        this.#assertNotDisposed();
        destination.token.navigationReady = true;
        destination.token.onNavigationReady?.();
      } catch (cause) {
        if (this.#activeNode !== destination)
          await this.#disposeActiveSurface(destination);
        throw cause;
      }
      this.#see("nodes", next.currentNodeId);
    } catch (cause) {
      this.#recordError(cause, next.currentNodeId);
      throw cause;
    }
    // A way around the game does not move the save from the story.
    if (leftStoryAt === undefined) await this.#checkpoint();
    else this.#leftStoryAt = leftStoryAt;
  }

  async #mountNode(nodeId: string): Promise<ActiveSurface> {
    const node = playableNodeById(this.#graph, nodeId);
    if (!node)
      throw new NodeRuntimeError(
        "missing-compiled-surface",
        `Playable Node "${nodeId}" is missing.`,
      );
    const surface = this.#compiled.nodes[nodeId];
    if (!surface)
      throw new NodeRuntimeError(
        "missing-compiled-surface",
        `Compiled Playable Node "${nodeId}" is missing.`,
      );
    await this.#ensureAssets?.(node.assets, nodeId);
    this.#assertNotDisposed();
    const token: SurfaceToken = {
      surfaceId: nodeId,
      active: true,
      navigationReady: false,
    };
    const abortController = new AbortController();
    const exitHandlers = new Set<() => void | Promise<void>>();
    const outgoingEdges = this.#graph.edges.filter(
      (edge) => edge.source.nodeId === nodeId,
    );
    const backdropAsset = playableBackdropAsset(surface.html);
    const automaticallyAdvanceSingleVideo =
      backdropAsset?.type === "video" &&
      !playableHtmlHasInteractiveContent(surface.html);
    const soleStoryExit =
      (node.videoEndAutoAdvance || automaticallyAdvanceSingleVideo) &&
      !node.signals.some((signal) => signal.role === "interaction") &&
      outgoingEdges.length === 1 &&
      node.signals.find(
        (signal) => signal.id === outgoingEdges[0]!.source.signal,
      )?.role !== "navigation" &&
      backdropAsset?.type === "video"
        ? outgoingEdges[0]!.source.signal
        : undefined;
    let backdropVideoEnded = false;
    let autoAdvanceStarted = false;
    const advanceAfterReadiness = () => {
      if (!backdropVideoEnded || autoAdvanceStarted || !soleStoryExit) return;
      autoAdvanceStarted = true;
      void this.#emit(token, soleStoryExit).catch((cause: unknown) =>
        this.#recordError(cause, nodeId),
      );
    };
    if (soleStoryExit) token.onNavigationReady = advanceAfterReadiness;
    const inScene = (signal: string) => node.signals.some((item) => item.id === signal && item.role === "interaction")
      && !playableEdgeForSignal(this.#graph, nodeId, signal);
    const context: Omit<PlayableNodeContext, "root"> = {
      ...this.#baseContext(token, abortController, node.assets, exitHandlers),
      navigation: {
        inScene: this.#guard(token, inScene),
          autoAdvanceOnVideoEnd: Boolean(soleStoryExit),
        emit: this.#guardAsync(token, (signal: string) => {
          if (
            soleStoryExit &&
            (!backdropVideoEnded || autoAdvanceStarted)
          )
            return Promise.resolve();
          return this.#emit(token, signal);
        }),
        fail: this.#guardAsync(token, (signal: string) =>
          soleStoryExit &&
          (!backdropVideoEnded || autoAdvanceStarted)
            ? Promise.resolve()
            : this.#emit(token, signal),
        ),
        back: this.#guardAsync(token, () => this.#back(token)),
        connected: this.#guard(token, (signal: string) => {
          this.#assertSurfaceActive(token);
          return node.signals.some((candidate) => candidate.id === signal)
            && playableEdgeForSignal(this.#graph, nodeId, signal) !== undefined;
        }),
      },
    };
    try {
      const mounted = await this.#surfaceHost.mountNode(
        surface,
        context,
        soleStoryExit
          ? () => {
              backdropVideoEnded = true;
              advanceAfterReadiness();
            }
          : undefined,
      );
      await this.#validateMountedSurface(mounted);
      return { token, abortController, exitHandlers, mounted };
    } catch (cause) {
      token.active = false;
      abortController.abort();
      throw cause;
    }
  }

  async #validateMountedSurface(
    mounted: PlayableMountedSurface,
  ): Promise<void> {
    if (
      mounted.cleanup !== undefined &&
      typeof mounted.cleanup !== "function"
    ) {
      try {
        await mounted.destroy();
      } catch (cause) {
        this.#reportError(cause);
      }
      throw new NodeRuntimeError(
        "invalid-cleanup",
        "Playable mount() returned a value that is not a cleanup function.",
      );
    }
  }

  #baseContext(
    token: SurfaceToken,
    abortController: AbortController,
    declaredAssets: readonly string[],
    exitHandlers: Set<() => void | Promise<void>>,
  ): Omit<NodeRuntimeContext, "root"> {
    return {
      ...(this.#graph.globalFontFamily
        ? { globalFontFamily: this.#graph.globalFontFamily }
        : {}),
      assets: {
        url: this.#guard(token, (id: string) =>
          this.#assetUrl(token, declaredAssets, id),
        ),
        list: this.#guard(token, () =>
          declaredAssets.flatMap((id) => {
            const asset = this.#graph.assets[id];
            return asset ? [{ id, type: asset.type }] : [];
          }),
        ),
      },
      state: this.#stateService(token, abortController.signal),
      session: {
        hasSave: () => this.#cachedSave !== undefined,
        reset: this.#guardAsync(token, () => this.#reset(token)),
        continue: this.#guardAsync(token, () => this.#continue(token)),
        save: this.#guardAsync(token, () => this.#save(token)),
        restart: this.#guardAsync(token, () => this.#restart(token)),
      },
      settings: this.#settings,
      transcription: {
        available: this.#transcriptionProvider !== undefined,
        transcribe: async (assetId, language = this.#settings.get("language")) => {
          this.#assertSurfaceActive(token);
          const asset = this.#graph.assets[assetId];
          if (
            !declaredAssets.includes(assetId) ||
            asset?.type !== "video"
          )
            throw new NodeRuntimeError(
              "undeclared-asset",
              `Subtitle transcription requires a declared video Asset "${assetId}".`,
            );
          if (!this.#transcriptionProvider)
            throw new Error(
              "No subtitle transcription provider is configured.",
            );
          try {
            return await this.#transcriptionProvider.transcribe({
              assetId,
              language,
              signal: abortController.signal,
            });
          } catch (cause) {
            this.#reportError(cause, token.surfaceId);
            throw cause;
          }
        },
      },
      story: {
        map: this.#guard(token, () => {
          this.#assertSurfaceActive(token);
          this.#storyLayout ??= layoutPlayableStory(this.#graph);
          // A preview shows the whole map; play tracks progress for this session only.
          return playableStoryMap(this.#storyLayout, this.#policy === "report" ? "all" : this.#seen);
        }),
      },
      lifecycle: {
        signal: abortController.signal,
        onExit: (listener) => {
          exitHandlers.add(listener);
          return () => exitHandlers.delete(listener);
        },
      },
    };
  }

  /** Records errors thrown by a context method against the calling surface. */
  #guard<A extends unknown[], R>(
    token: SurfaceToken,
    operation: (...args: A) => R,
  ): (...args: A) => R {
    return (...args) => {
      try {
        return operation(...args);
      } catch (cause) {
        this.#reportError(cause, token.surfaceId);
        throw cause;
      }
    };
  }

  #guardAsync<A extends unknown[]>(
    token: SurfaceToken,
    operation: (...args: A) => Promise<void>,
  ): (...args: A) => Promise<void> {
    return async (...args) => {
      try {
        await operation(...args);
      } catch (cause) {
        this.#reportError(cause, token.surfaceId);
        throw cause;
      }
    };
  }

  /** False when the error was already recorded. */
  #recordError(error: unknown, nodeId?: string): boolean {
    if (typeof error === "object" && error !== null) {
      if (this.#recordedErrors.has(error)) return false;
      this.#recordedErrors.add(error);
    }
    const code =
      error instanceof Error && typeof Reflect.get(error, "code") === "string"
        ? (Reflect.get(error, "code") as string)
        : "surface-error";
    this.#errors = [
      ...this.#errors,
      {
        ...(nodeId ? { nodeId } : {}),
        code,
        message: error instanceof Error ? error.message : String(error),
        at: this.#now().toISOString(),
      },
    ].slice(-HISTORY_LIMIT);
    this.#changed();
    return true;
  }

  #recordStateAccess(
    token: SurfaceToken,
    kind: "read" | "wrote",
    keys: readonly string[],
  ): void {
    let access = this.#stateAccess.get(token.surfaceId);
    if (!access) {
      access = { read: new Set(), wrote: new Set() };
      this.#stateAccess.set(token.surfaceId, access);
    }
    const target = access[kind];
    const size = target.size;
    for (const key of keys) target.add(key);
    if (target.size !== size) this.#changed();
  }

  #changed(): void {
    try {
      this.#onChange();
    } catch {
      // Change notification must not interrupt Runtime operations.
    }
  }

  #stateService(
    token: SurfaceToken,
    lifecycle: AbortSignal,
  ): PlayableStateService {
    return {
      get: this.#guard(token, (key?: string) => {
        this.#assertSurfaceActive(token);
        if (key === undefined) {
          this.#recordStateAccess(token, "read", ["*"]);
          return cloneJsonObject(this.#state);
        }
        if (!Object.hasOwn(this.#graph.initialState, key)) {
          throw new PlayableStateError(
            "unknown-state-key",
            `Project State key "${key}" is not declared in initialState.`,
          );
        }
        this.#recordStateAccess(token, "read", [key]);
        return structuredClone(this.#state[key]);
      }) as PlayableStateService["get"],
      set: this.#guardAsync(token, async (key: string, value: JsonValue) => {
        this.#assertSurfaceActive(token);
        this.#state = setPlayableState(
          this.#graph.initialState,
          this.#state,
          key,
          value,
        );
        this.#recordStateAccess(token, "wrote", [key]);
        this.#notifyState();
        await this.#checkpoint();
      }),
      patch: this.#guardAsync(token, async (values: JsonObject) => {
        this.#assertSurfaceActive(token);
        this.#state = patchPlayableState(
          this.#graph.initialState,
          this.#state,
          values,
        );
        this.#recordStateAccess(token, "wrote", Object.keys(values));
        this.#notifyState();
        await this.#checkpoint();
      }),
      subscribe: this.#guard(token, (listener: (state: Readonly<JsonObject>) => void) => {
        this.#assertSurfaceActive(token);
        this.#recordStateAccess(token, "read", ["*"]);
        this.#stateListeners.add(listener);
        const unsubscribe = () => this.#stateListeners.delete(listener);
        lifecycle.addEventListener("abort", unsubscribe, { once: true });
        return unsubscribe;
      }),
    };
  }

  #assetUrl(
    token: SurfaceToken,
    declaredAssets: readonly string[],
    id: string,
  ): string {
    this.#assertSurfaceActive(token);
    if (!declaredAssets.includes(id)) {
      throw new NodeRuntimeError(
        "undeclared-asset",
        `Asset "${id}" is not declared for this Playable surface.`,
      );
    }
    const url = this.#assetUrls[id];
    if (typeof url !== "string" || url.length === 0) {
      throw new NodeRuntimeError(
        "missing-asset-url",
        `Asset "${id}" has no runtime URL.`,
      );
    }
    return url;
  }

  async #reset(token: SurfaceToken): Promise<void> {
    this.#assertNavigationReady(token);
    this.#state = createPlayableState(this.#graph.initialState);
    this.#navigation = { currentNodeId: this.#navigation.currentNodeId, backStack: [] };
    this.#notifyState();
    await this.#checkpoint();
  }

  async #restart(token: SurfaceToken): Promise<void> {
    this.#assertNavigationReady(token);
    await this.#navigate(
      () => createPlayableNavigation(this.#graph),
      () => {
        this.#state = createPlayableState(this.#graph.initialState);
        this.#notifyState();
      },
    );
  }

  async #continue(token: SurfaceToken): Promise<void> {
    this.#assertNavigationReady(token);
    const save = this.#cachedSave;
    if (!save)
      throw new NodeRuntimeError(
        "no-save",
        "There is no compatible Playable save to continue.",
      );
    if (this.#policy === "report") {
      this.#report({
        kind: "continue",
        targetNodeId: save.currentNodeId,
        at: this.#now().toISOString(),
      });
      return;
    }
    await this.#navigate(
      () => ({
        currentNodeId: save.currentNodeId,
        backStack: [...save.backStack],
        branchChoice: save.branchChoice,
      }),
      () => {
        this.#state = patchPlayableState(
          this.#graph.initialState,
          this.#graph.initialState,
          save.state,
        );
        this.#notifyState();
      },
    );
  }

  async #save(token: SurfaceToken): Promise<void> {
    this.#assertSurfaceActive(token);
    await this.#checkpoint();
  }

  async #checkpoint(): Promise<void> {
    this.#leftStoryAt = undefined;
    const save: PlayableSave = {
      version: 1,
      graphVersion: this.#graph.version,
      graphSignature: this.#graphSignature,
      savedAt: this.#now().toISOString(),
      currentNodeId: this.#navigation.currentNodeId,
      backStack: [...this.#navigation.backStack],
      ...(this.#navigation.branchChoice ? { branchChoice: { ...this.#navigation.branchChoice } } : {}),
      state: cloneJsonObject(this.#state),
    };
    const write = async () => {
      await this.#saveStore.save(save);
      this.#cachedSave = save;
      this.#incompatibleSave = false;
      this.#changed();
    };
    this.#saveQueue = this.#saveQueue.then(write, write);
    await this.#saveQueue;
  }

  /** Tracks the current session's path; previews show the full map instead. */
  #see(kind: "nodes" | "edges", id: string): void {
    if (this.#policy === "report" || Object.hasOwn(this.#seen[kind], id)) return;
    this.#seen = { ...this.#seen, [kind]: { ...this.#seen[kind], [id]: true } };
  }

  #parseSave(value: unknown): PlayableSave | undefined {
    if (
      !isRecord(value) ||
      value.version !== 1 ||
      value.graphVersion !== this.#graph.version ||
      value.graphSignature !== this.#graphSignature ||
      typeof value.savedAt !== "string" ||
      !Number.isFinite(Date.parse(value.savedAt)) ||
      typeof value.currentNodeId !== "string" ||
      !Array.isArray(value.backStack) ||
      !value.backStack.every((nodeId) => typeof nodeId === "string") ||
      !isJsonObject(value.state)
    )
      return undefined;
    if (
      !playableNodeById(this.#graph, value.currentNodeId) ||
      value.backStack.some((nodeId) => !playableNodeById(this.#graph, nodeId))
    )
      return undefined;
    try {
      const state = patchPlayableState(
        this.#graph.initialState,
        this.#graph.initialState,
        value.state,
      );
      const choice = value.branchChoice;
      const previousNodeId = value.backStack.at(-1);
      const branchChoice =
        isRecord(choice) &&
        typeof choice.edgeId === "string" &&
        (choice.time === undefined ||
          (typeof choice.time === "number" && Number.isFinite(choice.time) && choice.time >= 0)) &&
        this.#graph.edges.some((edge) =>
          edge.id === choice.edgeId &&
          (edge.source.nodeId === value.currentNodeId ||
            (edge.targetNodeId === value.currentNodeId && edge.source.nodeId === previousNodeId)) &&
          this.#isReturnBranch(edge.targetNodeId),
        )
          ? { edgeId: choice.edgeId, time: choice.time }
          : undefined;
      return {
        version: 1,
        graphVersion: 1,
        graphSignature: value.graphSignature,
        savedAt: value.savedAt,
        currentNodeId: value.currentNodeId,
        backStack: [...value.backStack],
        branchChoice,
        state,
      };
    } catch {
      return undefined;
    }
  }

  #notifyState(): void {
    for (const listener of [...this.#stateListeners]) {
      try {
        listener(cloneJsonObject(this.#state));
      } catch (error) {
        this.#reportError(error);
      }
    }
    this.#changed();
  }

  async #disposeActiveSurface(
    surface: ActiveSurface | undefined,
    runExitHandlers = false,
  ): Promise<void> {
    if (!surface) return;
    if (runExitHandlers) {
      for (const handler of [...surface.exitHandlers]) {
        try {
          await handler();
        } catch (cause) {
          this.#reportError(cause, surface.token.surfaceId);
        }
      }
    }
    surface.exitHandlers.clear();
    surface.token.active = false;
    surface.abortController.abort();
    try {
      await surface.mounted.cleanup?.();
    } catch (cause) {
      this.#reportError(cause);
    }
    try {
      await surface.mounted.destroy();
    } catch (cause) {
      this.#reportError(cause);
    }
  }

  #assertSurfaceActive(token: SurfaceToken): void {
    this.#assertStarted();
    if (!token.active)
      throw new NodeRuntimeError(
        "stale-surface",
        "This Playable surface is no longer active.",
      );
  }

  #assertNavigationReady(token: SurfaceToken): void {
    this.#assertSurfaceActive(token);
    if (!token.navigationReady || this.#transitioning) {
      throw new NodeRuntimeError(
        "navigation-in-progress",
        "Playable navigation is unavailable while a surface is mounting or another navigation is in progress.",
      );
    }
  }

  #reportError(error: unknown, nodeId?: string): void {
    if (!this.#recordError(error, nodeId)) return;
    try {
      this.#onError(error);
    } catch {
      // Error reporting must not interrupt surface lifecycle operations.
    }
  }

  #assertStarted(): void {
    this.#assertNotDisposed();
    this.#assertNotFailed();
    if (!this.#started)
      throw new NodeRuntimeError(
        "not-started",
        "Node Runtime has not started.",
      );
  }

  #assertNotDisposed(): void {
    if (this.#disposed)
      throw new NodeRuntimeError(
        "disposed",
        "Node Runtime has been disposed.",
      );
  }

  #assertNotFailed(): void {
    if (this.#failed)
      throw new NodeRuntimeError(
        "runtime-failed",
        "Node Runtime stopped after startup or a surface transition failed.",
      );
  }
}

export class MemoryPlayableSaveStore implements PlayableSaveStore {
  #value: PlayableSave | undefined;

  constructor(initial?: PlayableSave) {
    this.#value = initial ? structuredClone(initial) : undefined;
  }

  async load(): Promise<unknown | undefined> {
    return this.#value ? structuredClone(this.#value) : undefined;
  }

  async save(save: PlayableSave): Promise<void> {
    this.#value = structuredClone(save);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
