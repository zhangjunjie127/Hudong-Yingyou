import { registerVideoUploads } from "./video-uploads.js";
import { inspectPreviewConfiguration } from "./preview-configuration.js";
import { CheckpointStore } from "./checkpoints.js";
import { ProjectWrites } from "./project-writes.js";
import { registerCheckpointRoutes } from "./checkpoint-routes.js";
import { readWorkspaceNotice, readWorkspaceVersion } from "./workspace-notice.js";
import { withCanvasLock } from "./canvas-workspace.js";
import { validatePreviewSettings } from "../shared/preview-settings.js";
import { previewPageUrl } from "../shared/preview-page.js";
import { PluginSetupManager, registerPluginSetupRoutes } from "./plugin-setup.js";
import { registerPluginIconRoutes } from "./plugin-icons.js";
import { PluginCapabilities } from "./plugin-capabilities.js";
import { registerPluginCapabilityRoutes } from "./plugin-capability-routes.js";
import { isUtf8 } from "node:buffer";
import { sniffImageType } from "./image-format.js";
import { createHash, randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile } from "node:fs/promises";
import { OnboardingStore } from "./onboarding.js";
import type { UpdateOnboardingRequest } from "../shared/onboarding.js";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ModelRuntime, SettingsManager, type SessionEntry } from "@earendil-works/pi-coding-agent";
import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import { AGENT_REASONING_LEVELS, IMAGE_ASPECT_RATIOS, IMAGE_MAX_REFERENCE_IMAGES, IMAGE_OUTPUT_COUNTS, IMAGE_RESOLUTIONS, IMAGE_SIZES, LEGACY_PROJECT_TYPE_IDS, PROJECT_TYPE_IDS, TOOL_IDS, VIDEO_ASPECT_RATIOS, VIDEO_RESOLUTIONS, type AgentModelRef, type AgentReasoningLevel, type AnswerQuestionnaireRequest, type AssetCanvasTextGenerationRequest, type ConversationAgentSettings, type ConversationCapabilities, type ConversationDetail, type CreateConversationRequest, type CreateLibraryImageRequest, type CreateProjectRequest, type LibrarySourceFolderCategory, type LibraryUploadMediaType, type MediaModelDefaults, type ModelAuthMethod, type ProjectRunSettings, type ProjectState, type ProjectType, type PromptImage, type PromptRequest, type RenameConversationRequest, type ReviseLastPromptRequest, type RunToolRequest, type RunVideoToolRequest, type RuntimeEvent, type SetConversationModelRequest, type SetConversationReasoningRequest, type UpdateAgentDefaultsRequest } from "../shared/contracts.js";
import { LIBRARY_SOURCE_FOLDER_CATEGORIES } from "../shared/contracts.js";
import { librarySourceFolderMatchesMediaType } from "../shared/library-source-folders.js";
import {
  ANDROID_STORY_APK_IMPLEMENTED,
  PLAYABLE_EXPORT_TARGETS,
  isPlayableExportTargetImplemented,
  playableExportTarget,
  type PlayableExportTargetId,
} from "../shared/playable-export-platforms.js";
import { findAgentModel, preferredAgentModel } from "../shared/agent-models.js";
import { isWebRuntimeProjectType, supportsWebPreview, webPreviewSettingsChanged } from "../shared/project-runtime.js";
import { groupThreadItems } from "../shared/turns.js";
import { RuntimeEventBus } from "../shared/events.js";
import { clampReasoningLevel, parseReasoningLevel, supportedReasoningLevels } from "../shared/reasoning.js";
import { matchesBearerToken } from "./access.js";
import { AgentManager, conversationItems, createPiSession, loadPiSkillCatalog, loadPiSkills, type RuntimeModel, type SessionFactory } from "./agent.js";
import { CHECKPOINT_UNDONE_ENTRY, TURN_END_ENTRY } from "./checkpoint-extension.js";
import { createAgentTools, projectPiToolNames } from "./agent-tools.js";
import { AgentRuntimeService } from "./agent-runtimes/service.js";
import { neverTouchPaths } from "./agent-runtimes/policy.js";
import { skillFolders } from "./agent-runtimes/skills.js";
import { appendSystemPromptForProject } from "./agent-prompts.js";
import { isAgentRuntimeId, nativeEffort, type AgentRuntimeId, type AnswerApprovalRequest, type UpdateAgentRuntimeRequest } from "../shared/agent-runtimes.js";
import { ConversationManager, type StoredConversation } from "./conversations.js";
import { ConversationImageStore } from "./conversation-images.js";
import { OwnedPlaytestDriver } from "./owned-playtest.js";
import { registerDouyinPreviews } from "./douyin-preview-routes.js";
import { adaptPlayableNovel, draftPlayableStorySection, generateCreativeText, generateDesignDocumentMarkdown, generateDesignTable, generatePlayableStoryNovel, generateProjectName, translatePlayableScreenplay } from "./text-generation.js";
import { ProjectNaming, type ProjectNameGenerator } from "./project-naming.js";
import { resolveCanvasTextReferences } from "./canvas-text-references.js";
import type { CanvasDocumentGenerationRequest, CanvasDocumentDetail } from "../shared/canvas-document.js";
import type { CanvasTableDetail, CanvasTableGenerationRequest } from "../shared/canvas-table.js";
import { registerCanvasRoutes } from "./canvas-routes.js";
import { CanvasError, canvasLibraryAssetUsage } from "./canvas-workspace.js";
import { gameDesignReference } from "./game-design-context.js";
import {
  STORY_DOWNLOAD_FORMATS,
  WINDOWS_STORY_CONTAINERS,
  isStoryDownloadFormat,
  validDouyinPlayerUrl,
  validDouyinAppId,
  type StoryDownloadFormat,
  type DouyinMiniAppOptions,
  type WindowsStoryContainer,
} from "../shared/story-download-formats.js";
import { ArtifactBuilder, ArtifactBuildError, StoryDownloads, type StoryDownloadArchive } from "./artifact-builder.js";
import { resolveVerifiedWindowsLauncher } from "./windows-workbench-launcher.js";
import { PlayableDraftServer } from "./playable-draft-server.js";
import { promptContextBlock } from "./prompt-context.js";
import { PreviewManager, PreviewCancelledError } from "./preview.js";
import { ProjectAssetError, ProjectManager, ProjectLibraryReferenceError, ProjectWorkspaceError } from "./projects.js";
import { ModelAuthError, ModelAuthManager } from "./model-auth.js";
import { ModelEndpointSettingsStore } from "./model-endpoint-settings.js";
import { OpenAIImageSettingsStore } from "./openai-image-settings.js";
import { openAIImageConnection, registerOpenAIImageRoutes } from "./openai-image-routes.js";
import { RESPONSES_TRANSPORT_MODES, type ResponsesTransportSettings } from "../shared/contracts.js";
import { NetworkSettingsService } from "./network-settings.js";
import type { NetworkSettings } from "../shared/network-settings.js";
import { migrateAzureProviderId } from "./azure-provider-migration.js";
import { normalizeCustomProvider, normalizeCustomProviderModel, ProviderModelSettingsStore } from "./provider-model-settings.js";
import { discoverProviderModels } from "./provider-model-discovery.js";
import { customModelCatalog } from "./custom-model-capabilities.js";
import { CUSTOM_IMAGE_MODEL_APIS, type DiscoverProviderModelsRequest } from "../shared/contracts.js";
import type { ProviderModelSettings } from "../shared/contracts.js";
import type { ImageGenerator } from "./openai-image.js";
import { ProviderImages } from "./provider-images.js";
import { apiEndpoints, directAPI, modelUsageList, modelUsages, normalizeEndpoint } from "../shared/custom-models.js";
import { ToolRunner, ToolRunError } from "./tools.js";
import type { VideoGenerator } from "./video-generation.js";
import { ProviderVideos } from "./provider-videos.js";
import { AudioGenerationError, ProviderAudio, type AudioGenerator } from "./audio-generation.js";
import { VolcengineTtsProvider } from "./volcengine-tts-provider.js";
import { VolcengineTtsSettingsStore } from "./volcengine-tts-settings.js";
import { VolcengineSeedAudioProvider } from "./volcengine-seed-audio-provider.js";
import { VolcengineSeedAudioSettingsStore } from "./volcengine-seed-audio-settings.js";
import { AUDIO_OUTPUT_FORMATS, AUDIO_SAMPLE_RATES, AUDIO_VOICE_ID_MAX_LENGTH, AUDIO_VOICE_ID_PATTERN, DOUBAO_SEED_AUDIO_PROVIDER_NAME, DOUBAO_SPEECH_PROVIDER_NAME, availableAudioOperations, type AudioOperation } from "../shared/audio.js";
import { isSeedanceProviderId, SEEDANCE_PROVIDER_IDS, SEEDANCE_PROVIDERS } from "./seedance-models.js";
import { SeedanceSettingsStore } from "./seedance-settings.js";
import { isMinimaxProviderId, MINIMAX_PROVIDER_IDS, MINIMAX_PROVIDERS } from "./minimax-models.js";
import { MinimaxSettingsStore } from "./minimax-settings.js";
import { BundledPluginAdapter, LocalPluginAdapter, PluginCatalogService, pluginSummary } from "./plugin-catalog.js";
import { BundledPluginStore } from "./bundled-plugins.js";
import { LocalPluginError, LocalPluginStore } from "./local-plugins.js";
import { inspectPluginSource, installPlugin } from "./plugin-installer.js";
import { InvalidPluginSettingsError, PluginSettingsStore } from "./plugin-settings.js";
import { PreinstalledPluginManager } from "./preinstalled-plugins.js";
import { registerPluginPortabilityRoutes } from "./plugin-portability.js";
import { PluginSkillContentError, readPluginSkillContent, resolvePluginSkillFile, resolvePluginSkills } from "./plugin-runtime.js";
import { LegacyMcpConfiguration } from "./legacy-mcp.js";
import { hasPluginMentionToken, pluginMentionToken, type InstallPluginRequest, type PluginSettings, type PluginSummary, type PluginDetail } from "../shared/plugins.js";
import { getWorkspaceMedia, listWorkspaceFiles, locateWorkspaceEntry, readWorkspaceFile, validateWorkspaceFile, workspaceMediaInfo, WorkspaceError } from "./workspace.js";
import { listWorkspaceGitChanges, readWorkspaceGitFile } from "./workspace-git.js";
import { AssetLibrary, AssetLibraryError } from "./asset-library.js";
import { AgentAttachmentError, AgentAttachmentStore, MAX_AGENT_ATTACHMENT_BYTES, MAX_AGENT_ATTACHMENTS_PER_TURN } from "./agent-attachments.js";
import type { GameRuntimeAdapter } from "../shared/playtest.js";
import type { UpdateWebSearchSettings } from "../shared/web-search.js";
import { WebSearchSettingsStore } from "./web-search-settings.js";
import { WebSearchService } from "./web-search.js";
import { buildPlayableNodePreview, buildPlayableProject, PlayablePreviewNodeNotFoundError, validatePlayableProject } from "./playable-project.js";
import {
  createNodeCodebase,
  createPlayableStarterCodebase,
  NodeCodebaseConflictError,
  NodeCodebaseError,
  openNodeCodebaseDetail,
  readButtonAppearanceSources,
  writeNodeCodebase,
} from "./playable-codebase.js";
import type { NodeCodebaseUpdate } from "../shared/playable-codebase.js";
import {
  assignPlayableStoryTreeVideos,
  addPlayableNode,
  syncPlayableStoryTree,
  type AddPlayableNodeRequest,
} from "./playable-add-node.js";
import {
  PlayableStoryTreeConflictError,
  changePlayableStoryTree,
  readPlayableStoryTree,
  writePlayableStoryTree,
} from "./playable-story-tree-store.js";
import {
  findNewPlayableScreenplayDuplicates,
  isPlayableStoryTree,
  playableStoryTreeSections,
  type PlayableScreenplayDraftMode,
  type PlayableStoryTree,
} from "../shared/playable-story-tree.js";
import { createPlayableStoryTreeWordDocument } from "./playable-story-tree-export.js";
import { screenplayContinuationContext } from "./generated-screenplay.js";
import {
  PLAYABLE_SCREENPLAY_TRANSLATION_MAX_SOURCE_BYTES,
  isPlayableScreenplayTranslationDirection,
} from "../shared/playable-screenplay-translation.js";
import {
  SCREENPLAY_CONTINUATION_REQUEST,
  type PlayableStoryCreationResult,
  type PlayableStoryCreationSource,
} from "../shared/playable-story-generation.js";
import {
  readSavedPlayableStoryMaterials,
  savePlayableStoryBible,
  savePlayableStorySourceNovel,
} from "./playable-story-material-store.js";
import { PLAYABLE_PRESETS } from "./playable-presets.js";
import {
  listPlayableThumbnails,
  PlayableThumbnailError,
  readGraphNodeIds,
  readPlayableCover,
  readPlayableThumbnail,
  writePlayableThumbnail,
} from "./playable-thumbnails.js";

export interface AppOptions {
  tenantMedia?: import("./tenant-media.js").TenantVideoStore;
  dataDirectory?: string;
  piAgentDirectory?: string;
  logger?: boolean;
  accessToken?: string;
  allowedOrigins?: string[];
  /** Enabled by the development entry point only when product auth is unconfigured. */
  localDebug?: boolean;
  createSession?: SessionFactory;
  generateProjectName?: ProjectNameGenerator;
  imageGenerator?: ImageGenerator;
  imageFetch?: typeof fetch;
  videoGenerator?: VideoGenerator;
  videoFetch?: typeof fetch;
  audioGenerator?: AudioGenerator;
  audioFetch?: typeof fetch;
  modelDiscoveryFetch?: typeof fetch;
  personalModel?: AgentModelRef;
  createModelRuntime?: () => Promise<ModelRuntime>;
  bundledPluginsDirectory?: string;
  preinstalledPluginsDirectory?: string;
  interactiveStoryPlayerDirectory?: string;
  windowsWorkbenchDirectory?: string;
  playtestDriver?: GameRuntimeAdapter;
  webSearchFetch?: typeof fetch;
  networkSettings?: NetworkSettingsService;
}

const createProjectSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    properties: {
      name: { type: "string", maxLength: 200 },
      type: { type: "string", enum: [...PROJECT_TYPE_IDS, ...LEGACY_PROJECT_TYPE_IDS] },
      viewport: {
        type: "object",
        additionalProperties: false,
        required: ["width", "height"],
        properties: {
          width: { type: "integer", minimum: 320, maximum: 4096 },
          height: { type: "integer", minimum: 320, maximum: 4096 },
        },
      },
      workspacePath: { type: "string", minLength: 1, maxLength: 4096 },
    },
  },
} as const;

const renameProjectSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: ["name"],
    properties: { name: { type: "string", minLength: 1, maxLength: 200 } },
  },
} as const;

const startupDirectorySchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: ["startupDirectory"],
    properties: { startupDirectory: { type: "string", minLength: 1, maxLength: 1_000 } },
  },
} as const;

const runSettingsSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: ["startupDirectory", "startupScript", "previewPath", "previewViewport"],
    properties: {
      startupDirectory: { type: "string", minLength: 1, maxLength: 1_000 },
      startupScript: { type: "string", minLength: 1, maxLength: 200 },
      packageManager: { enum: ["npm", "pnpm", "yarn", "bun"] },
      previewPath: { type: "string", maxLength: 1_000 },
      previewViewport: { enum: ["fit", "tablet", "mobile"] },
      webPreviewEnabled: { type: "boolean" },
      previewAutoStart: { type: "boolean" },
      previewMode: { enum: ["auto", "script", "static", "command"] },
      previewCommand: { type: "string", maxLength: 2_000 },
      previewArguments: { type: "array", maxItems: 20, items: { type: "string", maxLength: 500 } },
      previewPort: { type: "integer", minimum: 1024, maximum: 65535 },
      previewIdleMinutes: { type: "integer", minimum: 0, maximum: 60 },
    },
  },
} as const;

const assetPathQuerySchema = {
  type: "object",
  additionalProperties: false,
  required: ["path"],
  properties: { path: { type: "string", minLength: 1, maxLength: 1_000 } },
} as const;

const renameAssetSchema = {
  querystring: assetPathQuerySchema,
  body: {
    type: "object",
    additionalProperties: false,
    required: ["name"],
    properties: { name: { type: "string", minLength: 1, maxLength: 200 } },
  },
} as const;

const nullableSecretSchema = { anyOf: [{ type: "string", maxLength: 10_000 }, { type: "null" }] } as const;
const webSearchSettingsSchema = {
  body: {
    type: "object", additionalProperties: false, required: ["enabled", "provider", "fallback"],
    properties: {
      enabled: { type: "boolean" }, provider: { enum: ["auto", "exa", "parallel", "custom"] }, fallback: { type: "boolean" },
      exaApiKey: nullableSecretSchema, parallelApiKey: nullableSecretSchema,
      custom: {
        type: "object", additionalProperties: false, required: ["name", "endpoint", "toolName"],
        properties: {
          name: { type: "string", minLength: 1, maxLength: 100 }, endpoint: { type: "string", minLength: 1, maxLength: 2_000 },
          toolName: { type: "string", minLength: 1, maxLength: 200 }, apiKey: nullableSecretSchema,
        },
      },
    },
  },
} as const;
const promptSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: ["prompt"],
    properties: {
      prompt: { type: "string" },
      replyLanguage: { enum: ["zh-CN", "en"] },
      mode: { enum: ["normal", "planning"] },
      mentions: {
        type: "array",
        maxItems: 20,
        items: {
          type: "object",
          additionalProperties: false,
          required: ["name", "displayName", "marketplaceId"],
          properties: {
            name: { type: "string", minLength: 1, maxLength: 200 },
            displayName: { type: "string", minLength: 1, maxLength: 200 },
            marketplaceId: { type: "string", minLength: 1, maxLength: 200 },
          },
        },
      },
      references: {
        type: "array",
        maxItems: 20,
        items: {
          type: "object",
          additionalProperties: false,
          required: ["type", "path"],
          properties: {
            type: { const: "workspace-file" },
            path: { type: "string", minLength: 1, maxLength: 1_000 },
          },
        },
      },
      contexts: {
        type: "array",
        maxItems: 12,
        items: {
          type: "object",
          additionalProperties: false,
          required: ["kind", "label", "text"],
          properties: {
            kind: { enum: ["playable-node", "playable-element", "playable-drawing", "playable-asset", "playable-moment", "design-document", "canvas-board"] },
            label: { type: "string", minLength: 1, maxLength: 200 },
            text: { type: "string", minLength: 1, maxLength: 16_000 },
          },
        },
      },
      images: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["mediaType", "data"],
          properties: {
            mediaType: { enum: ["image/png", "image/jpeg", "image/webp", "image/gif"] },
            data: { type: "string", minLength: 1 },
            name: { type: "string", minLength: 1, maxLength: 255 },
          },
        },
      },
      attachments: {
        type: "array",
        maxItems: MAX_AGENT_ATTACHMENTS_PER_TURN,
        items: {
          type: "object",
          additionalProperties: false,
          required: ["id", "batchId"],
          properties: {
            id: { type: "string", pattern: "^[a-fA-F0-9-]{36}$" },
            batchId: { type: "string", pattern: "^[a-fA-F0-9-]{36}$" },
          },
        },
      },
    },
  },
} as const;

const reviseLastPromptSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: ["prompt"],
    properties: { prompt: { type: "string", minLength: 1 } },
  },
} as const;

const AGENT_RUNTIME_BRIDGE_PATH = "/agent-runtime-bridge/mcp";

const answerApprovalSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: ["decision"],
    properties: { decision: { enum: ["allow", "allow-session", "deny"] } },
  },
} as const;

const updateAgentRuntimeSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    minProperties: 1,
    properties: {
      enabled: { type: "boolean" },
      isolateUserConfig: { type: "boolean" },
      permissionMode: { enum: ["standard", "full"] },
      binaryPath: { type: "string", maxLength: 4_096 },
    },
  },
} as const;

const answerQuestionnaireSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: ["requestId"],
    properties: {
      requestId: { type: "string", minLength: 1 },
      cancelled: { type: "boolean" },
      answers: {
        type: "array",
        maxItems: 3,
        items: {
          type: "object",
          additionalProperties: false,
          required: ["questionId", "value"],
          properties: {
            questionId: { type: "string", minLength: 1, maxLength: 80 },
            value: { type: "string", minLength: 1, maxLength: 2_000 },
          },
        },
      },
    },
  },
} as const;

const renameConversationSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: ["title"],
    properties: { title: { type: "string", minLength: 1, maxLength: 80 } },
  },
} as const;

const modelRefSchema = {
  type: "object",
  additionalProperties: false,
  required: ["provider", "id"],
  properties: {
    provider: { type: "string", minLength: 1, maxLength: 100 },
    id: { type: "string", minLength: 1, maxLength: 200 },
  },
} as const;

const setConversationModelSchema = { body: modelRefSchema } as const;
const setConversationReasoningSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: ["level"],
    properties: { level: { type: "string", minLength: 1, maxLength: 100 } },
  },
} as const;
const MAX_PROJECT_COVER_BYTES = 5 * 1024 * 1024;
const LIBRARY_UPLOAD_MEDIA_TYPES = new Set<LibraryUploadMediaType>([
  "image/png", "image/jpeg", "image/svg+xml", "image/webp", "image/gif", "image/avif",
  "video/mp4", "video/quicktime", "video/webm",
  "audio/mp4", "audio/ogg", "audio/mpeg", "audio/wav",
  "model/gltf-binary",
]);

const toolRunSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    minProperties: 1,
    properties: {
      prompt: { type: "string", minLength: 1, maxLength: 32_000 },
      text: { type: "string", minLength: 1, maxLength: 10_000 },
      imageModel: modelRefSchema,
      model: modelRefSchema,
      size: { type: "string", enum: [...IMAGE_SIZES] },
      resolution: { type: "string", enum: [...new Set([...IMAGE_RESOLUTIONS, ...VIDEO_RESOLUTIONS])] },
      aspectRatio: { type: "string", enum: [...new Set([...IMAGE_ASPECT_RATIOS, ...VIDEO_ASPECT_RATIOS])] },
      outputs: { type: "integer", enum: [...IMAGE_OUTPUT_COUNTS] },
      duration: { type: "integer", minimum: 1, maximum: 60 },
      durationSeconds: { type: "number", minimum: 0.1, maximum: 600 },
      voiceId: { type: "string", minLength: 1, maxLength: AUDIO_VOICE_ID_MAX_LENGTH, pattern: AUDIO_VOICE_ID_PATTERN },
      language: { type: "string", minLength: 1, maxLength: 40 },
      style: { type: "string", minLength: 1, maxLength: 2_000 },
      speed: { type: "number", minimum: -50, maximum: 100 },
      loop: { type: "boolean" },
      instrumental: { type: "boolean" },
      lyrics: { type: "string", maxLength: 20_000 },
      negativePrompt: { type: "string", maxLength: 4_000 },
      referenceAssetId: { type: "string", minLength: 1, maxLength: 100 },
      output: {
        type: "object",
        additionalProperties: false,
        properties: {
          format: { enum: [...AUDIO_OUTPUT_FORMATS], description: "Must be supported by the selected model; Doubao Speech supports mp3 only." },
          sampleRate: { type: "integer", enum: [...AUDIO_SAMPLE_RATES] },
          channels: { type: "integer", enum: [1, 2] },
        },
      },
      referenceMode: { enum: ["frame", "reference"] },
      title: { type: "string", minLength: 1, maxLength: 80 },
      projectId: { type: "string", minLength: 1, maxLength: 200 },
      nodeId: { type: "string", minLength: 1, maxLength: 200 },
      assetId: { type: "string", minLength: 1, maxLength: 100 },
      image: {
        type: "object",
        additionalProperties: false,
        required: ["mediaType", "data"],
        properties: {
          mediaType: { enum: ["image/png", "image/jpeg", "image/webp"] },
          data: { type: "string", minLength: 1 },
        },
      },
      images: {
        type: "array",
        maxItems: IMAGE_MAX_REFERENCE_IMAGES,
        items: {
          type: "object",
          additionalProperties: false,
          required: ["mediaType", "data"],
          properties: {
            mediaType: { enum: ["image/png", "image/jpeg", "image/webp"] },
            data: { type: "string", minLength: 1 },
          },
        },
      },
      references: {
        type: "array",
        maxItems: 30,
        items: {
          type: "object",
          additionalProperties: false,
          required: ["type", "assetId"],
          properties: {
            type: { enum: ["image", "video", "audio"] },
            assetId: { type: "string", minLength: 1, maxLength: 100 },
          },
        },
      },
    },
  },
} as const;

const modelAuthLoginSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: ["method"],
    properties: { method: { enum: ["api_key", "oauth"] } },
  },
} as const;

const modelAuthResponseSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: ["promptId", "value"],
    properties: {
      promptId: { type: "string", minLength: 1, maxLength: 100 },
      value: { type: "string", maxLength: 100_000 },
    },
  },
} as const;

const modelEndpointSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: ["baseUrl"],
    properties: { baseUrl: { type: "string", minLength: 1, maxLength: 2_000 } },
  },
} as const;

const apiKeySettingsSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: ["apiKey"],
    properties: { apiKey: { type: "string", minLength: 1, maxLength: 10_000 } },
  },
} as const;

const TOOL_RUN_BODY_LIMIT = 25 * 1024 * 1024;

class PlayableStoryCreationFailure extends Error {
  constructor(message: string, readonly statusCode: 409 | 502) {
    super(message);
    this.name = "PlayableStoryCreationFailure";
  }
}

/** The Player build's sandbox page and its script, by the URL the daemon serves each at. */
const PLAYABLE_SANDBOX_FILES = new Map([
  ["/playable-sandbox/playable-sandbox.html", "playable-sandbox.html"],
  ["/playable-sandbox/assets/playable-sandbox.js", "assets/playable-sandbox.js"],
]);

export function createApp(options: AppOptions = {}) {
  const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
  const dataDirectory = options.dataDirectory ?? path.join(repositoryRoot, ".data");
  const piAgentDirectory = options.piAgentDirectory ?? process.env.PI_CODING_AGENT_DIR ?? path.join(dataDirectory, "pi-agent");
  const conversationImages = new ConversationImageStore(path.join(dataDirectory, "cache", "conversation-images"));
  const events = new RuntimeEventBus(1_000, (event) => conversationImages.event(event));
  const library = new AssetLibrary(dataDirectory, options.tenantMedia);
  const projects = new ProjectManager(dataDirectory, library);
  const attachments = new AgentAttachmentStore();
  const conversations = new ConversationManager(conversationImages);
  const agentPlaytests = new Map<string, OwnedPlaytestDriver>();
  const playerDirectory = options.interactiveStoryPlayerDirectory ?? path.join(repositoryRoot, "dist", "player");
  const windowsLauncherDirectories = options.windowsWorkbenchDirectory ? [options.windowsWorkbenchDirectory] : undefined;
  const artifacts = new ArtifactBuilder(library, playerDirectory, dataDirectory);
  const cleanupError = (err: unknown) => app.log.warn({ err }, "Could not remove story export");
  const storyDownloads = new StoryDownloads(cleanupError);
  const playableDrafts = new PlayableDraftServer((project) => artifacts.preparePlayableDraft(project));
  const previews = new PreviewManager(events);
  const checkpoints = new CheckpointStore();
  const projectWrites = new ProjectWrites();
  const webSearchSettings = new WebSearchSettingsStore(dataDirectory);
  const onboarding = new OnboardingStore(dataDirectory);
  const networkSettings = options.networkSettings ?? new NetworkSettingsService(dataDirectory);
  const seedanceSettings = new SeedanceSettingsStore(dataDirectory);
  const minimaxSettings = new MinimaxSettingsStore(dataDirectory);
  const volcengineTtsSettings = new VolcengineTtsSettingsStore(dataDirectory);
  const volcengineSeedAudioSettings = new VolcengineSeedAudioSettingsStore(dataDirectory);
  const providerModelSettings = new ProviderModelSettingsStore(dataDirectory, piAgentDirectory);
  // Coding agents reach puteng game's tools over loopback only when they cannot take them over their own pipe.
  const agentRuntimes = new AgentRuntimeService(dataDirectory, () => {
    const address = app.server.address();
    return address && typeof address === "object" ? `http://127.0.0.1:${address.port}` : undefined;
  });
  /** Whether a model's provider is on: a Pi provider in Providers & Models, or a coding agent turned on there. */
  const modelProviderEnabled = (provider: string) => isAgentRuntimeId(provider) ? agentRuntimes.settings.get(provider).enabled : providerEnabled(provider);
  const webSearch = new WebSearchService(webSearchSettings, options.webSearchFetch);
  const openAIEndpoint = new ModelEndpointSettingsStore(
    dataDirectory,
    "openai-endpoint.json",
    "https://api.openai.com/v1",
    "OpenAI",
  );
  // The custom Base URL is for OpenAI API keys only. A ChatGPT sign-in token must go to OpenAI
  // itself, never through a proxy, so the override is dropped while that credential is stored.
  let openAIEndpointRegistered = false;
  const syncOpenAIEndpoint = async (runtime: ModelRuntime) => {
    const baseUrl = openAIEndpoint.override();
    const signedIn = baseUrl
      ? (await runtime.listCredentials()).some((credential) => credential.providerId === "openai" && credential.type === "oauth")
      : false;
    if (baseUrl && !signedIn) {
      runtime.registerProvider("openai", { baseUrl });
      openAIEndpointRegistered = true;
    } else if (openAIEndpointRegistered) {
      runtime.unregisterProvider("openai");
      openAIEndpointRegistered = false;
    }
  };
  let anthropicEndpointRegistered = false;
  const syncAnthropicEndpoint = async (runtime: ModelRuntime) => {
    const signedIn = (await runtime.listCredentials()).some((credential) => credential.providerId === "anthropic" && credential.type === "oauth");
    const configuredBaseUrl = process.env.ANTHROPIC_BASE_URL?.trim();
    if (!configuredBaseUrl || signedIn) {
      if (anthropicEndpointRegistered) {
        runtime.unregisterProvider("anthropic");
        anthropicEndpointRegistered = false;
      }
      return;
    }
    runtime.registerProvider("anthropic", { baseUrl: normalizeEndpoint(configuredBaseUrl) });
    anthropicEndpointRegistered = true;
  };
  let modelRuntimePromise: Promise<ModelRuntime> | undefined;
  const getModelRuntime = () => modelRuntimePromise ??= (async () => {
    const runtime = await (options.createModelRuntime ?? (() => ModelRuntime.create({
      authPath: path.join(piAgentDirectory, "auth.json"),
      modelsPath: path.join(piAgentDirectory, "models.json"),
    })))();
    await syncOpenAIEndpoint(runtime);
    await syncAnthropicEndpoint(runtime);
    return runtime;
  })();
  const resolveModels = (runtime: ModelRuntime, models: RuntimeModel[]) => {
    if (!models.some((model) => model.reasoning && providerModelSettings.isCustom(model.provider))) return models;
    const catalog = customModelCatalog(runtime.getModels());
    return models.map((model) => providerModelSettings.resolveModel(model, catalog));
  };
  const resolveModel = (runtime: ModelRuntime, model: RuntimeModel | undefined) => model ? resolveModels(runtime, [model])[0] : undefined;
  const availableModel = async (provider: string, id: string) => {
    if (!providerEnabled(provider)) return undefined;
    const runtime = await getModelRuntime();
    return resolveModel(runtime, (await runtime.getAvailable(provider)).find((model) => model.id === id));
  };
  const publishConversationRenamed = (conversation: StoredConversation["summary"]) => {
    events.publish(
      conversation.projectId,
      "conversation.renamed",
      { conversation },
      { conversationId: conversation.id },
    );
  };
  const notifyProjectRenamed = (project: ProjectState) => {
    events.publish(project.id, "project.renamed", { project: { ...project } });
  };
  const projectNaming = new ProjectNaming(projects, options.generateProjectName ?? (async (prompt, model, signal) => {
    if (!model) return undefined;
    const selected = await availableModel(model.provider, model.id);
    if (!selected || signal.aborted) return undefined;
    const runtime = await getModelRuntime();
    return generateProjectName(runtime, selected, prompt, signal);
  }), notifyProjectRenamed);
  const openAIImages = new OpenAIImageSettingsStore(dataDirectory);
  const imageConnection = openAIImageConnection(openAIImages, getModelRuntime);
  const modelAuth = new ModelAuthManager(getModelRuntime, {
    // Same ID Pi's own CLI uses, persisted in the agent directory's global settings.
    getDeviceId: () => SettingsManager.create(piAgentDirectory, piAgentDirectory).getOrCreateDeviceId(),
    onCredentialsChanged: async (runtime) => {
      await syncOpenAIEndpoint(runtime);
      await syncAnthropicEndpoint(runtime);
    },
  });
  const providerEnabled = (id: string) => providerModelSettings.isEnabled(id);
  const providerImages = new ProviderImages(getModelRuntime, options.imageFetch, () => seedanceSettings.key("volcengine-ark"), providerEnabled, {
    openAIConnection: () => imageConnection.resolve(),
    customProviders: () => providerModelSettings.customProviderCatalog(),
    migrateLegacyModels: (id, models) => providerModelSettings.migrateLegacyImageModels(id, models, async () => { await (await getModelRuntime()).refresh({ allowNetwork: false, providers: [id] }); }),
    defaultModel: () => providerModelSettings.defaultImageModel(),
  });
  const providerVideos = new ProviderVideos(getModelRuntime, options.videoFetch, (providerId) => seedanceSettings.key(providerId), providerEnabled, {
    customProviders: () => providerModelSettings.customProviderCatalog(), defaultModel: () => providerModelSettings.defaultVideoModel(),
    minimaxApiKey: (providerId) => minimaxSettings.key(providerId),
  });
  const volcengineTtsProvider = new VolcengineTtsProvider(
    () => volcengineTtsSettings.key(),
    options.audioFetch,
    undefined,
    () => providerEnabled("volcengine-tts"),
    () => volcengineTtsSettings.defaultVoiceId(),
  );
  const volcengineSeedAudioProvider = new VolcengineSeedAudioProvider(
    () => volcengineSeedAudioSettings.key(),
    options.audioFetch,
    undefined,
    () => providerEnabled("volcengine-seed-audio"),
  );
  const providerAudio = new ProviderAudio([volcengineTtsProvider, volcengineSeedAudioProvider]);
  const tools = new ToolRunner(
    dataDirectory,
    options.imageGenerator ?? providerImages,
    options.videoGenerator ?? providerVideos,
    library,
    async (toolId, input, projectId) => {
      const project = projectId ? projects.get(projectId) : undefined;
      if (projectId && !project) throw new ToolRunError("Project not found", 404);
      const audioOperation: AudioOperation | undefined = toolId === "generate-speech" ? "speech"
        : toolId === "generate-sound-effect" ? "sound-effect"
          : toolId === "generate-music" ? "music" : undefined;
      if (audioOperation) {
        const explicit = (input as { model?: AgentModelRef }).model;
        const selected = providerAudio.resolveModel(audioOperation, explicit);
        if (!selected) {
          if (options.audioGenerator) return input;
          throw new ToolRunError(`No ${audioOperation === "sound-effect" ? "sound effect" : audioOperation} model is available. Connect an audio provider first.`, 503);
        }
        return { ...input, model: { provider: selected.provider, id: selected.id } };
      }
      const usage = toolId === "generate-image" ? "image" : "video";
      const key = usage === "image" ? "imageModel" : "model";
      const explicit = (input as { imageModel?: AgentModelRef; model?: AgentModelRef })[key];
      const globalDefault = usage === "image" ? providerModelSettings.defaultImageModel()
        : providerModelSettings.defaultVideoModel();
      let selected = explicit ?? project?.mediaModelDefaults?.[usage] ?? globalDefault;
      const videoCatalog = usage === "video" && !options.videoGenerator ? await providerVideos.catalog() : undefined;
      if (!selected) {
        const injected = usage === "image" ? options.imageGenerator : options.videoGenerator;
        if (injected) return input;
        const catalog = videoCatalog ?? await (usage === "image" ? providerImages : providerVideos).catalog();
        const first = catalog.models[0];
        if (first) selected = { provider: first.provider, id: first.id };
      }
      if (!selected) throw new ToolRunError(`No ${usage} model is available. Connect a provider and choose a default model in Providers or Project settings.`, 503);
      const videoModel = videoCatalog?.models.find((model) => model.provider === selected.provider && model.id === selected.id);
      if (videoModel) {
        const videoInput = input as RunVideoToolRequest;
        return { ...videoInput, model: selected,
          duration: videoInput.duration ?? videoModel.durations[0],
          resolution: videoInput.resolution ?? videoModel.resolutions[0],
          aspectRatio: videoInput.aspectRatio ?? videoModel.aspectRatios[0],
        };
      }
      return { ...input, [key]: { ...selected } };
    },
    options.audioGenerator ?? providerAudio,
  );
  const pluginSettings = new PluginSettingsStore(dataDirectory);
  const legacyMcp = new LegacyMcpConfiguration(piAgentDirectory);
  const bundledPlugins = new BundledPluginStore(options.bundledPluginsDirectory ?? path.join(repositoryRoot, "plugins"));
  const preinstalledPlugins = new PreinstalledPluginManager(
    options.preinstalledPluginsDirectory,
    dataDirectory,
  );
  const localPlugins = new LocalPluginStore(dataDirectory);
  const pluginCapabilities = new PluginCapabilities(dataDirectory, piAgentDirectory, [bundledPlugins, localPlugins], localPlugins, pluginSettings);
  const summarizePlugin = (plugin: PluginDetail): PluginSummary => ({
    ...pluginSummary(plugin),
    mcpServerCount: plugin.mcpServers?.length ?? 0,
    configurationStatus: pluginCapabilities.configuration.view(plugin).missing.length ? "needs-configuration" : "ready",
  });
  const plugins = new PluginCatalogService([
    new BundledPluginAdapter(bundledPlugins, summarizePlugin),
    new LocalPluginAdapter(localPlugins, summarizePlugin),
  ], pluginSettings, (plugin) => preinstalledPlugins.decorate(plugin));
  const withPluginCapabilities = async (plugin: Awaited<ReturnType<typeof plugins.read>>) => plugin ? pluginCapabilities.decorate(plugin) : plugin;
  let agents: AgentManager;
  const snapshotWorkspace = (project: ProjectState) => projectWrites.snapshot(project.id, async () => {
    if (!projects.get(project.id)) throw new Error("Project not found");
    if (await checkpoints.unfinished(project)) throw new Error("Recover the interrupted file restore before continuing.");
    await canvasStore.waitForProject(project.id);
    return withCanvasLock(project.workspacePath, () => checkpoints.snapshot(project));
  });
  const createPlayableStoryForProject = async (
    project: ProjectState,
    revision: string,
    source: PlayableStoryCreationSource,
    requestedModel?: AgentModelRef,
    requestedReasoningLevel?: AgentReasoningLevel,
    signal?: AbortSignal,
  ): Promise<PlayableStoryCreationResult> => {
    let savedNovelPath: string | undefined;
    try {
      signal?.throwIfAborted();
      const current = await readPlayableStoryTree(project.workspacePath);
      if (current.revision !== revision) {
        throw new PlayableStoryCreationFailure(
          "The story tree changed. Reload it before creating a new story.",
          409,
        );
      }
      if (current.tree && playableStoryTreeSections(current.tree).length) {
        throw new PlayableStoryCreationFailure(
          "This project already has story scenes. Create a new project to generate another story without replacing them.",
          409,
        );
      }
      const runtime = await getModelRuntime();
      const settings = SettingsManager.create(project.workspacePath, piAgentDirectory);
      const provider = settings.getDefaultProvider();
      const id = settings.getDefaultModel();
      const selected = requestedModel ?? options.personalModel ?? (provider && id ? { provider, id } : undefined);
      if (!selected) {
        throw new PlayableStoryCreationFailure(
          "No language model is configured",
          409,
        );
      }
      if (!providerEnabled(selected.provider)) {
        throw new PlayableStoryCreationFailure(
          "The selected provider is disabled. Enable it in Settings to continue.",
          409,
        );
      }
      const model = resolveModel(runtime, runtime.getModel(selected.provider, selected.id));
      if (!model || !runtime.hasConfiguredAuth(selected.provider)) {
        throw new PlayableStoryCreationFailure(
          "The selected language model is not available",
          409,
        );
      }
      const reasoning = effectiveReasoningLevel(
        model,
        requestedReasoningLevel,
        defaultReasoningLevel(project.workspacePath, piAgentDirectory),
      );
      signal?.throwIfAborted();
      const sourceFileName = "AI创作小说.txt";
      const novelDraft = await generatePlayableStoryNovel(
        runtime,
        model,
        source.instruction,
        reasoning,
        signal,
      );
      signal?.throwIfAborted();
      const savedSource = await savePlayableStorySourceNovel(
        project.workspacePath,
        novelDraft.text,
      );
      savedNovelPath = savedSource.novelPath;
      const adapted = await adaptPlayableNovel(
        runtime,
        model,
        novelDraft.text,
        sourceFileName,
        reasoning,
        source.instruction,
        novelDraft,
        signal,
      );
      signal?.throwIfAborted();
      const storyBiblePath = await savePlayableStoryBible(
        project.workspacePath,
        savedSource.id,
        {
          sourceFileName,
          outline: adapted.materials.outline,
          characters: adapted.materials.characters,
        },
      );
      signal?.throwIfAborted();
      const latest = await readPlayableStoryTree(project.workspacePath);
      signal?.throwIfAborted();
      if (latest.revision !== current.revision) {
        throw new PlayableStoryCreationFailure(
          `The story tree changed during generation. The generated story source was saved to ${savedSource.novelPath}; retry from a new project to avoid overwriting changes.`,
          409,
        );
      }
      const savedTree = await writePlayableStoryTree(
        project.workspacePath,
        adapted.tree,
        current.revision,
      );
      await projects.touch(project.id).catch(() => {});
      return {
        tree: savedTree.tree!,
        revision: savedTree.revision,
        creationId: savedSource.id,
        materials: adapted.materials,
        savedFiles: {
          novel: savedSource.novelPath,
          storyBible: storyBiblePath,
        },
      };
    } catch (cause) {
      if (cause instanceof PlayableStoryCreationFailure) throw cause;
      const detail = cause instanceof Error ? cause.message : String(cause);
      const message = savedNovelPath
        ? `${detail} The generated story source was saved to ${savedNovelPath}.`
        : detail;
      throw new PlayableStoryCreationFailure(
        message,
        cause instanceof PlayableStoryTreeConflictError ? 409 : 502,
      );
    }
  };
  /** puteng game's own tools for a conversation, the same for Pi and for a coding agent. */
  const projectAgentTools = (project: ProjectState, conversation: StoredConversation) => {
    const playtestKey = `${project.id}:${conversation.summary.id}`;
    let playtest = agentPlaytests.get(playtestKey);
    if (!playtest && options.playtestDriver) {
      playtest = new OwnedPlaytestDriver(options.playtestDriver);
      agentPlaytests.set(playtestKey, playtest);
    }
    return createAgentTools(
      project,
      tools,
      projects,
      (toolCallId, input, signal) => agents.askQuestionnaire(project.id, conversation.summary.id, toolCallId, input, signal),
      async (sourcePath) => {
        const installed = await localPlugins.install(sourcePath);
        invalidatePluginSessions();
        return await plugins.read(installed.id) ?? installed;
      },
      playtest ? {
        driver: playtest,
        resolveOpenTarget: async () => ({
          runtime: "web",
          url: project.type === "interactive-story"
            ? await playableDrafts.open(project)
            : previewPageUrl(await previews.ensureStarted(project, false), "playtest"),
        }),
      } : undefined,
      webSearch.enabled() ? (input, signal) => webSearch.search(conversation.summary.id, input, signal) : undefined,
      canvasStore,
      async (brief, signal) => {
        const [current, selectedModel, reasoningLevel] = await Promise.all([
          readPlayableStoryTree(project.workspacePath),
          conversations.model(project, conversation),
          conversations.reasoningLevel(project, conversation),
        ]);
        const model = selectedModel && !isAgentRuntimeId(selectedModel.provider)
          ? selectedModel
          : undefined;
        return createPlayableStoryForProject(
          project,
          current.revision,
          { kind: "brief", instruction: brief },
          model,
          reasoningLevel,
          signal,
        );
      },
      () => {
        const items = agents.activeItems(project.id, conversation.summary.id);
        const prompt = items.find((item) => item.type === "userMessage")?.text ?? "";
        const answers = items.flatMap((item) => item.type === "userInputRequest"
          ? item.answers?.map((answer) => answer.label) ?? [] : []);
        return { prompt, answers };
      },
    );
  };
  /** A conversation run by a coding agent CLI, kept in the same session file and checkpoints as Pi's. */
  const createNativeSession = async (project: ProjectState, conversation: StoredConversation, runtime: AgentRuntimeId, modelId: string) => {
    const resolvePlugins = () => resolvePluginSkills([bundledPlugins, localPlugins], pluginSettings, project.type);
    const [pluginSkills, ownSkills, catalog, effectiveMcp, reasoningLevel] = await Promise.all([
      resolvePlugins(),
      skillFolders(path.join(piAgentDirectory, "skills")),
      loadPiSkills(project.workspacePath, piAgentDirectory, resolvePlugins).catch(() => []),
      pluginCapabilities.effective(project.type),
      conversations.nativeReasoningLevel(project, conversation, { provider: runtime, id: modelId }),
    ]);
    const model = await agentRuntimes.model(runtime, modelId);
    const effort = nativeEffort(model, reasoningLevel);
    return agentRuntimes.createSession({
      runtime,
      model: modelId,
      ...(effort ? { reasoningLevel: effort } : {}),
      ...(model?.contextWindow ? { contextWindow: model.contextWindow } : {}),
      workspacePath: project.workspacePath,
      sessionManager: conversations.open(project, conversation),
      tools: projectAgentTools(project, conversation),
      pluginMcp: { config: effectiveMcp, host: pluginCapabilities.host, agentDir: piAgentDirectory },
      skillDirectories: [...pluginSkills.map((skill) => skill.path), ...ownSkills],
      instructions: appendSystemPromptForProject(project).join("\n\n"),
      policy: {
        workspacePath: project.workspacePath,
        neverTouch: neverTouchPaths(dataDirectory, projects.list().filter((other) => other.id !== project.id).map((other) => other.workspacePath)),
      },
      snapshotBeforeMessage: () => snapshotWorkspace(project),
      turnNotice: () => readWorkspaceNotice(project),
      requestApproval: (details, toolCallId, signal) => agents.askApproval(project.id, conversation.summary.id, toolCallId, details, signal),
      skills: () => catalog,
    });
  };
  agents = new AgentManager(events, {
    errorDiagnostics: () => {
      const route = networkSettings.get().active;
      return { network: { source: route.source, ...(route.httpsProxy ? { proxyUrl: route.httpsProxy } : {}) } };
    },
    onRunFailed: (error, scope) => app.log.warn({ agentError: error, ...scope }, "Agent model request failed"),
    ...(options.createSession ? {} : {
      loadSkills: (project) => loadPiSkills(
        project.workspacePath,
        piAgentDirectory,
        () => resolvePluginSkills([bundledPlugins, localPlugins], pluginSettings, project.type),
      ),
    }),
    createSession: options.createSession ?? (async (project, conversation) => {
      const selected = await conversations.model(project, conversation);
      if (!selected) throw new Error("Select an available model before sending a prompt.");
      if (isAgentRuntimeId(selected.provider)) return createNativeSession(project, conversation, selected.provider, selected.id);
      const modelRuntime = await getModelRuntime();
      if (!providerEnabled(selected.provider)) throw new Error(`Provider ${selected.provider} is disabled. Enable it in Settings to continue.`);
      const model = resolveModel(modelRuntime, modelRuntime.getModel(selected.provider, selected.id));
      if (!model || !modelRuntime.hasConfiguredAuth(selected.provider)) {
        throw new Error(`The selected model ${selected.provider}/${selected.id} is not available`);
      }
      const effectiveMcp = await pluginCapabilities.effective(project.type);
      return createPiSession(
        project,
        conversations.open(project, conversation),
        projectAgentTools(project, conversation),
        modelRuntime,
        model,
        piAgentDirectory,
        () => resolvePluginSkills([bundledPlugins, localPlugins], pluginSettings, project.type),
        Object.keys(effectiveMcp.mcpServers).length ? { factory: await pluginCapabilities.host.extension(effectiveMcp), host: pluginCapabilities.host } : undefined,
        (provider) => providerModelSettings.responsesTransport(provider),
        () => snapshotWorkspace(project),
      );
    }),
    activeToolNames: (project, mode, session) => {
      const registered = session.getAllTools?.().map((tool) => tool.name) ?? [];
      const audioOperations = availableAudioOperations(providerAudio.catalog().models);
      const enabledTools = TOOL_IDS.filter((toolId) => toolId === "generate-speech" ? audioOperations.has("speech")
        : toolId === "generate-sound-effect" ? audioOperations.has("sound-effect")
          : toolId === "generate-music" ? audioOperations.has("music") : true);
      return projectPiToolNames(mode, enabledTools, registered, webSearch.enabled());
    },
    onRunFinished: async (project, conversationId) => {
      await agentPlaytests.get(`${project.id}:${conversationId}`)?.cleanup();
    },
    checkpoints: {
      snapshot: snapshotWorkspace,
      changed: (project, from, to) => checkpoints.summarize(project, from, to),
    },
    onRunCompleted: (project) => {
      void previews.automatic(project, true).catch(() => {});
    },
  });
  const invalidatePluginSessions = () => {
    for (const project of projects.list()) agents.invalidateProjectSessions(project.id);
  };
  const app = Fastify({
    logger: options.logger ?? false,
    ajv: { customOptions: { coerceTypes: false } },
  });
  projectWrites.install(app);
  const canvasStore = registerCanvasRoutes(app, { projects, library, tools });
  registerPluginCapabilityRoutes(app, { capabilities: pluginCapabilities, plugins, invalidate: invalidatePluginSessions });
  const pluginSetup = new PluginSetupManager(dataDirectory, piAgentDirectory, pluginCapabilities, plugins, localPlugins, invalidatePluginSessions, async ref => {
    const runtime = await getModelRuntime();
    const model = await availableModel(ref.provider, ref.id);
    if (!model) throw new Error("Select an available model in Providers & Models");
    return { runtime, model };
  });
  registerPluginSetupRoutes(app, pluginSetup);
  registerPluginIconRoutes(app, [bundledPlugins, localPlugins]);
  registerPluginPortabilityRoutes(app, { local: localPlugins, plugins, capabilities: pluginCapabilities, settings: pluginSettings, invalidate: invalidatePluginSessions });

  app.addContentTypeParser("image/webp", { parseAs: "buffer", bodyLimit: MAX_PROJECT_COVER_BYTES }, (_request, body, done) => {
    done(null, body);
  });
  app.addContentTypeParser("application/octet-stream", { parseAs: "buffer", bodyLimit: Number.MAX_SAFE_INTEGER }, (_request, body, done) => {
    done(null, body);
  });
  app.addContentTypeParser("application/vnd.ohmygame.attachment", { bodyLimit: MAX_AGENT_ATTACHMENT_BYTES }, (_request, payload, done) => {
    done(null, payload);
  });

  // Damaged or newer image settings fall back to the default connection instead of blocking startup.
  const loadOpenAIImages = () => openAIImages.load().catch((err) => app.log.warn({ err }, "Could not load OpenAI image settings"));
  app.addHook("onReady", async () => {
    await networkSettings.load();
    // Runs before any model lookup so saved Azure sign-ins resolve under Pi's current provider ID.
    await migrateAzureProviderId(piAgentDirectory, dataDirectory).catch((err) => app.log.warn({ err }, "Could not migrate Azure provider settings"));
    // A damaged welcome preference must not prevent projects from opening.
    await onboarding.load().catch((err) => app.log.warn({ err }, "Could not load onboarding state"));
    await Promise.all([library.load(), projects.load((projectDirectory, cause) => {
      app.log.warn({ err: cause, projectDirectory }, "Could not load project; skipped during startup");
    }), tools.load(), pluginSettings.load(), pluginCapabilities.configuration.load(), bundledPlugins.load(), preinstalledPlugins.load(), webSearchSettings.load(), openAIEndpoint.load(), loadOpenAIImages(), seedanceSettings.load(), minimaxSettings.load(), volcengineTtsSettings.load(), volcengineSeedAudioSettings.load(), providerModelSettings.load(), agentRuntimes.load().catch((err) => app.log.warn({ err }, "Could not load coding agent settings"))]);
    await Promise.all(projects.list().map(async (project) => { projectWrites.initialize(project.id, await readWorkspaceVersion(project)); }));
    for (const error of await preinstalledPlugins.seed(localPlugins)) app.log.warn(error);
    await localPlugins.list();
    await pluginCapabilities.migrate(legacyMcp);
  });

  const allowedOrigins = new Set(options.allowedOrigins ?? []);
  app.addHook("onRequest", async (request, reply) => {
    const origin = request.headers.origin;
    if (origin && allowedOrigins.has(origin)) {
      reply.header("access-control-allow-origin", origin);
      reply.header("access-control-allow-headers", "authorization, content-type, last-event-id, x-workspace-version");
      reply.header("access-control-expose-headers", "x-workspace-version");
      reply.header("access-control-allow-methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
      reply.header("vary", "Origin");
    }
    if (request.method === "OPTIONS") return reply.code(204).send();
    if (!options.accessToken || (request.method === "GET" && PLAYABLE_SANDBOX_FILES.has(request.url))) return;
    // A coding agent's tool calls carry their session's own token, never the app's; the route checks it.
    if (request.url === AGENT_RUNTIME_BRIDGE_PATH) return;
    if (!matchesBearerToken(request.headers.authorization, options.accessToken)) {
      return reply.code(401).send({ error: "Unauthorized" });
    }
  });

  app.get("/health", async () => ({ status: "ok" }));

  registerCheckpointRoutes(app, {
    store: checkpoints,
    snapshot: snapshotWorkspace, writes: projectWrites, projects, conversations, agents, previews, events,
    busy: (id) => canvasStore.isProjectBusy(id) || tools.jobs().some((job) => job.context?.projectId === id && job.status === "running"),
  });

  // Serve the public Player build here so sandboxed frames stay on the local origin.
  for (const [url, file] of PLAYABLE_SANDBOX_FILES) {
    app.get(url, async (_request, reply) => reply
      .type(file.endsWith(".html") ? "text/html; charset=utf-8" : "text/javascript; charset=utf-8")
      .header("cache-control", "no-cache")
      .send(await readFile(path.join(playerDirectory, file))));
  }

  const networkSettingsSchema = {
    body: {
      type: "object", additionalProperties: false, required: ["mode", "proxyUrl", "noProxy"],
      properties: {
        mode: { type: "string", enum: ["auto", "manual", "direct"] },
        proxyUrl: { type: "string", maxLength: 2_000 },
        noProxy: { type: "string", maxLength: 4_000 },
      },
    },
  };
  app.get("/settings/network", async () => networkSettings.get());
  app.put<{ Body: NetworkSettings }>("/settings/network", { schema: networkSettingsSchema }, async (request, reply) => {
    try { return await networkSettings.update(request.body); }
    catch (cause) { return reply.code(400).send({ error: cause instanceof Error ? cause.message : String(cause) }); }
  });
  app.post<{ Body: NetworkSettings }>("/settings/network/test", { schema: networkSettingsSchema }, async (request, reply) => {
    try { return await networkSettings.test(request.body); }
    catch (cause) { return reply.code(400).send({ error: cause instanceof Error ? cause.message : String(cause) }); }
  });

  app.get("/settings/web-search", async () => webSearchSettings.get());

  app.put<{ Body: UpdateWebSearchSettings }>("/settings/web-search", { schema: webSearchSettingsSchema }, async (request, reply) => {
    try {
      const settings = await webSearchSettings.update(request.body);
      invalidatePluginSessions();
      return settings;
    } catch (cause) {
      return reply.code(400).send({ error: cause instanceof Error ? cause.message : String(cause) });
    }
  });

  const pluginInstallRequestSchema = {
    body: {
      oneOf: [
        {
          type: "object",
          additionalProperties: false,
          required: ["type", "path"],
          properties: { type: { const: "directory" }, path: { type: "string", minLength: 1 }, candidate: { type: "string" } },
        },
        {
          type: "object",
          additionalProperties: false,
          required: ["type", "url"],
          properties: { type: { const: "git" }, url: { type: "string", minLength: 1 }, candidate: { type: "string" } },
        },
      ],
    },
  } as const;

  app.post<{ Body: InstallPluginRequest }>("/plugins/install", { schema: pluginInstallRequestSchema }, async (request, reply) => {
    try {
      const installed = await installPlugin(localPlugins, request.body);
      invalidatePluginSessions();
      return reply.code(201).send(pluginSettings.decorate(installed));
    } catch (cause) {
      if (cause instanceof LocalPluginError) return reply.code(cause.statusCode).send({ error: cause.message });
      throw cause;
    }
  });

  app.post<{ Body: InstallPluginRequest }>("/plugins/inspect", { schema: pluginInstallRequestSchema }, async (request, reply) => {
    try {
      const candidates = (await inspectPluginSource(request.body)).map(({ manifest: _manifest, ...candidate }) => candidate);
      return { candidates };
    } catch (cause) {
      if (cause instanceof LocalPluginError) return reply.code(cause.statusCode).send({ error: cause.message });
      throw cause;
    }
  });

  app.get("/plugins", async () => {
    const catalog = await plugins.list();
    return catalog;
  });

  app.get("/composer/capabilities", async () => {
    const [catalog, skills] = await Promise.all([
      plugins.list(),
      loadPiSkillCatalog(
        path.join(dataDirectory, "home-composer"),
        piAgentDirectory,
        () => resolvePluginSkills([bundledPlugins, localPlugins], pluginSettings),
      ),
    ]);
    return {
      plugins: enabledPluginMentions(catalog.plugins),
      skills,
    } satisfies ConversationCapabilities;
  });

  app.get<{ Params: { pluginId: string } }>("/plugins/:pluginId", async (request, reply) => {
    const plugin = await withPluginCapabilities(await plugins.read(request.params.pluginId));
    return plugin ?? reply.code(404).send({ error: "Plugin not found" });
  });

  const pluginSkillQuerySchema = {
    schema: {
      querystring: {
        type: "object",
        additionalProperties: false,
        required: ["id"],
        properties: { id: { type: "string", minLength: 1, maxLength: 1_000 } },
      },
    },
  } as const;

  app.get<{ Params: { pluginId: string }; Querystring: { id: string } }>("/plugins/:pluginId/skill-content", pluginSkillQuerySchema, async (request, reply) => {
    const plugin = await plugins.read(request.params.pluginId);
    if (!plugin) return reply.code(404).send({ error: "Plugin not found" });
    try {
      if (!plugin.installed) return reply.code(404).send({ error: "Installed plugin not found" });
      const content = await readPluginSkillContent(plugin, request.query.id, [bundledPlugins, localPlugins]);
      return content === undefined
        ? reply.code(404).send({ error: "Plugin Skill not found" })
        : { id: request.query.id, content };
    } catch (cause) {
      if (cause instanceof PluginSkillContentError) return reply.code(cause.statusCode).send({ error: cause.message });
      throw cause;
    }
  });

  app.get<{ Params: { pluginId: string }; Querystring: { id: string } }>("/plugins/:pluginId/skill-file", pluginSkillQuerySchema, async (request, reply) => {
    const plugin = await plugins.read(request.params.pluginId);
    if (!plugin?.installed) return reply.code(404).send({ error: "Installed plugin not found" });
    const filePath = await resolvePluginSkillFile(plugin, request.query.id, [bundledPlugins, localPlugins]);
    return filePath ? { path: filePath } : reply.code(404).send({ error: "Plugin Skill not found" });
  });

  app.get<{ Params: { pluginId: string } }>("/plugins/:pluginId/directory", async (request, reply) => {
    const directoryPath = await localPlugins.directoryPath(request.params.pluginId);
    return directoryPath ? { path: directoryPath } : reply.code(404).send({ error: "Local plugin not found" });
  });

  app.put<{ Params: { pluginId: string }; Body: PluginSettings }>("/plugins/:pluginId/settings", {
    schema: {
      body: {
        type: "object",
        additionalProperties: false,
        required: ["enabled", "components"],
        properties: {
          enabled: { type: "boolean" },
          components: { type: "object", additionalProperties: { type: "boolean" } },
        },
      },
    },
  }, async (request, reply) => {
    const plugin = await plugins.read(request.params.pluginId);
    if (!plugin || !plugin.installed) return reply.code(404).send({ error: "Installed plugin not found" });
    try {
      await pluginSettings.update(plugin, request.body);
      invalidatePluginSessions();
      return withPluginCapabilities(await plugins.read(plugin.id));
    } catch (cause) {
      if (cause instanceof InvalidPluginSettingsError) return reply.code(400).send({ error: cause.message });
      throw cause;
    }
  });

  app.delete<{ Params: { pluginId: string } }>("/plugins/:pluginId", async (request, reply) => {
    const plugin = await localPlugins.read(request.params.pluginId);
    if (!plugin) return reply.code(404).send({ error: "Installed plugin not found" });
    try {
      await preinstalledPlugins.markRemoved(plugin);
      await localPlugins.remove(request.params.pluginId);
      await pluginSettings.remove(request.params.pluginId).catch((cause) => {
        app.log.warn({ err: cause, pluginId: request.params.pluginId }, "Could not remove stale plugin settings");
      });
      invalidatePluginSessions();
      return reply.code(204).send();
    } catch (cause) {
      if (cause instanceof LocalPluginError) return reply.code(cause.statusCode).send({ error: cause.message });
      throw cause;
    }
  });

  app.get("/tool-jobs", async () => tools.jobs());

  app.post<{ Params: { toolId: string }; Body: RunToolRequest & { title?: string; projectId?: string; nodeId?: string } }>(
    "/tools/:toolId/jobs",
    { schema: toolRunSchema, bodyLimit: TOOL_RUN_BODY_LIMIT },
    async (request, reply) => {
      try {
        const { title, projectId, nodeId, ...input } = request.body;
        if (Boolean(projectId) !== Boolean(nodeId)) {
          throw new ToolRunError("Project and node context must be provided together", 400);
        }
        if (projectId && !projects.get(projectId)) throw new ToolRunError("Project not found", 404);
        return reply.code(202).send(tools.start(request.params.toolId, input as RunToolRequest, {
          title: title?.trim(),
          ...(projectId && nodeId ? { context: { projectId, nodeId } } : {}),
        }));
      } catch (cause) {
        if (cause instanceof ToolRunError) return reply.code(cause.statusCode).send({ error: cause.message });
        throw cause;
      }
    },
  );

  app.post<{ Params: { jobId: string } }>("/tool-jobs/:jobId/cancel", async (request, reply) => {
    try {
      return reply.send(tools.cancelJob(request.params.jobId));
    } catch (cause) {
      if (cause instanceof ToolRunError) return reply.code(cause.statusCode).send({ error: cause.message });
      throw cause;
    }
  });

  app.post<{ Params: { jobId: string } }>("/tool-jobs/:jobId/retry", async (request, reply) => {
    try {
      return reply.code(202).send(tools.retryJob(request.params.jobId));
    } catch (cause) {
      if (cause instanceof ToolRunError) return reply.code(cause.statusCode).send({ error: cause.message });
      throw cause;
    }
  });

  app.post<{ Body: CreateProjectRequest }>("/projects", { schema: createProjectSchema }, async (request, reply) => {
    try {
      if (request.body?.viewport && request.body.type !== "interactive-story") {
        return reply.code(400).send({ error: "A viewport requires an Interactive Story project" });
      }
      const existing = request.body?.workspacePath ? await projects.findByWorkspace(request.body.workspacePath) : undefined;
      if (existing) return reply.code(200).send(existing);
      const project = await projects.create(request.body?.name, request.body?.type, request.body?.workspacePath);
      if (project.type === "interactive-story") {
        try {
          await createNodeCodebase(
            project.workspacePath,
            createPlayableStarterCodebase(project.name, request.body?.viewport ?? { width: 1280, height: 720 }),
          );
        } catch (cause) {
          await projects.delete(project.id);
          throw cause;
        }
      }
      return reply.code(201).send(project);
    } catch (cause) {
      if (cause instanceof ProjectWorkspaceError || cause instanceof NodeCodebaseError) {
        return reply.code(400).send({ error: cause.message });
      }
      throw cause;
    }
  });

  app.get("/projects", async () => projects.list());

  app.get("/projects/activity", async () => ({
    activity: agents.projectActivity(),
    names: projects.list().map(({ id, name, nameSource }) => ({ id, name, nameSource })),
  }));

  app.get<{ Params: { projectId: string; nodeId: string } }>(
    "/projects/:projectId/playable/nodes/:nodeId/preview",
    async (request, reply) => {
      const project = projects.get(request.params.projectId);
      if (!project) return reply.code(404).send({ error: "Project not found" });
      if (project.type !== "interactive-story") return reply.code(409).send({ error: "Scene previews require an Interactive Story project" });
      try {
        const definition = await buildPlayableNodePreview(project.workspacePath, request.params.nodeId);
        return definition ? { available: true, definition } : { available: false };
      } catch (cause) {
        const status = cause instanceof PlayablePreviewNodeNotFoundError ? 404 : 400;
        return reply.code(status).send({ error: cause instanceof Error ? cause.message : String(cause) });
      }
    },
  );

  app.get<{ Params: { projectId: string } }>("/projects/:projectId/playable", async (request, reply) => {
    const project = projects.get(request.params.projectId);
    if (!project) return reply.code(404).send({ error: "Project not found" });
    if (project.type !== "interactive-story") return reply.code(409).send({ error: "Node Runtime requires an Interactive Story project" });
    try {
      const definition = await buildPlayableProject(project.workspacePath);
      return definition ? { available: true, definition } : { available: false };
    } catch (cause) {
      return reply.code(400).send({ error: cause instanceof Error ? cause.message : String(cause) });
    }
  });

  app.get<{ Params: { projectId: string }; Querystring: { mode?: "draft" | "export"; view?: "canvas" } }>(
    "/projects/:projectId/playable/validation",
    {
      schema: {
        querystring: {
          type: "object",
          additionalProperties: false,
          properties: { mode: { enum: ["draft", "export"] }, view: { const: "canvas" } },
        },
      },
    },
    async (request, reply) => {
      const project = projects.get(request.params.projectId);
      if (!project) return reply.code(404).send({ error: "Project not found" });
      if (project.type !== "interactive-story") return reply.code(409).send({ error: "Playable validation requires an Interactive Story project" });
      const result = await validatePlayableProject(project.workspacePath, request.query.mode ?? "draft");
      if (request.query.view !== "canvas") return result;
      return {
        ok: result.ok,
        issues: result.issues,
        nodes: Object.fromEntries(Object.entries(result.definition?.compiled.nodes ?? {})
          .map(([id, { html }]) => [id, { html }])),
      };
    },
  );

  app.get<{ Params: { projectId: string } }>("/projects/:projectId/playable/button-appearance-sources", async (request, reply) => {
    const project = projects.get(request.params.projectId);
    if (!project) return reply.code(404).send({ error: "Project not found" });
    if (project.type !== "interactive-story") return reply.code(409).send({ error: "Button appearances require an Interactive Story project" });
    try {
      return await readButtonAppearanceSources(project.workspacePath);
    } catch (cause) {
      if (cause instanceof NodeCodebaseError || cause instanceof WorkspaceError)
        return reply.code(400).send({ error: cause.message });
      throw cause;
    }
  });

  app.get<{ Params: { projectId: string } }>("/projects/:projectId/playable/codebase", async (request, reply) => {
    const project = projects.get(request.params.projectId);
    if (!project) return reply.code(404).send({ error: "Project not found" });
    if (project.type !== "interactive-story") return reply.code(409).send({ error: "Playable codebases require an Interactive Story project" });
    try {
      return await openNodeCodebaseDetail(project.workspacePath);
    } catch (cause) {
      return reply.code(400).send({ error: cause instanceof Error ? cause.message : String(cause) });
    }
  });

  app.get<{ Params: { projectId: string } }>(
    "/projects/:projectId/playable/story-tree",
    async (request, reply) => {
      const project = projects.get(request.params.projectId);
      if (!project) return reply.code(404).send({ error: "Project not found" });
      if (project.type !== "interactive-story") {
        return reply.code(409).send({ error: "Story trees require an Interactive Story project" });
      }
      try {
        return await readPlayableStoryTree(project.workspacePath);
      } catch (cause) {
        return reply.code(400).send({ error: cause instanceof Error ? cause.message : String(cause) });
      }
    },
  );

  app.put<{
    Params: { projectId: string };
    Body: { tree: PlayableStoryTree; revision: string };
  }>("/projects/:projectId/playable/story-tree", {
    schema: { body: { type: "object" } },
    bodyLimit: 30 * 1024 * 1024,
  }, async (request, reply) => {
    const project = projects.get(request.params.projectId);
    if (!project) return reply.code(404).send({ error: "Project not found" });
    if (project.type !== "interactive-story") {
      return reply.code(409).send({ error: "Story trees require an Interactive Story project" });
    }
    if (typeof request.body.revision !== "string") {
      return reply.code(400).send({ error: "Story tree updates require their current revision" });
    }
    try {
      const saved = await writePlayableStoryTree(
        project.workspacePath,
        request.body.tree,
        request.body.revision,
      );
      await projects.touch(project.id).catch((cause) =>
        request.log.warn({ projectId: project.id, err: cause }, "Story tree was saved, but project metadata could not be updated"),
      );
      return saved;
    } catch (cause) {
      return reply.code(cause instanceof PlayableStoryTreeConflictError ? 409 : 400)
        .send({ error: cause instanceof Error ? cause.message : String(cause) });
    }
  });

  app.post<{
    Params: { projectId: string };
    Body: { tree: PlayableStoryTree };
  }>("/projects/:projectId/playable/story-tree/export/word", {
    schema: { body: { type: "object" } },
    bodyLimit: 30 * 1024 * 1024,
  }, async (request, reply) => {
    const project = projects.get(request.params.projectId);
    if (!project) return reply.code(404).send({ error: "Project not found" });
    if (project.type !== "interactive-story") {
      return reply.code(409).send({ error: "Story tree exports require an Interactive Story project" });
    }
    if (!isPlayableStoryTree(request.body.tree)) {
      return reply.code(400).send({ error: "The story tree does not match its schema." });
    }
    const document = await createPlayableStoryTreeWordDocument(request.body.tree);
    return reply
      .header(
        "content-type",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      )
      .header("content-disposition", 'attachment; filename="interactive-screenplay.docx"')
      .send(document);
  });

  app.get<{
    Params: { projectId: string; creationId: string };
  }>("/projects/:projectId/playable/story-tree/creations/:creationId", async (request, reply) => {
    const project = projects.get(request.params.projectId);
    if (!project) return reply.code(404).send({ error: "Project not found" });
    if (project.type !== "interactive-story") {
      return reply.code(409).send({ error: "Story materials require an Interactive Story project" });
    }
    if (!/^[0-9a-f-]{36}$/iu.test(request.params.creationId)) {
      return reply.code(400).send({ error: "The story creation identifier is invalid." });
    }
    try {
      return await readSavedPlayableStoryMaterials(
        project.workspacePath,
        request.params.creationId,
      );
    } catch (cause) {
      const code = (cause as NodeJS.ErrnoException).code;
      return reply
        .code(code === "ENOENT" ? 404 : 500)
        .send({ error: cause instanceof Error ? cause.message : String(cause) });
    }
  });

  app.post<{
    Params: { projectId: string };
    Body: {
      tree: PlayableStoryTree;
      revision: string;
      sectionId: string;
      mode: PlayableScreenplayDraftMode;
      instruction: string;
      model?: AgentModelRef;
    };
  }>("/projects/:projectId/playable/story-tree/write", {
    schema: { body: { type: "object" } },
    bodyLimit: 30 * 1024 * 1024,
  }, async (request, reply) => {
    const project = projects.get(request.params.projectId);
    if (!project) return reply.code(404).send({ error: "Project not found" });
    if (project.type !== "interactive-story") {
      return reply.code(409).send({ error: "Screenplay writing requires an Interactive Story project" });
    }
    if (
      typeof request.body.revision !== "string" ||
      typeof request.body.sectionId !== "string" ||
      typeof request.body.instruction !== "string" ||
      !["draft", "continue", "revise"].includes(request.body.mode)
    ) {
      return reply.code(400).send({ error: "Screenplay writing requires a scene, mode, instruction, and current revision." });
    }
    if (!isPlayableStoryTree(request.body.tree)) {
      return reply.code(400).send({ error: "The story tree does not match its schema." });
    }
    if (request.body.model !== undefined && !isAgentModelRef(request.body.model)) {
      return reply.code(400).send({ error: "The selected language model is invalid." });
    }
    try {
      const current = await readPlayableStoryTree(project.workspacePath);
      if (request.body.revision !== current.revision) {
        return reply.code(409).send({ error: "The story tree changed. Reload it before writing." });
      }
      const runtime = await getModelRuntime();
      const settings = SettingsManager.create(project.workspacePath, piAgentDirectory);
      const provider = settings.getDefaultProvider();
      const id = settings.getDefaultModel();
      const selected = request.body.model ?? options.personalModel ?? (provider && id ? { provider, id } : undefined);
      if (!selected) return reply.code(409).send({ error: "No language model is configured" });
      if (!providerEnabled(selected.provider)) {
        return reply.code(409).send({ error: "The selected provider is disabled. Enable it in Settings to continue." });
      }
      const model = resolveModel(runtime, runtime.getModel(selected.provider, selected.id));
      if (!model || !runtime.hasConfiguredAuth(selected.provider)) {
        return reply.code(409).send({ error: "The selected language model is not available" });
      }
      const draft = await draftPlayableStorySection(
        runtime,
        model,
        request.body.tree,
        {
          sectionId: request.body.sectionId,
          mode: request.body.mode,
          instruction: request.body.instruction,
        },
        effectiveReasoningLevel(
          model,
          undefined,
          defaultReasoningLevel(project.workspacePath, piAgentDirectory),
        ),
      );
      const currentSection = playableStoryTreeSections(request.body.tree).find(
        (section) => section.id === request.body.sectionId,
      );
      if (
        findNewPlayableScreenplayDuplicates(
          currentSection?.scriptText ?? "",
          draft.scriptText,
        ).length
      ) {
        return reply.code(422).send({ error: "SCREENPLAY_DUPLICATE_TEXT" });
      }
      const latest = await readPlayableStoryTree(project.workspacePath);
      if (latest.revision !== current.revision) {
        return reply.code(409).send({ error: "The story tree changed during writing. Retry with the latest version." });
      }
      return draft;
    } catch (cause) {
      return reply.code(cause instanceof PlayableStoryTreeConflictError ? 409 : 502)
        .send({ error: cause instanceof Error ? cause.message : String(cause) });
    }
  });

  app.post<{
    Params: { projectId: string };
    Body: {
      revision: string;
      source: PlayableStoryCreationSource;
      model?: AgentModelRef;
    };
  }>("/projects/:projectId/playable/story-tree/create", {
    schema: { body: { type: "object" } },
    bodyLimit: 64 * 1024,
  }, async (request, reply) => {
    const project = projects.get(request.params.projectId);
    if (!project) return reply.code(404).send({ error: "Project not found" });
    if (project.type !== "interactive-story") {
      return reply.code(409).send({ error: "Story creation requires an Interactive Story project" });
    }
    const { revision, source, model: requestedModel } = request.body;
    if (
      typeof revision !== "string" ||
      !source ||
      source.kind !== "brief" ||
      typeof source.instruction !== "string" ||
      !source.instruction.trim()
    ) {
      return reply.code(400).send({ error: "Provide a story brief and the current story-tree revision." });
    }
    if (requestedModel !== undefined && !isAgentModelRef(requestedModel)) {
      return reply.code(400).send({ error: "The selected language model is invalid." });
    }
    try {
      return await createPlayableStoryForProject(
        project,
        revision,
        source,
        requestedModel,
      );
    } catch (cause) {
      return reply
        .code(
          cause instanceof PlayableStoryCreationFailure
            ? cause.statusCode
            : cause instanceof PlayableStoryTreeConflictError
              ? 409
              : 502,
        )
        .send({ error: cause instanceof Error ? cause.message : String(cause) });
    }
  });

  app.post<{
    Params: { projectId: string };
    Body: {
      tree: PlayableStoryTree;
      revision: string;
      confirmOverwrite?: boolean;
      mode?: "generate" | "update";
      nodePresetOverrides?: Record<string, string>;
    };
  }>("/projects/:projectId/playable/story-tree/sync", {
    schema: { body: { type: "object" } },
    bodyLimit: 30 * 1024 * 1024,
  }, async (request, reply) => {
    const project = projects.get(request.params.projectId);
    if (!project) return reply.code(404).send({ error: "Project not found" });
    if (project.type !== "interactive-story") {
      return reply.code(409).send({ error: "Story trees require an Interactive Story project" });
    }
    if (typeof request.body.revision !== "string") {
      return reply.code(400).send({ error: "Story tree sync requires its current revision" });
    }
    if (!isPlayableStoryTree(request.body.tree)) {
      return reply.code(400).send({ error: "The story tree does not match its schema." });
    }
    const mode = request.body.mode ?? "update";
    if (mode !== "generate" && mode !== "update") {
      return reply.code(400).send({ error: "Story tree sync mode must be generate or update." });
    }
    const nodePresetOverrides = request.body.nodePresetOverrides;
    if (
      nodePresetOverrides !== undefined &&
      (!nodePresetOverrides ||
        typeof nodePresetOverrides !== "object" ||
        Array.isArray(nodePresetOverrides) ||
        Object.values(nodePresetOverrides).some((preset) => typeof preset !== "string"))
    ) {
      return reply.code(400).send({ error: "Node preset selections must map scene IDs to preset IDs." });
    }
    try {
      const sync = await changePlayableStoryTree(
        project.workspacePath,
        request.body.revision,
        async (current, save) => {
          let revision = current.revision;
          const result = await syncPlayableStoryTree(
            project.workspacePath,
            current.tree,
            request.body.tree,
            request.body.confirmOverwrite === true,
            mode,
            nodePresetOverrides,
            async (tree) => {
              revision = (await save(tree)).revision;
            },
          );
          return { ...result, revision };
        },
      );
      if (!sync.applied) return sync;
      await projects.touch(project.id).catch((cause) =>
        request.log.warn({ projectId: project.id, err: cause }, "Story tree was synced, but project metadata could not be updated"),
      );
      return sync;
    } catch (cause) {
      return reply.code(cause instanceof PlayableStoryTreeConflictError ? 409 : 400)
        .send({ error: cause instanceof Error ? cause.message : String(cause) });
    }
  });

  app.post<{
    Params: { projectId: string };
    Body: {
      direction: string;
      scriptText: string;
      model?: AgentModelRef;
    };
  }>("/projects/:projectId/playable/story-tree/translate", {
    schema: { body: { type: "object" } },
    bodyLimit: 2 * 1024 * 1024,
  }, async (request, reply) => {
    const project = projects.get(request.params.projectId);
    if (!project) return reply.code(404).send({ error: "Project not found" });
    if (project.type !== "interactive-story") {
      return reply.code(409).send({ error: "Screenplay translation requires an Interactive Story project" });
    }
    const { direction, scriptText, model: requestedModel } = request.body;
    if (
      !isPlayableScreenplayTranslationDirection(direction) ||
      typeof scriptText !== "string" ||
      !scriptText.trim()
    ) {
      return reply.code(400).send({ error: "Provide screenplay text and a supported translation direction." });
    }
    if (Buffer.byteLength(scriptText, "utf8") > PLAYABLE_SCREENPLAY_TRANSLATION_MAX_SOURCE_BYTES) {
      return reply.code(413).send({ error: "The screenplay is too large to translate in one request. Split it into smaller parts." });
    }
    if (requestedModel !== undefined && !isAgentModelRef(requestedModel)) {
      return reply.code(400).send({ error: "The selected language model is invalid." });
    }
    try {
      const runtime = await getModelRuntime();
      const settings = SettingsManager.create(project.workspacePath, piAgentDirectory);
      const provider = settings.getDefaultProvider();
      const id = settings.getDefaultModel();
      const selected = requestedModel ?? options.personalModel ?? (provider && id ? { provider, id } : undefined);
      if (!selected) return reply.code(409).send({ error: "No language model is configured" });
      if (!providerEnabled(selected.provider)) {
        return reply.code(409).send({ error: "The selected provider is disabled. Enable it in Settings to continue." });
      }
      const resolvedModel = resolveModel(runtime, runtime.getModel(selected.provider, selected.id));
      if (!resolvedModel || !runtime.hasConfiguredAuth(selected.provider)) {
        return reply.code(409).send({ error: "The selected language model is not available" });
      }
      return await translatePlayableScreenplay(
        runtime,
        resolvedModel,
        { direction, scriptText },
        effectiveReasoningLevel(
          resolvedModel,
          undefined,
          defaultReasoningLevel(project.workspacePath, piAgentDirectory),
        ),
      );
    } catch (cause) {
      return reply.code(502)
        .send({ error: cause instanceof Error ? cause.message : String(cause) });
    }
  });

  app.post<{
    Params: { projectId: string };
    Body: {
      revision: string;
      assignments: Record<string, string>;
    };
  }>("/projects/:projectId/playable/story-tree/videos", {
    schema: { body: { type: "object" } },
    bodyLimit: 30 * 1024 * 1024,
  }, async (request, reply) => {
    const project = projects.get(request.params.projectId);
    if (!project) return reply.code(404).send({ error: "Project not found" });
    if (project.type !== "interactive-story") {
      return reply.code(409).send({ error: "Story trees require an Interactive Story project" });
    }
    if (
      typeof request.body.revision !== "string" ||
      !request.body.assignments ||
      typeof request.body.assignments !== "object" ||
      Array.isArray(request.body.assignments) ||
      Object.keys(request.body.assignments).length > 500 ||
      Object.values(request.body.assignments).some(
        (assetId) => typeof assetId !== "string" || !assetId.trim(),
      )
    ) {
      return reply.code(400).send({
        error: "Video assignments must map scene IDs to Library asset IDs and include the current story tree revision.",
      });
    }
    const assignments: Record<string, { assetId: string; name: string }> = {};
    for (const [sectionId, assetId] of Object.entries(request.body.assignments)) {
      const asset = library.get(assetId);
      if (
        !asset ||
        asset.mediaType !== "video" ||
        asset.purpose === "reference"
      ) {
        return reply.code(400).send({
          error: `The selected background video for "${sectionId}" is unavailable.`,
        });
      }
      assignments[sectionId] = { assetId, name: asset.name };
    }
    try {
      const result = await changePlayableStoryTree(
        project.workspacePath,
        request.body.revision,
        async (current) => {
          if (!current.tree) {
            throw new Error("Import and confirm the story tree before matching videos.");
          }
          return assignPlayableStoryTreeVideos(
            project.workspacePath,
            current.tree,
            assignments,
            (a, b) => library.sameVideo(a, b),
          );
        },
      );
      if (result.addedVideos) {
        await projects.touch(project.id).catch((cause) =>
          request.log.warn(
            { projectId: project.id, err: cause },
            "Story videos were assigned, but project metadata could not be updated",
          ),
        );
      }
      return result;
    } catch (cause) {
      return reply.code(cause instanceof PlayableStoryTreeConflictError ? 409 : 400)
        .send({ error: cause instanceof Error ? cause.message : String(cause) });
    }
  });

  app.put<{ Params: { projectId: string }; Body: NodeCodebaseUpdate }>("/projects/:projectId/playable/codebase", {
    schema: { body: { type: "object" } },
    bodyLimit: 1_000_000,
  }, async (request, reply) => {
    const project = projects.get(request.params.projectId);
    if (!project) return reply.code(404).send({ error: "Project not found" });
    if (project.type !== "interactive-story") return reply.code(409).send({ error: "Playable codebases require an Interactive Story project" });
    if (typeof request.body.revision !== "string") return reply.code(400).send({ error: "Playable codebase updates require the revision they were made from" });
    let revision: string;
    try {
      revision = await writeNodeCodebase(project.workspacePath, request.body);
    } catch (cause) {
      return reply.code(cause instanceof NodeCodebaseConflictError ? 409 : 400).send({ error: cause instanceof Error ? cause.message : String(cause) });
    }
    try {
      await projects.touch(project.id);
    } catch (cause) {
      request.log.warn(
        { projectId: project.id, err: cause },
        "Playable codebase was saved, but project metadata could not be updated",
      );
    }
    return { revision };
  });

  app.get<{ Params: { projectId: string } }>("/projects/:projectId/playable/thumbnails", async (request, reply) => {
    const project = projects.get(request.params.projectId);
    if (!project) return reply.code(404).send({ error: "Project not found" });
    try {
      return { thumbnails: await listPlayableThumbnails(project.workspacePath) };
    } catch (cause) {
      return reply.code(400).send({ error: cause instanceof Error ? cause.message : String(cause) });
    }
  });

  app.get<{ Params: { projectId: string; nodeId: string } }>("/projects/:projectId/playable/thumbnails/:nodeId", async (request, reply) => {
    const project = projects.get(request.params.projectId);
    if (!project) return reply.code(404).send({ error: "Project not found" });
    try {
      const image = await readPlayableThumbnail(project.workspacePath, request.params.nodeId);
      if (!image) return reply.code(404).send({ error: "Thumbnail not found" });
      reply.header("content-type", "image/webp");
      reply.header("cache-control", "no-store");
      reply.header("x-content-type-options", "nosniff");
      return reply.send(image);
    } catch (cause) {
      if (cause instanceof PlayableThumbnailError) return reply.code(400).send({ error: cause.message });
      throw cause;
    }
  });

  app.put<{ Params: { projectId: string; nodeId: string }; Querystring: { hash: string }; Body: Buffer }>("/projects/:projectId/playable/thumbnails/:nodeId", {
    schema: {
      querystring: {
        type: "object",
        additionalProperties: false,
        required: ["hash"],
        properties: { hash: { type: "string", maxLength: 64 } },
      },
    },
  }, async (request, reply) => {
    const project = projects.get(request.params.projectId);
    if (!project) return reply.code(404).send({ error: "Project not found" });
    if (project.type !== "interactive-story") return reply.code(409).send({ error: "Node thumbnails require an Interactive Story project" });
    if (!isWebp(request.body)) return reply.code(400).send({ error: "A Node thumbnail must be a WebP image" });
    try {
      const nodeIds = await readGraphNodeIds(project.workspacePath);
      return await writePlayableThumbnail(project.workspacePath, request.params.nodeId, request.query.hash, request.body, nodeIds);
    } catch (cause) {
      if (cause instanceof PlayableThumbnailError) return reply.code(400).send({ error: cause.message });
      throw cause;
    }
  });

  app.get("/playable/presets", async () => ({
    presets: PLAYABLE_PRESETS.map((preset) => ({
      id: preset.id,
      label: preset.label,
      summary: preset.summary,
    })),
  }));

  app.post<{ Params: { projectId: string }; Body: AddPlayableNodeRequest }>("/projects/:projectId/playable/nodes", {
    schema: {
      body: {
        type: "object",
        additionalProperties: false,
        required: ["preset", "id"],
        properties: {
          preset: { type: "string", maxLength: 60 },
          id: { type: "string", minLength: 1, maxLength: 60 },
          title: { type: "string", maxLength: 120 },
          position: {
            type: "object",
            additionalProperties: false,
            required: ["x", "y"],
            properties: { x: { type: "number" }, y: { type: "number" } },
          },
        },
      },
    },
  }, async (request, reply) => {
    const project = projects.get(request.params.projectId);
    if (!project) return reply.code(404).send({ error: "Project not found" });
    if (project.type !== "interactive-story") return reply.code(409).send({ error: "Playable Nodes require an Interactive Story project" });
    let result;
    try {
      result = await addPlayableNode(project.workspacePath, request.body);
    } catch (cause) {
      return reply.code(cause instanceof NodeCodebaseConflictError ? 409 : 400).send({ error: cause instanceof Error ? cause.message : String(cause) });
    }
    try {
      await projects.touch(project.id);
    } catch {
      return reply.code(500).send({ error: "The Node was created, but project metadata could not be updated" });
    }
    return result;
  });

  const textGenerationOptions = {
    schema: {
      body: {
        type: "object",
        additionalProperties: false,
        required: ["instruction"],
        properties: {
          instruction: { type: "string", minLength: 1, maxLength: 12_000 },
          referenceSource: {
            type: "object", additionalProperties: false, required: ["boardId", "nodeId"],
            properties: {
              boardId: { type: "string", pattern: "^[a-zA-Z0-9_-]{1,100}$" },
              nodeId: { type: "string", minLength: 1, maxLength: 120 },
            },
          },
          reasoningLevel: { type: "string", enum: AGENT_REASONING_LEVELS },
          maxOutputTokens: { type: "integer", minimum: 1, maximum: 12_000 },
          model: {
            type: "object",
            additionalProperties: false,
            required: ["provider", "id"],
            properties: { provider: { type: "string", minLength: 1, maxLength: 100 }, id: { type: "string", minLength: 1, maxLength: 200 } },
          },
        },
      },
    },
    bodyLimit: 32_000,
  };

  const generateText = async (request: FastifyRequest<{ Params: { projectId: string; documentId?: string; tableId?: string }; Body: AssetCanvasTextGenerationRequest & { revision?: string } }>, reply: FastifyReply) => {
    const project = projects.get(request.params.projectId);
    if (!project) return reply.code(404).send({ error: "Project not found" });
    let document: CanvasDocumentDetail | undefined;
    let table: CanvasTableDetail | undefined;
    if (request.params.documentId) {
      try { document = await canvasStore.read(project.id, request.params.documentId); }
      catch (cause) { return reply.code(400).send({ error: cause instanceof Error ? cause.message : String(cause) }); }
      if (!document) return reply.code(404).send({ error: "Document not found" });
      if (document.revision !== request.body.revision) return reply.code(409).send({ error: "The document changed. Retry with the latest version." });
    }
    if (request.params.tableId) {
      try { table = await canvasStore.table(project.id, request.params.tableId); }
      catch (cause) { return reply.code(cause instanceof CanvasError ? cause.statusCode : 500).send({ error: cause instanceof Error ? cause.message : String(cause) }); }
      if (table.revision !== request.body.revision) return reply.code(409).send({ error: "The table changed. Retry with the latest version." });
    }
    const runtime = await getModelRuntime();
    const settings = SettingsManager.create(project.workspacePath, piAgentDirectory);
    const provider = settings.getDefaultProvider();
    const id = settings.getDefaultModel();
    const selected = request.body.model ?? options.personalModel ?? (provider && id ? { provider, id } : undefined);
    if (!selected) return reply.code(409).send({ error: "No language model is configured" });
    if (!providerEnabled(selected.provider)) return reply.code(409).send({ error: "The selected provider is disabled. Enable it in Settings to continue." });
    const model = resolveModel(runtime, runtime.getModel(selected.provider, selected.id));
    if (!model || !runtime.hasConfiguredAuth(selected.provider)) return reply.code(409).send({ error: "The selected language model is not available" });
    if (request.body.reasoningLevel && !supportedReasoningLevels(model).includes(request.body.reasoningLevel)) {
      return reply.code(400).send({ error: "The selected language model does not support this reasoning level" });
    }
    const reasoningLevel = effectiveReasoningLevel(model, request.body.reasoningLevel, defaultReasoningLevel(project.workspacePath, piAgentDirectory));
    try {
      const references = request.body.referenceSource ? await resolveCanvasTextReferences(project.workspacePath, request.body.referenceSource, request.params.documentId) : [];
      if (document) {
        const result = await generateDesignDocumentMarkdown(runtime, model, document.document, request.body.instruction, reasoningLevel, references);
        return { ...result, model: selected, revision: document.revision };
      }
      if (table) {
        const result = await generateDesignTable(runtime, model, table.table, request.body.instruction, reasoningLevel);
        return { ...result, model: selected, revision: table.revision };
      }
      const text = await generateCreativeText(runtime, model, request.body.instruction, reasoningLevel, references, request.body.maxOutputTokens);
      if (!text) return reply.code(502).send({ error: "The language model returned no text" });
      return { text, model: selected };
    } catch (cause) {
      return reply.code(cause instanceof CanvasError ? cause.statusCode : 502).send({ error: cause instanceof Error ? cause.message : String(cause) });
    }
  };

  app.post<{ Params: { projectId: string }; Body: AssetCanvasTextGenerationRequest }>(
    "/projects/:projectId/canvas/text/generate", textGenerationOptions,
    generateText,
  );

  const resourceGenerationOptions = { ...textGenerationOptions, schema: { body: { ...textGenerationOptions.schema.body, required: ["instruction", "revision"], properties: { ...textGenerationOptions.schema.body.properties, revision: { type: "string", minLength: 1, maxLength: 100 } } } } };
  app.post<{ Params: { projectId: string; documentId: string }; Body: CanvasDocumentGenerationRequest }>(
    "/projects/:projectId/canvas/documents/:documentId/generate",
    resourceGenerationOptions,
    generateText,
  );
  app.post<{ Params: { projectId: string; tableId: string }; Body: CanvasTableGenerationRequest }>(
    "/projects/:projectId/canvas/tables/:tableId/generate", resourceGenerationOptions, generateText,
  );

  app.patch<{ Params: { projectId: string }; Body: { name: string } }>(
    "/projects/:projectId",
    { schema: renameProjectSchema },
    async (request, reply) => {
      try {
        const project = await projects.rename(request.params.projectId, request.body.name);
        notifyProjectRenamed(project);
        return project;
      } catch (cause) {
        return reply.code((cause as Error).message.startsWith("Project not found") ? 404 : 400).send({ error: cause instanceof Error ? cause.message : String(cause) });
      }
    },
  );

  const syncRunSettings = async (before: ProjectState, project: ProjectState) => {
    if (webPreviewSettingsChanged(before, project)) {
      const running = before.preview.status === "ready" || before.preview.status === "starting";
      await previews.stop(project, "settings");
      await projects.refreshPreviewReadiness(project.id);
      // Preview capability and run settings affect both agent tools and its prompt.
      agents.invalidateProjectSessions(project.id);
      if (running && supportsWebPreview(project) && project.preview.status !== "waiting") void previews.start(project, false, false).catch(() => {});
    }
    void previews.automatic(project).catch(() => {});
    events.publish(project.id, "project.updated", { project: structuredClone(project) });
    return project;
  };

  app.put<{ Params: { projectId: string }; Body: { startupDirectory: string } }>(
    "/projects/:projectId/settings/startup-directory",
    { schema: startupDirectorySchema },
    async (request, reply) => {
      const existing = projects.get(request.params.projectId);
      if (!existing) return reply.code(404).send({ error: "Project not found" });
      const before = { ...existing };
      try {
        const project = await projects.setStartupDirectory(request.params.projectId, request.body.startupDirectory);
        return await syncRunSettings(before, project);
      } catch (cause) {
        const statusCode = (cause as Error).message.startsWith("Project not found") ? 404 : 400;
        return reply.code(statusCode).send({ error: cause instanceof Error ? cause.message : String(cause) });
      }
    },
  );

  app.put<{
    Params: { projectId: string };
    Body: ProjectRunSettings;
  }>(
    "/projects/:projectId/settings/run",
    { schema: runSettingsSchema },
    async (request, reply) => {
      const existing = projects.get(request.params.projectId);
      if (!existing) return reply.code(404).send({ error: "Project not found" });
      const before = { ...existing };
      try {
        const project = await projects.setRunSettings(request.params.projectId, request.body);
        return await syncRunSettings(before, project);
      } catch (cause) {
        return reply.code(400).send({ error: cause instanceof Error ? cause.message : String(cause) });
      }
    },
  );

  app.put<{ Params: { projectId: string }; Body: MediaModelDefaults }>(
    "/projects/:projectId/settings/generation-models",
    { schema: { body: { type: "object", additionalProperties: true, properties: {
      image: modelRefSchema, video: modelRefSchema,
    } } } },
    async (request, reply) => {
      const project = projects.get(request.params.projectId);
      if (!project) return reply.code(404).send({ error: "Project not found" });
      if (Object.keys(request.body).some((key) => !["image", "video"].includes(key))) return reply.code(400).send({ error: "Unknown generation model setting" });
      for (const [usage, generator] of [["image", providerImages], ["video", providerVideos]] as const) {
        const ref = request.body[usage];
        const previous = project.mediaModelDefaults?.[usage];
        if (!ref || (ref.provider === previous?.provider && ref.id === previous.id)) continue;
        const catalog = await generator.catalog();
        if (!catalog.models.some((model) => model.provider === ref.provider && model.id === ref.id)) {
          return reply.code(400).send({ error: `The selected ${usage} model is not available` });
        }
      }
      return projects.setMediaModelDefaults(project.id, request.body);
    },
  );

  app.post<{ Params: { projectId: string } }>("/projects/:projectId/duplicate", async (request, reply) => {
    try {
      return reply.code(201).send(await projects.duplicate(request.params.projectId));
    } catch (cause) {
      return reply.code((cause as Error).message.startsWith("Project not found") ? 404 : 400).send({ error: cause instanceof Error ? cause.message : String(cause) });
    }
  });

  app.delete<{ Params: { projectId: string } }>("/projects/:projectId", async (request, reply) => {
    const project = projects.get(request.params.projectId);
    if (!project) return reply.code(404).send({ error: "Project not found" });
    // A project reads as idle from the end of a run, a little before its turn is closed; what is asked of it then waits.
    await agents.turnsClosed(project.id);
    if (agents.isProjectBusy(project.id)) return reply.code(409).send({ error: "Wait for the agent to finish before deleting this project" });
    return projectWrites.exclusive(project.id, async () => {
    await previews.forget(project);
    await discardDouyinPreviews(project.id);
    agents.forgetProject(project.id);
    conversations.forget(project);
    for (const [key, driver] of agentPlaytests) {
      if (!key.startsWith(`${project.id}:`)) continue;
      await driver.cleanup();
      agentPlaytests.delete(key);
    }
    await conversationImages.removeProject(project.id);
    await canvasStore.cancelProject(project.id);
    await canvasStore.waitForProject(project.id);
    const associations = await projects.libraryAssetAssociations(
      (candidate, cause) => request.log.warn({ projectId: candidate.id, err: cause }, "Could not read Library asset usage"),
    );
    // Library entries saved by this project alone leave with it; folded folders and other projects keep theirs.
    const ownedAssetIds = [...associations]
      .filter(([, association]) => association.projects.length === 1 && association.projects[0]?.id === project.id)
      .map(([assetId]) => assetId);
    // A snapshot that is still being taken writes into the folder that is about to be removed.
    await checkpoints.settled(project);
    await projects.delete(project.id);
    for (const assetId of ownedAssetIds) {
      const asset = library.get(assetId);
      if (!asset || asset.origin === "local") continue;
      try {
        if ((await projects.referencesLibraryAsset(assetId)).length) continue;
        await library.delete(assetId);
      } catch (cause) {
        request.log.warn({ assetId, err: cause }, "Could not remove the deleted project's Library asset");
      }
    }
    return reply.code(204).send();
    });
  });

  app.get<{ Querystring: { videoMatch?: string } }>("/library/assets", async (request) => {
    await library.syncSourceFolders(async (assetId) =>
      (await projects.referencesLibraryAsset(assetId)).length > 0,
    );
    const associations = await projects.libraryAssetAssociations(
      (project, cause) => request.log.warn({ projectId: project.id, err: cause }, "Could not read Library asset usage"),
    );
    const assets = request.query.videoMatch === "1" ? await library.listForVideoMatching() : library.list();
    return assets.map((asset) => ({
      ...asset,
      projects: associations.get(asset.id)?.projects ?? [],
      referenceOnly: asset.purpose === "reference" && !associations.get(asset.id)?.hasAssetUsage,
    }));
  });

  app.get("/library/source-folders", async () => library.sourceFolders());

  app.put<{
    Params: { category: LibrarySourceFolderCategory };
    Body: { path: string | null };
  }>("/library/source-folders/:category", {
    schema: {
      params: {
        type: "object",
        additionalProperties: false,
        required: ["category"],
        properties: { category: { enum: [...LIBRARY_SOURCE_FOLDER_CATEGORIES] } },
      },
      body: {
        type: "object",
        additionalProperties: false,
        required: ["path"],
        properties: {
          path: { anyOf: [{ type: "string", maxLength: 4_000 }, { type: "null" }] },
        },
      },
    },
  }, async (request, reply) => {
    try {
      const folders = await library.setSourceFolder(
        request.params.category,
        request.body.path ?? undefined,
      );
      if (!request.body.path) {
        await library.reconcileSourceFiles(
          request.params.category,
          "local-folder",
          [],
          async (assetId) => (await projects.referencesLibraryAsset(assetId)).length > 0,
        );
      }
      return folders;
    } catch (cause) {
      if (cause instanceof AssetLibraryError) {
        return reply.code(cause.statusCode).send({ error: cause.message });
      }
      throw cause;
    }
  });

  app.get<{ Params: { category: LibrarySourceFolderCategory } }>("/library/assets/source-sync/browser/:category/paths", {
    schema: { params: { type: "object", required: ["category"], properties: { category: { enum: [...LIBRARY_SOURCE_FOLDER_CATEGORIES] } } } },
  }, async (request) => library.browserSourcePaths(request.params.category));

  app.put<{
    Params: { category: LibrarySourceFolderCategory };
    Body: { sourceKeys: string[]; folderId?: string };
  }>("/library/assets/source-sync/browser/:category", {
    bodyLimit: Number.MAX_SAFE_INTEGER,
    schema: {
      params: {
        type: "object",
        additionalProperties: false,
        required: ["category"],
        properties: { category: { enum: [...LIBRARY_SOURCE_FOLDER_CATEGORIES] } },
      },
      body: {
        type: "object",
        additionalProperties: false,
        required: ["sourceKeys"],
        properties: {
          folderId: { type: "string", format: "uuid" },
          sourceKeys: {
            type: "array",
            maxItems: 100_000,
            items: { type: "string", minLength: 1, maxLength: 4_000 },
          },
        },
      },
    },
  }, async (request, reply) => {
    try {
      await library.reconcileSourceFiles(
        request.params.category,
        "browser-folder",
        request.body.sourceKeys,
        async (assetId) => (await projects.referencesLibraryAsset(assetId)).length > 0,
        request.body.folderId,
      );
      return reply.code(204).send();
    } catch (cause) {
      const error = cause instanceof Error ? cause.message : String(cause);
      return reply.code(cause instanceof AssetLibraryError ? cause.statusCode : 500).send({ error });
    }
  });

  app.post<{ Params: { assetId: string } }>("/library/assets/:assetId/save", async (request, reply) => {
    try {
      return await library.save(request.params.assetId);
    } catch (cause) {
      if (cause instanceof AssetLibraryError) return reply.code(cause.statusCode).send({ error: cause.message });
      throw cause;
    }
  });

  registerVideoUploads(app, dataDirectory, library);

  app.post<{ Body: CreateLibraryImageRequest }>("/library/assets", {
    bodyLimit: Number.MAX_SAFE_INTEGER,
    schema: {
      body: {
        type: "object",
        additionalProperties: false,
        required: ["name", "image"],
        properties: {
          name: { type: "string", minLength: 1, maxLength: 200 },
          purpose: { enum: ["asset", "reference"] },
          image: {
            type: "object",
            additionalProperties: false,
            required: ["mediaType", "data"],
            properties: {
              mediaType: { enum: ["image/png", "image/jpeg", "image/webp"] },
              data: { type: "string", minLength: 1 },
            },
          },
        },
      },
    },
  }, async (request, reply) => {
    if (!validBase64(request.body.image.data)) return reply.code(400).send({ error: "Image data is invalid" });
    const contents = Buffer.from(request.body.image.data, "base64");
    if (contents.length === 0) return reply.code(400).send({ error: "Image is empty" });
    if (!isImageOfType(contents, request.body.image.mediaType)) {
      return reply.code(400).send({ error: "Image data does not match its media type" });
    }
    try {
      const extension = request.body.image.mediaType === "image/png" ? ".png"
        : request.body.image.mediaType === "image/jpeg" ? ".jpg"
          : ".webp";
      const name = `${path.parse(path.basename(request.body.name)).name || "image"}${extension}`;
      return reply.code(201).send(await library.add(name, contents, { origin: "uploaded", purpose: request.body.purpose }));
    } catch (cause) {
      const error = cause instanceof Error ? cause.message : String(cause);
      return reply.code(cause instanceof AssetLibraryError ? cause.statusCode : 500).send({ error });
    }
  });

  app.post<{ Querystring: { name: string; mediaType: string; duration?: string; purpose?: "asset" | "reference"; category?: LibrarySourceFolderCategory; sourceKey?: string; modifiedAt?: string }; Body: Buffer }>("/library/assets/upload", {
    schema: {
      querystring: {
        type: "object",
        additionalProperties: false,
        required: ["name", "mediaType"],
        properties: {
          name: { type: "string", minLength: 1, maxLength: 200 },
          mediaType: { type: "string", enum: [...LIBRARY_UPLOAD_MEDIA_TYPES] },
          duration: { type: "string", pattern: "^(?:0|[1-9]\\d*)(?:\\.\\d+)?$" },
          purpose: { enum: ["asset", "reference"] },
          category: { enum: [...LIBRARY_SOURCE_FOLDER_CATEGORIES] },
          sourceKey: { type: "string", minLength: 1, maxLength: 4_000 },
          modifiedAt: { type: "string", format: "date-time" },
        },
      },
    },
  }, async (request, reply) => {
    const mediaType = request.query.mediaType as LibraryUploadMediaType;
    const contents = request.body;
    if (!Buffer.isBuffer(contents) || contents.length === 0) return reply.code(400).send({ error: "File is empty" });
    const name = path.basename(request.query.name);
    if (!name || workspaceMediaInfo(name)?.contentType !== mediaType) {
      return reply.code(400).send({ error: "File name does not match its media type" });
    }
    if (!isLibraryMediaOfType(contents, mediaType)) {
      return reply.code(400).send({ error: "File data does not match its media type" });
    }
    const duration = request.query.duration === undefined ? undefined : Number(request.query.duration);
    if (duration !== undefined && (!Number.isFinite(duration) || duration < 0 || mediaType.startsWith("image/"))) {
      return reply.code(400).send({ error: "Invalid media duration" });
    }
    try {
      const mediaKind = mediaType.startsWith("image/") ? "image"
        : mediaType.startsWith("video/") ? "video"
          : mediaType.startsWith("audio/") ? "audio"
            : "model";
      if (
        request.query.category &&
        !librarySourceFolderMatchesMediaType(request.query.category, mediaKind)
      ) {
        return reply.code(400).send({ error: "Source folder category does not match media type" });
      }
      const origin = request.query.category ? "local" : "uploaded";
      return reply.code(201).send(await library.add(name, contents, {
        origin,
        purpose: request.query.purpose,
        ...(request.query.category ? { category: request.query.category } : {}),
        ...(request.query.sourceKey ? { sourceKey: request.query.sourceKey } : {}),
        ...(request.query.modifiedAt ? { modifiedAt: request.query.modifiedAt } : {}),
        ...(duration !== undefined ? { duration } : {}),
      }));
    } catch (cause) {
      const error = cause instanceof Error ? cause.message : String(cause);
      return reply.code(cause instanceof AssetLibraryError ? cause.statusCode : 500).send({ error });
    }
  });

  app.post<{
    Querystring: {
      name: string;
      mediaType: LibraryUploadMediaType;
      category: LibrarySourceFolderCategory;
      sourceKey: string;
      modifiedAt: string;
    };
    Body: Buffer;
  }>("/library/assets/source-sync", {
    schema: {
      querystring: {
        type: "object",
        additionalProperties: false,
        required: ["name", "mediaType", "category", "sourceKey", "modifiedAt"],
        properties: {
          name: { type: "string", minLength: 1, maxLength: 200 },
          mediaType: { type: "string", enum: [...LIBRARY_UPLOAD_MEDIA_TYPES] },
          category: { enum: [...LIBRARY_SOURCE_FOLDER_CATEGORIES] },
          sourceKey: { type: "string", minLength: 1, maxLength: 4_000 },
          modifiedAt: { type: "string", format: "date-time" },
        },
      },
    },
  }, async (request, reply) => {
    const { name: inputName, mediaType, category, sourceKey, modifiedAt } = request.query;
    const contents = request.body;
    const name = path.basename(inputName);
    if (!Buffer.isBuffer(contents) || contents.length === 0)
      return reply.code(400).send({ error: "File is empty" });
    if (!name || workspaceMediaInfo(name)?.contentType !== mediaType)
      return reply.code(400).send({ error: "File name does not match its media type" });
    if (!isLibraryMediaOfType(contents, mediaType))
      return reply.code(400).send({ error: "File data does not match its media type" });
    try {
      return reply.code(200).send(await library.syncSourceFile(name, contents, {
        category,
        modifiedAt,
        origin: "local",
        sourceKey,
      }));
    } catch (cause) {
      const error = cause instanceof Error ? cause.message : String(cause);
      return reply.code(cause instanceof AssetLibraryError ? cause.statusCode : 500).send({ error });
    }
  });

  app.get<{ Params: { assetId: string } }>("/library/assets/:assetId/content", async (request, reply) => {
    try {
      if (library.get(request.params.assetId)?.storage === "oss" && library.remote) {
        const signed = await library.remote.readUrl(request.params.assetId, request.method === "HEAD" ? "HEAD" : "GET");
        return reply.header("cache-control", "private, no-store").header("referrer-policy", "no-referrer").redirect(signed, 307);
      }
      const { asset, absolutePath } = await library.content(request.params.assetId);
      reply.type(asset.contentType)
        // Players need byte ranges to stream and seek a video instead of waiting
        // for the whole file, and the range lets a proxy serve it too.
        .header("accept-ranges", "bytes")
        .header("cache-control", "private, max-age=31536000, immutable")
        .header("x-content-type-options", "nosniff");
      const range = parseByteRange(request.headers.range, asset.size);
      if (range === "invalid") {
        return reply.code(416).header("content-range", `bytes */${asset.size}`).send();
      }
      if (range) {
        return reply.code(206)
          .header("content-range", `bytes ${range.start}-${range.end}/${asset.size}`)
          .header("content-length", range.end - range.start + 1)
          .send(createReadStream(absolutePath, { start: range.start, end: range.end }));
      }
      return reply.header("content-length", asset.size).send(createReadStream(absolutePath));
    } catch (cause) {
      const error = cause instanceof Error ? cause.message : String(cause);
      return reply.code(cause instanceof AssetLibraryError ? cause.statusCode : 500).send({ error });
    }
  });

  app.patch<{ Params: { assetId: string }; Body: { name: string } }>(
    "/library/assets/:assetId",
    { schema: { body: renameAssetSchema.body } },
    async (request, reply) => {
      try {
        return await library.rename(request.params.assetId, request.body.name);
      } catch (cause) {
        const error = cause instanceof Error ? cause.message : String(cause);
        return reply.code(cause instanceof AssetLibraryError ? cause.statusCode : 500).send({ error });
      }
    },
  );

  app.get<{ Params: { assetId: string } }>("/library/assets/:assetId/references", async (request, reply) => {
    if (!library.get(request.params.assetId)) return reply.code(404).send({ error: "Library asset not found" });
    return (await projects.referencesLibraryAsset(request.params.assetId)).map(({ id, name, type }) => ({ id, name, type }));
  });

  app.delete<{ Params: { assetId: string }; Querystring: { force?: string } }>("/library/assets/:assetId", {
    schema: {
      querystring: {
        type: "object",
        additionalProperties: false,
        properties: { force: { type: "string", enum: ["true"] } },
      },
    },
  }, async (request, reply) => {
    try {
      const references = await projects.referencesLibraryAsset(request.params.assetId);
      if (references.length && request.query.force !== "true") return reply.code(409).send({ error: `Asset is used by ${references.length} project${references.length === 1 ? "" : "s"}` });
      if (request.query.force === "true") await projects.removeLibraryAssetReferences(request.params.assetId);
      await library.delete(request.params.assetId);
      return reply.code(204).send();
    } catch (cause) {
      const error = cause instanceof Error ? cause.message : String(cause);
      return reply.code(cause instanceof AssetLibraryError ? cause.statusCode : cause instanceof ProjectLibraryReferenceError ? 409 : 500).send({ error });
    }
  });

  app.get<{ Params: { projectId: string } }>("/projects/:projectId", async (request, reply) => {
    const project = projects.get(request.params.projectId);
    return project ?? reply.code(404).send({ error: "Project not found" });
  });

  /** The project's own cover; an Interactive Story without one shows a Scene's thumbnail. */
  const projectCover = async (projectId: string): Promise<Buffer | undefined> => {
    const cover = await projects.cover(projectId);
    const project = projects.get(projectId);
    if (cover || project?.type !== "interactive-story") return cover;
    if ((await projects.coverState(projectId)).mode === "custom") return undefined;
    return readPlayableCover(project.workspacePath);
  };

  app.get<{ Params: { projectId: string } }>("/projects/:projectId/cover", async (request, reply) => {
    if (!projects.get(request.params.projectId)) return reply.code(404).send({ error: "Project not found" });
    const cover = await projectCover(request.params.projectId);
    if (!cover) return reply.code(404).send({ error: "Project cover not found" });
    reply.header("content-type", "image/webp");
    reply.header("cache-control", "no-store");
    reply.header("x-content-type-options", "nosniff");
    return reply.send(cover);
  });

  app.get<{ Params: { projectId: string } }>("/projects/:projectId/cover/state", async (request, reply) => {
    if (!projects.get(request.params.projectId)) return reply.code(404).send({ error: "Project not found" });
    reply.header("cache-control", "no-store");
    return projects.coverState(request.params.projectId);
  });

  app.put<{ Params: { projectId: string }; Body: { mode?: string } }>("/projects/:projectId/cover/state", async (request, reply) => {
    const project = projects.get(request.params.projectId);
    if (!project) return reply.code(404).send({ error: "Project not found" });
    const mode = request.body?.mode;
    if (mode !== "auto" && mode !== "custom") return reply.code(400).send({ error: "Invalid cover mode" });
    const fallback = mode === "custom" && project.type === "interactive-story"
      ? await readPlayableCover(project.workspacePath) : undefined;
    await projects.setCoverMode(project.id, mode, fallback);
    return reply.code(204).send();
  });

  app.put<{ Params: { projectId: string }; Querystring: { source?: string }; Body: Buffer }>("/projects/:projectId/cover", async (request, reply) => {
    if (!projects.get(request.params.projectId)) return reply.code(404).send({ error: "Project not found" });
    const source = request.query.source ?? "custom";
    if (source !== "auto" && source !== "custom") return reply.code(400).send({ error: "Invalid cover source" });
    if (!isWebp(request.body)) return reply.code(400).send({ error: "Project cover must be a WebP image" });
    await projects.setCover(request.params.projectId, request.body, source);
    return reply.code(204).send();
  });

  app.delete<{ Params: { projectId: string } }>("/projects/:projectId/cover", async (request, reply) => {
    if (!projects.get(request.params.projectId)) return reply.code(404).send({ error: "Project not found" });
    await projects.setCoverMode(request.params.projectId, "auto");
    return reply.code(204).send();
  });

  app.get<{ Params: { projectId: string } }>("/projects/:projectId/git/changes", async (request, reply) => {
    const project = projects.get(request.params.projectId);
    if (!project) return reply.code(404).send({ error: "Project not found" });
    return listWorkspaceGitChanges(project.workspacePath);
  });

  app.get<{ Params: { projectId: string }; Querystring: { path: string } }>(
    "/projects/:projectId/git/file",
    { schema: { querystring: assetPathQuerySchema } },
    async (request, reply) => {
      const project = projects.get(request.params.projectId);
      if (!project) return reply.code(404).send({ error: "Project not found" });
      try { return await readWorkspaceGitFile(project.workspacePath, request.query.path); }
      catch (cause) {
        if (cause instanceof WorkspaceError) return reply.code(cause.code === "ENOENT" ? 404 : 400).send({ error: cause.message });
        throw cause;
      }
    },
  );

  app.get<{ Params: { projectId: string } }>("/projects/:projectId/files", async (request, reply) => {
    const project = projects.get(request.params.projectId);
    if (!project) return reply.code(404).send({ error: "Project not found" });
    const files = await listWorkspaceFiles(project.workspacePath);
    let usage: Map<string, boolean> | undefined;
    if (files.some((file) => (file.libraryAssetId ? library.get(file.libraryAssetId)?.purpose : file.purpose) === "reference")) {
      try { usage = await canvasLibraryAssetUsage(project.workspacePath); }
      catch (cause) { request.log.warn({ projectId: project.id, err: cause }, "Could not read project asset usage"); }
    }
    return files.map((file) => {
      if (!file.mediaType) return file;
      const asset = file.libraryAssetId ? library.get(file.libraryAssetId) : undefined;
      const origin = file.origin ?? asset?.origin;
      const purpose = asset?.purpose ?? file.purpose ?? "asset";
      return { ...file, origin: !origin || origin === "unknown" ? "workspace" : origin, purpose: purpose === "reference" && usage?.get(file.libraryAssetId ?? "") ? "asset" : purpose };
    });
  });

  app.post<{ Params: { projectId: string }; Body: { parent?: string; name: string; kind: "file" | "folder" } }>("/projects/:projectId/files", {
    schema: { body: { type: "object", additionalProperties: false, required: ["name", "kind"], properties: {
      parent: { type: "string", maxLength: 1000 }, name: { type: "string", minLength: 1, maxLength: 200 }, kind: { enum: ["file", "folder"] },
    } } },
  }, async (request, reply) => {
    try { return reply.code(201).send({ path: await projects.createWorkspaceEntry(request.params.projectId, request.body.parent ?? "", request.body.name, request.body.kind) }); }
    catch (cause) {
      if (cause instanceof ProjectAssetError || cause instanceof CanvasError) return reply.code(cause.statusCode).send({ error: cause.message });
      if (cause instanceof WorkspaceError) return reply.code(400).send({ error: cause.message });
      throw cause;
    }
  });

  app.patch<{ Params: { projectId: string }; Querystring: { path: string }; Body: { name: string } }>("/projects/:projectId/files", { schema: renameAssetSchema }, async (request, reply) => {
    try { return { path: await projects.renameWorkspaceEntry(request.params.projectId, request.query.path, request.body.name) }; }
    catch (cause) {
      if (cause instanceof ProjectAssetError || cause instanceof CanvasError) return reply.code(cause.statusCode).send({ error: cause.message });
      if (cause instanceof WorkspaceError) return reply.code(400).send({ error: cause.message });
      throw cause;
    }
  });

  app.delete<{ Params: { projectId: string }; Querystring: { path: string } }>("/projects/:projectId/files", { schema: { querystring: assetPathQuerySchema } }, async (request, reply) => {
    try { await projects.deleteWorkspaceEntry(request.params.projectId, request.query.path); return reply.code(204).send(); }
    catch (cause) {
      if (cause instanceof ProjectAssetError || cause instanceof CanvasError) return reply.code(cause.statusCode).send({ error: cause.message });
      if (cause instanceof WorkspaceError) return reply.code(400).send({ error: cause.message });
      throw cause;
    }
  });

  app.get<{ Params: { projectId: string }; Querystring: { path: string } }>(
    "/projects/:projectId/files/location",
    { schema: { querystring: assetPathQuerySchema } },
    async (request, reply) => {
      const project = projects.get(request.params.projectId);
      if (!project) return reply.code(404).send({ error: "Project not found" });
      try {
        return { path: await locateWorkspaceEntry(project.workspacePath, request.query.path) };
      } catch (cause) {
        if (cause instanceof WorkspaceError) return reply.code(400).send({ error: cause.message });
        throw cause;
      }
    },
  );

  app.patch<{ Params: { projectId: string }; Querystring: { path: string }; Body: { name: string } }>(
    "/projects/:projectId/assets",
    { schema: renameAssetSchema },
    async (request, reply) => {
      if (!projects.get(request.params.projectId)) return reply.code(404).send({ error: "Project not found" });
      try {
        return { path: await projects.renameAsset(request.params.projectId, request.query.path, request.body.name) };
      } catch (cause) {
        if (cause instanceof ProjectAssetError) return reply.code(cause.statusCode).send({ error: cause.message });
        if (cause instanceof WorkspaceError) return reply.code(400).send({ error: cause.message });
        throw cause;
      }
    },
  );

  app.post<{ Params: { projectId: string }; Querystring: { path: string } }>(
    "/projects/:projectId/assets/library",
    { schema: { querystring: assetPathQuerySchema } },
    async (request, reply) => {
      if (!projects.get(request.params.projectId)) return reply.code(404).send({ error: "Project not found" });
      try {
        const assetId = await projects.ensureLibraryAsset(request.params.projectId, request.query.path);
        return reply.code(201).send(await library.save(assetId));
      } catch (cause) {
        if (cause instanceof ProjectAssetError || cause instanceof AssetLibraryError) return reply.code(cause.statusCode).send({ error: cause.message });
        if (cause instanceof WorkspaceError) return reply.code(400).send({ error: cause.message });
        throw cause;
      }
    },
  );

  app.delete<{ Params: { projectId: string }; Querystring: { path: string } }>(
    "/projects/:projectId/assets",
    { schema: { querystring: assetPathQuerySchema } },
    async (request, reply) => {
      if (!projects.get(request.params.projectId)) return reply.code(404).send({ error: "Project not found" });
      try {
        await projects.deleteAsset(request.params.projectId, request.query.path);
        return reply.code(204).send();
      } catch (cause) {
        if (cause instanceof WorkspaceError) return reply.code(400).send({ error: cause.message });
        throw cause;
      }
    },
  );

  app.post<{ Params: { projectId: string; assetId: string } }>(
    "/projects/:projectId/library-assets/:assetId",
    async (request, reply) => {
      const project = projects.get(request.params.projectId);
      if (!project) return reply.code(404).send({ error: "Project not found" });
      try {
        const asset = await projects.materializeLibraryAsset(project.id, request.params.assetId);
        await library.save(request.params.assetId);
        return reply.code(201).send(asset);
      } catch (cause) {
        const error = cause instanceof Error ? cause.message : String(cause);
        const statusCode = cause instanceof ProjectAssetError || cause instanceof AssetLibraryError ? cause.statusCode : 500;
        return reply.code(statusCode).send({ error });
      }
    },
  );

  app.get<{ Params: { projectId: string }; Querystring: { path?: string } }>(
    "/projects/:projectId/files/content",
    async (request, reply) => {
      const project = projects.get(request.params.projectId);
      if (!project) return reply.code(404).send({ error: "Project not found" });
      if (!request.query.path) return reply.code(400).send({ error: "File path is required" });
      try {
        return await readWorkspaceFile(project.workspacePath, request.query.path);
      } catch (cause) {
        if (cause instanceof WorkspaceError) return reply.code(400).send({ error: cause.message });
        throw cause;
      }
    },
  );

  app.get<{ Params: { projectId: string }; Querystring: { path?: string } }>(
    "/projects/:projectId/files/raw",
    async (request, reply) => {
      const project = projects.get(request.params.projectId);
      if (!project) return reply.code(404).send({ error: "Project not found" });
      if (!request.query.path) return reply.code(400).send({ error: "File path is required" });
      try {
        const media = await getWorkspaceMedia(project.workspacePath, request.query.path);
        return reply
          .type(media.contentType)
          .header("content-length", media.size)
          .header("cache-control", "no-store")
          .header("x-content-type-options", "nosniff")
          .send(createReadStream(media.absolutePath));
      } catch (cause) {
        if (cause instanceof WorkspaceError) return reply.code(400).send({ error: cause.message });
        throw cause;
      }
    },
  );

  app.get<{ Params: { projectId: string } }>("/projects/:projectId/conversations", async (request, reply) => {
    const project = projects.get(request.params.projectId);
    if (!project) return reply.code(404).send({ error: "Project not found" });
    return conversations.list(project);
  });

  app.get<{ Querystring: { runtimes?: string } }>("/models", async (request) => {
    const runtime = await getModelRuntime();
    const available = resolveModels(runtime, (await runtime.getAvailable()).filter((model) => providerEnabled(model.provider)));
    const models = available.filter((model) => providerModelSettings.isVisible(model));
    const hidden = available.filter((model) => !providerModelSettings.isVisible(model));
    const defaultModel = findAgentModel(models, options.personalModel ?? configuredDefaultModel(dataDirectory, piAgentDirectory));
    const summary = (model: RuntimeModel) => ({
      provider: model.provider,
      providerName: runtime.getProvider(model.provider)?.name ?? model.provider,
      id: model.id,
      name: model.name,
      reasoningLevels: supportedReasoningLevels(model),
    });
    // Conversations also list coding agents' models; canvas text and other one-off generation use Pi's only.
    const agents = request.query.runtimes === "1" ? await agentRuntimes.models() : { models: [], loading: [] };
    const nativeDefaults = request.query.runtimes === "1" ? agentRuntimes.settings.defaultModel() : undefined;
    const nativeDefault = nativeDefaults ? findAgentModel(agents.models, nativeDefaults.model) : undefined;
    return {
      models: [...models.map(summary), ...agents.models],
      ...(agents.loading.length ? { loadingRuntimes: agents.loading } : {}),
      ...(hidden.length ? { hiddenModels: hidden.map(summary) } : {}),
      ...(nativeDefault ? { defaultModel: { provider: nativeDefault.provider, id: nativeDefault.id }, ...(nativeDefaults?.nativeReasoningLevel ? { defaultNativeReasoningLevel: nativeDefaults.nativeReasoningLevel } : {}) } : defaultModel ? { defaultModel: { provider: defaultModel.provider, id: defaultModel.id } } : {}),
      defaultReasoningLevel: defaultReasoningLevel(dataDirectory, piAgentDirectory),
    };
  });

  app.put<{ Body: UpdateAgentDefaultsRequest }>("/models/default", async (request, reply) => {
    if (!isUpdateAgentDefaultsRequest(request.body)) {
      return reply.code(400).send({ error: "Invalid agent defaults" });
    }
    if (isAgentRuntimeId(request.body.model.provider)) {
      if (request.body.reasoningLevel !== undefined) return reply.code(400).send({ error: "Use nativeReasoningLevel for a coding agent's model" });
      const native = await agentRuntimes.model(request.body.model.provider, request.body.model.id);
      if (!native) return reply.code(400).send({ error: "Model is not available" });
      const level = request.body.nativeReasoningLevel;
      if (level && !native.nativeReasoningLevels?.includes(level)) return reply.code(400).send({ error: "Reasoning level is not available for this model" });
      await agentRuntimes.settings.setDefaultModel({ model: { provider: request.body.model.provider, id: native.id }, ...(level ? { nativeReasoningLevel: level } : {}) });
      return reply.code(204).send();
    }
    if (request.body.nativeReasoningLevel !== undefined) return reply.code(400).send({ error: "Native reasoning is only available for coding agents" });
    if (request.body.reasoningLevel === undefined) return reply.code(400).send({ error: "Invalid agent defaults" });
    if (!providerEnabled(request.body.model.provider)) return reply.code(400).send({ error: "Provider is disabled" });
    const model = await availableModel(request.body.model.provider, request.body.model.id);
    if (!model) return reply.code(400).send({ error: "Model is not available" });
    if (!supportedReasoningLevels(model).includes(request.body.reasoningLevel)) {
      return reply.code(400).send({ error: "Reasoning level is not available for this model" });
    }
    const settings = SettingsManager.create(dataDirectory, piAgentDirectory);
    settings.setDefaultModelAndProvider(model.provider, model.id);
    settings.setDefaultThinkingLevel(request.body.reasoningLevel);
    await settings.flush();
    const failure = settings.drainErrors()[0];
    if (failure) throw failure.error;
    await agentRuntimes.settings.setDefaultModel(undefined);
    return reply.code(204).send();
  });

  const providerSummaries = async () => {
    const [piProviders, customProviders] = await Promise.all([
      modelAuth.providers(),
      providerModelSettings.customProviderCatalog(),
    ]);
    const customModels = new Map(customProviders.map((provider) => [provider.id, provider]));
    const customImageProviders = new Set(customProviders
      .filter((provider) => CUSTOM_IMAGE_MODEL_APIS.some((api) => api === provider.api)).map((provider) => provider.id));
    const image = openAIImages.get();
    const providers = piProviders
      .map((provider) => {
        const custom = customModels.get(provider.id);
        const imageConfigured = provider.id === "openai" && (image.mode === "separate" ? image.configured : image.mode === "connection" && provider.configured && provider.credentialType !== "oauth");
        const configured = provider.configured || imageConfigured;
        return {
          ...provider,
          configured,
          ...(provider.id === "openai" ? { languageConfigured: provider.configured, imageConfigured } : {}),
          enabled: providerEnabled(provider.id),
          custom: providerModelSettings.isCustom(provider.id),
          apiSource: (custom ? !directAPI(custom) : ["openrouter", "vercel-ai-gateway", "opencode", "opencode-go", "huggingface", "github-copilot", "cloudflare-ai-gateway"].includes(provider.id)
            || (provider.id === "anthropic" && anthropicEndpointRegistered && new URL(process.env.ANTHROPIC_BASE_URL!).origin !== "https://api.anthropic.com")
            || (provider.id === "openai" && (!!openAIEndpoint.override() || (image.mode === "separate" && new URL(image.baseUrl).origin !== "https://api.openai.com")))) ? "relay" as const : "official" as const,
          ...(custom?.preset ? { preset: custom.preset } : {}),
          status: configured ? "connected" as const : "not_configured" as const,
          capabilities: custom?.modelConfigurationVersion === 2
            ? [...new Set(custom.models.flatMap(modelUsageList))]
            : provider.id === "openrouter"
            ? ["language", "image", "video"] as const
            : provider.id === "openai" || customImageProviders.has(provider.id) ? ["language", "image"] as const : ["language"] as const,
        };
      })
      .sort((left, right) => left.name.localeCompare(right.name));
    const directProviders = [...SEEDANCE_PROVIDER_IDS.map((providerId) => {
      const definition = SEEDANCE_PROVIDERS[providerId];
      const configured = seedanceSettings.get(providerId).configured;
      return {
        id: definition.id,
        name: definition.name,
        configured,
        enabled: providerEnabled(providerId),
        custom: false,
        status: configured ? "connected" as const : "not_configured" as const,
        methods: [{ type: "api_key" as const, label: `${definition.name} API key` }],
        credentialType: "api_key" as const,
        capabilities: providerId === "volcengine-ark" ? ["image", "video"] as const : ["video"] as const,
      };
    }), ...MINIMAX_PROVIDER_IDS.map((providerId) => {
      const definition = MINIMAX_PROVIDERS[providerId];
      const configured = minimaxSettings.get(providerId).configured;
      return {
        id: definition.id,
        name: definition.name,
        configured,
        enabled: providerEnabled(providerId),
        custom: false,
        status: configured ? "connected" as const : "not_configured" as const,
        methods: [{ type: "api_key" as const, label: `${definition.name} API key` }],
        credentialType: "api_key" as const,
        capabilities: ["video"] as const,
      };
    }), {
      id: "volcengine-tts",
      name: DOUBAO_SPEECH_PROVIDER_NAME,
      configured: volcengineTtsSettings.get().configured,
      enabled: providerEnabled("volcengine-tts"),
      custom: false,
      status: volcengineTtsSettings.get().configured ? "connected" as const : "not_configured" as const,
      methods: [{ type: "api_key" as const, label: `${DOUBAO_SPEECH_PROVIDER_NAME} API key` }],
      credentialType: "api_key" as const,
      capabilities: ["audio"] as const,
    }, {
      id: "volcengine-seed-audio",
      name: DOUBAO_SEED_AUDIO_PROVIDER_NAME,
      configured: volcengineSeedAudioSettings.get().configured,
      enabled: providerEnabled("volcengine-seed-audio"),
      custom: false,
      status: volcengineSeedAudioSettings.get().configured ? "connected" as const : "not_configured" as const,
      methods: [{ type: "api_key" as const, label: `${DOUBAO_SEED_AUDIO_PROVIDER_NAME} API key` }],
      credentialType: "api_key" as const,
      capabilities: ["audio"] as const,
    }];
    return [...providers, ...directProviders].sort((left, right) => left.name.localeCompare(right.name));
  };
  app.get("/settings/providers", providerSummaries);
  app.post<{ Body: AgentModelRef }>("/settings/models/check-screenplay", async (request, reply) => {
    if (!isAgentModelRef(request.body)) return reply.code(400).send({ error: "Invalid model" });
    const { provider, id } = request.body;
    if (!providerEnabled(provider)) return { result: "disabled" };
    try {
      const runtime = await getModelRuntime();
      if (!runtime.hasConfiguredAuth(provider)) return { result: "auth" };
      const model = resolveModel(runtime, runtime.getModel(provider, id));
      if (!model) return { result: "unavailable" };
      const text = await generateCreativeText(runtime, model,
        'Write a tiny scene at a station. Return JSON only: {"action":"one short action","choices":["one choice","a different choice"]}.', undefined, [], 512);
      let sample;
      try { sample = JSON.parse(text ?? ""); } catch { return { result: "format" }; }
      const ok = typeof sample?.action === "string" && sample.action.trim() &&
        Array.isArray(sample.choices) && sample.choices.length === 2 &&
        sample.choices.every((s: unknown) => typeof s === "string" && s.trim()) &&
        sample.choices[0].trim() !== sample.choices[1].trim();
      return { result: ok ? "ok" : "format" };
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "";
      return { result: /credentials were rejected/.test(message) ? "auth" :
        /permission was denied/.test(message) ? "unavailable" :
        /quota/.test(message) ? "quota" : /rate-limited/.test(message) ? "rate" :
        /timed out/.test(message) ? "timeout" : /output limit/.test(message) ? "format" : "failed" };
    }
  });
  registerOpenAIImageRoutes(app, openAIImages, imageConnection, options.modelDiscoveryFetch);
  app.get("/settings/onboarding", async () => {
    if (!onboarding.initialized) {
      const existingSetup = projects.list().length > 0 || (await providerSummaries())
        .some((provider) => ("languageConfigured" in provider ? provider.languageConfigured ?? provider.configured : provider.configured) && provider.capabilities.some((capability) => capability === "language"));
      // Installations from before onboarding have no flag. Preserve their normal startup.
      await onboarding.initialize(existingSetup
        ? { status: "completed", step: "connect" }
        : { status: "pending", step: "welcome" });
    }
    return onboarding.get();
  });
  app.put<{ Body: UpdateOnboardingRequest }>("/settings/onboarding", {
    schema: { body: {
      type: "object", additionalProperties: false, required: ["status", "step"],
      properties: { status: { enum: ["pending", "completed", "skipped"] }, step: { enum: ["welcome", "connect"] } },
    } },
  }, async (request, reply) => {
    if (request.body.status === "completed") {
      const runtime = await getModelRuntime();
      const available = resolveModels(runtime, (await runtime.getAvailable()).filter((model) => providerEnabled(model.provider)))
        .filter((model) => providerModelSettings.isVisible(model));
      if (!available.length) return reply.code(409).send({ error: "Connect a language model before completing setup." });
    }
    return onboarding.update(request.body);
  });
  app.patch<{ Params: { providerId: string }; Body: { enabled: boolean } }>("/settings/models/providers/:providerId/enabled", {
    schema: { body: { type: "object", additionalProperties: false, required: ["enabled"], properties: { enabled: { type: "boolean" } } } },
  }, async (request, reply) => {
    const provider = (await providerSummaries()).find((item) => item.id === request.params.providerId);
    if (!provider) return reply.code(404).send({ error: "Provider not found" });
    if (!provider.configured) return reply.code(400).send({ error: "Connect the provider before enabling it" });
    await providerModelSettings.setEnabled(provider.id, request.body.enabled);
    return { ...provider, enabled: request.body.enabled };
  });

  const saveCustomProvider = async (value: unknown, id: string) => {
    const runtime = await getModelRuntime();
    const catalog = customModelCatalog(runtime.getModels());
    const settings = normalizeCustomProvider(value, catalog);
    const previous = await providerModelSettings.customProvider(id, catalog);
    if (previous && settings.authentication === "api_key" && !settings.apiKey) {
      const trusted = apiEndpoints(previous);
      if ([...apiEndpoints(settings)].some(url => !trusted.has(url))) throw new Error("API 地址已更改，请重新输入 API Key / Re-enter API key for new endpoint");
    }
    if (settings.authentication === "api_key" && !settings.apiKey && (previous?.authentication !== "api_key" || !runtime.hasConfiguredAuth(id))) throw new Error("API key is required");
    try {
      await providerModelSettings.saveCustomProvider(id, settings, async () => {
        await runtime.refresh({ allowNetwork: false, providers: [id] });
        // Compatible local services accept an internal placeholder; users do not need a key.
        const apiKey = settings.authentication === "none" ? "ohmygame-local" : settings.apiKey;
        if (apiKey) await runtime.login(id, "api_key", { signal: new AbortController().signal, notify: () => {}, prompt: async () => apiKey });
      });
    } catch (cause) {
      await runtime.refresh({ allowNetwork: false });
      throw cause;
    }
    for (const project of projects.list()) agents.invalidateProjectSessions(project.id);
    return providerModelSettings.customProvider(id, customModelCatalog(runtime.getModels()));
  };

  app.post<{ Body: DiscoverProviderModelsRequest }>("/settings/models/providers/discover", async (request, reply) => {
    try {
      const runtime = await getModelRuntime();
      const catalog = customModelCatalog(runtime.getModels());
      let connection = request.body;
      if (connection?.providerId !== undefined) {
        if (typeof connection.providerId !== "string" || !providerModelSettings.isCustom(connection.providerId)) return reply.code(404).send({ error: "Custom provider not found" });
        if (connection.authentication === "api_key" && !connection.apiKey?.trim()) {
          const provider = await providerModelSettings.customProvider(connection.providerId, catalog);
          if (provider?.authentication === "api_key") {
            if (normalizeEndpoint(connection.baseUrl) !== normalizeEndpoint(provider.baseUrl)) throw new Error("API 地址已更改，请重新输入 API Key / Re-enter API key for new endpoint");
            connection = { ...connection, apiKey: (await runtime.getAuth(connection.providerId))?.auth?.apiKey };
          }
        }
      }
      return await discoverProviderModels(connection, options.modelDiscoveryFetch, catalog);
    }
    catch (cause) { return reply.code(400).send({ error: cause instanceof Error ? cause.message : String(cause) }); }
  });

  app.post("/settings/models/providers/custom", async (request, reply) => {
    try { return reply.code(201).send(await saveCustomProvider(request.body, `custom-${randomUUID()}`)); }
    catch (cause) { return reply.code(400).send({ error: cause instanceof Error ? cause.message : String(cause) }); }
  });
  app.get<{ Params: { providerId: string } }>("/settings/models/providers/:providerId/custom", async (request, reply) => {
    const { providerId } = request.params;
    const settings = await providerModelSettings.customProvider(providerId, customModelCatalog((await getModelRuntime()).getModels()));
    if (!settings) return reply.code(404).send({ error: "Custom provider not found" });
    return settings;
  });
  app.put<{ Params: { providerId: string } }>("/settings/models/providers/:providerId/custom", async (request, reply) => {
    if (!providerModelSettings.isCustom(request.params.providerId)) return reply.code(404).send({ error: "Custom provider not found" });
    try { return await saveCustomProvider(request.body, request.params.providerId); }
    catch (cause) { return reply.code(400).send({ error: cause instanceof Error ? cause.message : String(cause) }); }
  });
  const removeProvider = async (providerId: string) => {
    const runtime = await getModelRuntime();
    const seedance = isSeedanceProviderId(providerId);
    const minimax = isMinimaxProviderId(providerId);
    const volcengineTts = providerId === "volcengine-tts";
    const volcengineSeedAudio = providerId === "volcengine-seed-audio";
    if (!seedance && !minimax && !volcengineTts && !volcengineSeedAudio && !runtime.getProvider(providerId)) throw new ModelAuthError("Model provider not found", 404);
    const previousEndpoint = providerId === "openai" ? openAIEndpoint.override() : undefined;
    try {
      await providerModelSettings.removeProviderSettings(providerId, async () => {
        await runtime.refresh({ allowNetwork: false });
        if (previousEndpoint) await openAIEndpoint.update(openAIEndpoint.defaultBaseUrl);
        if (seedance) await seedanceSettings.clear(providerId);
        else if (minimax) await minimaxSettings.clear(providerId);
        else if (volcengineTts) await volcengineTtsSettings.clear();
        else if (volcengineSeedAudio) await volcengineSeedAudioSettings.clear();
        else await runtime.logout(providerId);
        await syncOpenAIEndpoint(runtime);
        if (providerId === "openai") await openAIImages.clear(false);
      });
    } catch (cause) {
      if (previousEndpoint) await openAIEndpoint.update(previousEndpoint);
      await runtime.refresh({ allowNetwork: false });
      await syncOpenAIEndpoint(runtime);
      throw cause;
    }
    for (const project of projects.list()) agents.invalidateProjectSessions(project.id);
  };
  app.delete<{ Params: { providerId: string } }>("/settings/models/providers/:providerId", async (request, reply) => {
    try {
      await removeProvider(request.params.providerId);
      return reply.code(204).send();
    } catch (cause) {
      if (cause instanceof ModelAuthError) return reply.code(cause.statusCode).send({ error: cause.message });
      throw cause;
    }
  });
  app.delete<{ Params: { providerId: string } }>("/settings/models/providers/:providerId/custom", async (request, reply) => {
    if (!providerModelSettings.isCustom(request.params.providerId)) return reply.code(404).send({ error: "Custom provider not found" });
    await removeProvider(request.params.providerId);
    return reply.code(204).send();
  });

  app.put<{ Params: { providerId: string }; Body: { apiKey: string } }>(
    "/settings/models/providers/:providerId/seedance-key",
    { schema: apiKeySettingsSchema },
    async (request, reply) => {
      if (!isSeedanceProviderId(request.params.providerId)) return reply.code(404).send({ error: "Seedance provider not found" });
      try { return await seedanceSettings.update(request.params.providerId, request.body.apiKey); }
      catch (cause) { return reply.code(400).send({ error: cause instanceof Error ? cause.message : String(cause) }); }
    },
  );
  app.delete<{ Params: { providerId: string } }>("/settings/models/providers/:providerId/seedance-key", async (request, reply) => {
    if (!isSeedanceProviderId(request.params.providerId)) return reply.code(404).send({ error: "Seedance provider not found" });
    await seedanceSettings.clear(request.params.providerId);
    return reply.code(204).send();
  });

  app.put<{ Params: { providerId: string }; Body: { apiKey: string } }>(
    "/settings/models/providers/:providerId/minimax-key",
    { schema: apiKeySettingsSchema },
    async (request, reply) => {
      if (!isMinimaxProviderId(request.params.providerId)) return reply.code(404).send({ error: "MiniMax provider not found" });
      try { return await minimaxSettings.update(request.params.providerId, request.body.apiKey); }
      catch (cause) { return reply.code(400).send({ error: cause instanceof Error ? cause.message : String(cause) }); }
    },
  );
  app.delete<{ Params: { providerId: string } }>("/settings/models/providers/:providerId/minimax-key", async (request, reply) => {
    if (!isMinimaxProviderId(request.params.providerId)) return reply.code(404).send({ error: "MiniMax provider not found" });
    await minimaxSettings.clear(request.params.providerId);
    return reply.code(204).send();
  });

  app.get("/settings/models/providers/volcengine-tts", async () => volcengineTtsSettings.get());
  app.put<{ Body: { apiKey?: string; defaultVoiceId?: string | null } }>("/settings/models/providers/volcengine-tts", { schema: { body: {
    type: "object", additionalProperties: false, minProperties: 1,
    properties: { apiKey: { type: "string", minLength: 1, maxLength: 10_000 }, defaultVoiceId: { anyOf: [{ type: "string", minLength: 1, maxLength: AUDIO_VOICE_ID_MAX_LENGTH, pattern: AUDIO_VOICE_ID_PATTERN }, { type: "null" }] } },
  } } }, async (request, reply) => {
    try { return await volcengineTtsSettings.update(request.body.apiKey, request.body.defaultVoiceId); }
    catch (cause) { return reply.code(400).send({ error: cause instanceof Error ? cause.message : String(cause) }); }
  });
  app.post<{ Body: { text: string; voiceId?: string; language?: string; style?: string; speed?: number } }>(
    "/settings/models/providers/volcengine-tts/preview",
    { schema: { body: {
      type: "object", additionalProperties: false, required: ["text"],
      properties: {
        text: { type: "string", minLength: 1, maxLength: 500 },
        voiceId: { type: "string", minLength: 1, maxLength: AUDIO_VOICE_ID_MAX_LENGTH, pattern: AUDIO_VOICE_ID_PATTERN },
        language: { type: "string", minLength: 1, maxLength: 40 },
        style: { type: "string", minLength: 1, maxLength: 500 },
        speed: { type: "number", minimum: -50, maximum: 100 },
      },
    } } },
    async (request, reply) => {
      try {
        const generated = await volcengineTtsProvider.generate({
          operation: "speech",
          model: { provider: "volcengine-tts", id: "seed-tts-2.0" },
          text: request.body.text,
          voiceId: request.body.voiceId,
          language: request.body.language,
          style: request.body.style,
          speed: request.body.speed,
          output: { format: "mp3", sampleRate: 24_000 },
        });
        reply.header("content-type", generated.mediaType);
        reply.header("cache-control", "no-store");
        if (generated.metadata?.providerRequestId) reply.header("x-provider-request-id", generated.metadata.providerRequestId);
        return reply.send(Buffer.from(generated.bytes));
      } catch (cause) {
        if (cause instanceof AudioGenerationError) return reply.code(cause.statusCode).send({ error: cause.message });
        throw cause;
      }
    },
  );
  app.delete("/settings/models/providers/volcengine-tts", async (_request, reply) => {
    await volcengineTtsSettings.clear();
    return reply.code(204).send();
  });

  app.get("/settings/models/providers/volcengine-seed-audio", async () => volcengineSeedAudioSettings.get());
  app.put<{ Body: { apiKey: string } }>("/settings/models/providers/volcengine-seed-audio", { schema: apiKeySettingsSchema }, async (request, reply) => {
    try { return await volcengineSeedAudioSettings.update(request.body.apiKey); }
    catch (cause) { return reply.code(400).send({ error: cause instanceof Error ? cause.message : String(cause) }); }
  });
  app.delete("/settings/models/providers/volcengine-seed-audio", async (_request, reply) => {
    await volcengineSeedAudioSettings.clear();
    return reply.code(204).send();
  });

  app.get("/settings/models/providers/openai/endpoint", async () => openAIEndpoint.get());

  const supportsResponsesTransport = async (providerId: string) => providerId === "openai"
    || (await providerModelSettings.customProvider(providerId))?.api === "openai-responses"
    || (await getModelRuntime()).getModels(providerId).some((model) => model.api === "openai-responses");
  app.get<{ Params: { providerId: string } }>("/settings/models/providers/:providerId/transport", async (request, reply) => {
    if (!await supportsResponsesTransport(request.params.providerId)) return reply.code(404).send({ error: "Responses provider not found" });
    return { mode: providerModelSettings.responsesTransport(request.params.providerId) };
  });
  app.put<{ Params: { providerId: string }; Body: ResponsesTransportSettings }>("/settings/models/providers/:providerId/transport", {
    schema: { body: { type: "object", additionalProperties: false, required: ["mode"], properties: { mode: { type: "string", enum: [...RESPONSES_TRANSPORT_MODES] } } } },
  }, async (request, reply) => {
    if (!await supportsResponsesTransport(request.params.providerId)) return reply.code(404).send({ error: "Responses provider not found" });
    try {
      await providerModelSettings.setResponsesTransport(request.params.providerId, request.body.mode);
      return { mode: providerModelSettings.responsesTransport(request.params.providerId) };
    }
    catch (cause) { return reply.code(400).send({ error: cause instanceof Error ? cause.message : String(cause) }); }
  });

  const hasModelProvider = async (runtime: ModelRuntime, id: string) => Boolean(runtime.getProvider(id));
  const providerModels = async (runtime: ModelRuntime, providerId: string): Promise<ProviderModelSettings> => {
    const catalog = providerModelSettings.isCustom(providerId) ? customModelCatalog(runtime.getModels()) : new Map();
    const models = runtime.getModels(providerId).map((model) => providerModelSettings.resolveModel(model, catalog));
    const customProvider = await providerModelSettings.customProvider(providerId, catalog);
    const custom = customProvider?.models ?? await providerModelSettings.customModels(providerId);
    return {
      models: customProvider ? customProvider.models.map((model) => ({
        provider: providerId, providerName: customProvider.name, id: model.id, name: model.name,
        reasoningLevels: modelUsages(model).language ? supportedReasoningLevels(models.find((candidate) => candidate.id === model.id) ?? model) : [],
        visible: providerModelSettings.isVisible({ provider: providerId, id: model.id }), custom: true, capabilities: modelUsageList(model),
      })) : models.map((model) => ({
        provider: model.provider, providerName: runtime.getProvider(providerId)?.name ?? providerId,
        id: model.id, name: model.name, reasoningLevels: supportedReasoningLevels(model),
        visible: providerModelSettings.isVisible(model), custom: custom.some((item) => item.id === model.id),
      })),
      defaultApi: customProvider?.api ?? models[0]?.api ?? "openai-completions",
      defaultBaseUrl: runtime.getProvider(providerId)?.baseUrl ?? models[0]?.baseUrl,
      canAddCustomModel: runtime.hasConfiguredAuth(providerId) && !runtime.isUsingOAuth(providerId),
    };
  };

  app.get<{ Params: { providerId: string } }>("/settings/models/providers/:providerId/models", async (request, reply) => {
    const runtime = await getModelRuntime();
    if (!await hasModelProvider(runtime, request.params.providerId)) return reply.code(404).send({ error: "Provider not found" });
    return providerModels(runtime, request.params.providerId);
  });

  app.put<{ Params: { providerId: string }; Body: { ids: string[]; visible: boolean } }>("/settings/models/providers/:providerId/models/visibility", {
    schema: { body: { type: "object", additionalProperties: false, required: ["ids", "visible"], properties: { ids: { type: "array", minItems: 1, maxItems: 10_000, items: { type: "string", minLength: 1, maxLength: 200 } }, visible: { type: "boolean" } } } },
  }, async (request, reply) => {
    const runtime = await getModelRuntime();
    const { providerId } = request.params;
    if (!await hasModelProvider(runtime, providerId)) return reply.code(404).send({ error: "Provider not found" });
    const custom = await providerModelSettings.customProvider(providerId);
    const known = new Set((await providerModels(runtime, providerId)).models.map((model) => model.id));
    if (request.body.ids.some((id) => !known.has(id))) return reply.code(400).send({ error: "Model not found" });
    if (request.body.visible && custom?.models.some((model) => request.body.ids.includes(model.id) && !modelUsageList(model).length)) return reply.code(400).send({ error: "Assign a use to the model before enabling it" });
    await providerModelSettings.setVisibility(providerId, request.body.ids, request.body.visible);
    return providerModels(runtime, providerId);
  });

  app.post<{ Params: { providerId: string } }>("/settings/models/providers/:providerId/models/custom", async (request, reply) => {
    const runtime = await getModelRuntime();
    const { providerId } = request.params;
    if (!await hasModelProvider(runtime, providerId)) return reply.code(404).send({ error: "Provider not found" });
    try {
      const settings = await providerModels(runtime, providerId);
      if (!settings.canAddCustomModel) return reply.code(400).send({ error: "Custom models require an API key connection" });
      const model = normalizeCustomProviderModel(request.body, settings.defaultApi, settings.defaultBaseUrl, customModelCatalog(runtime.getModels()));
      if (runtime.getModel(providerId, model.id)) return reply.code(409).send({ error: "A model with this ID already exists" });
      await providerModelSettings.addCustomModel(providerId, model);
      await providerModelSettings.setVisibility(providerId, [model.id], true);
      await runtime.refresh({ allowNetwork: false, providers: [providerId] });
      return reply.code(201).send(await providerModels(runtime, providerId));
    } catch (cause) { return reply.code(400).send({ error: cause instanceof Error ? cause.message : String(cause) }); }
  });

  app.delete<{ Params: { providerId: string; modelId: string } }>("/settings/models/providers/:providerId/models/custom/:modelId", async (request, reply) => {
    const runtime = await getModelRuntime();
    const { providerId, modelId } = request.params;
    if (!runtime.getProvider(providerId)) return reply.code(404).send({ error: "Provider not found" });
    try {
      await providerModelSettings.removeCustomModel(providerId, modelId);
      await runtime.refresh({ allowNetwork: false, providers: [providerId] });
      return providerModels(runtime, providerId);
    } catch (cause) { return reply.code(400).send({ error: cause instanceof Error ? cause.message : String(cause) }); }
  });

  app.put<{ Body: { baseUrl: string } }>(
    "/settings/models/providers/openai/endpoint",
    { schema: modelEndpointSchema },
    async (request, reply) => {
      try {
        const runtime = await getModelRuntime();
        const settings = await openAIEndpoint.update(request.body.baseUrl);
        await syncOpenAIEndpoint(runtime);
        return settings;
      } catch (cause) {
        return reply.code(400).send({ error: cause instanceof Error ? cause.message : String(cause) });
      }
    },
  );

  app.post<{ Params: { providerId: string }; Body: { method: ModelAuthMethod } }>(
    "/settings/models/providers/:providerId/login",
    { schema: modelAuthLoginSchema },
    async (request, reply) => {
      try {
        return reply.code(202).send({ operationId: await modelAuth.start(request.params.providerId, request.body.method) });
      } catch (cause) {
        if (cause instanceof ModelAuthError) return reply.code(cause.statusCode).send({ error: cause.message });
        throw cause;
      }
    },
  );

  app.post<{ Params: { operationId: string }; Body: { promptId: string; value: string } }>(
    "/settings/model-auth/:operationId/respond",
    { schema: modelAuthResponseSchema },
    async (request, reply) => {
      try {
        modelAuth.respond(request.params.operationId, request.body.promptId, request.body.value);
        return reply.code(204).send();
      } catch (cause) {
        if (cause instanceof ModelAuthError) return reply.code(cause.statusCode).send({ error: cause.message });
        throw cause;
      }
    },
  );

  app.delete<{ Params: { operationId: string } }>("/settings/model-auth/:operationId", async (request, reply) => {
    try {
      modelAuth.cancel(request.params.operationId);
      return reply.code(204).send();
    } catch (cause) {
      if (cause instanceof ModelAuthError) return reply.code(cause.statusCode).send({ error: cause.message });
      throw cause;
    }
  });

  app.delete<{ Params: { providerId: string } }>("/settings/models/providers/:providerId/credential", async (request, reply) => {
    try {
      await modelAuth.logout(request.params.providerId);
      return reply.code(204).send();
    } catch (cause) {
      if (cause instanceof ModelAuthError) return reply.code(cause.statusCode).send({ error: cause.message });
      throw cause;
    }
  });

  app.get("/image-models", async () => providerImages.models());
  app.get("/video-models", async () => providerVideos.models());
  app.get("/audio-models/catalog", async () => providerAudio.catalog());
  for (const [path, usage, generator] of [
    ["image-models", "image", providerImages], ["video-models", "video", providerVideos],
  ] as const) {
    app.get(`/${path}/catalog`, async () => generator.catalog());
    app.put<{ Body: AgentModelRef }>(`/${path}/default`, async (request, reply) => {
      if (!isAgentModelRef(request.body)) return reply.code(400).send({ error: "Invalid media model" });
      const catalog = await generator.catalog();
      if (!catalog.models.some((model) => model.provider === request.body.provider && model.id === request.body.id)) return reply.code(400).send({ error: "Media model is not available" });
      await providerModelSettings.setDefaultMediaModel(usage, request.body);
      return reply.code(204).send();
    });
    app.delete(`/${path}/default`, async (_request, reply) => {
      await providerModelSettings.setDefaultMediaModel(usage);
      return reply.code(204).send();
    });
  }
  app.post<{ Params: { projectId: string }; Body: CreateConversationRequest }>(
    "/projects/:projectId/conversations",
    async (request, reply) => {
      const project = projects.get(request.params.projectId);
      if (!project) return reply.code(404).send({ error: "Project not found" });
      if (!isCreateConversationRequest(request.body)) {
        return reply.code(400).send({ error: "Invalid conversation request" });
      }
      const defaults = agentRuntimes.settings.defaultModel();
      const defaultModel = !request.body?.model && defaults ? await agentRuntimes.model(defaults.model.provider, defaults.model.id) : undefined;
      const requestedModel = request.body?.model ?? (defaultModel ? defaults?.model : undefined);
      if (requestedModel && isAgentRuntimeId(requestedModel.provider)) {
        const agentModel = await agentRuntimes.model(requestedModel.provider, requestedModel.id);
        if (!agentModel) return reply.code(400).send({ error: "Model is not available" });
        if (request.body?.reasoningLevel !== undefined) return reply.code(400).send({ error: "Use nativeReasoningLevel for a coding agent's model" });
        const matchingDefaults = defaults?.model.provider === agentModel.provider && defaults.model.id === agentModel.id;
        const nativeLevel = request.body?.nativeReasoningLevel ?? (matchingDefaults ? defaults?.nativeReasoningLevel : undefined);
        if (nativeLevel && !agentModel.nativeReasoningLevels?.includes(nativeLevel)) {
          return reply.code(400).send({ error: "Reasoning level is not available for this model" });
        }
        const conversation = await conversations.create(project, { provider: agentModel.provider, id: agentModel.id });
        if (nativeLevel) conversations.setNativeReasoningLevel(project, conversation, agentModel, nativeLevel);
        return reply.code(201).send(conversation.summary);
      }
      if (request.body?.nativeReasoningLevel !== undefined) return reply.code(400).send({ error: "Native reasoning is only available for coding agents" });
      let selectedModel: RuntimeModel | undefined;
      if (requestedModel) {
        selectedModel = await availableModel(requestedModel.provider, requestedModel.id);
      } else {
        const runtime = await getModelRuntime();
        selectedModel = preferredAgentModel(
          resolveModels(runtime, (await runtime.getAvailable()).filter((model) => providerEnabled(model.provider) && providerModelSettings.isVisible(model))),
          undefined,
          options.personalModel ?? configuredDefaultModel(dataDirectory, piAgentDirectory),
        );
      }
      if (requestedModel && !selectedModel) {
        return reply.code(400).send({ error: "Model is not available" });
      }
      if (request.body?.reasoningLevel && selectedModel && !supportedReasoningLevels(selectedModel).includes(request.body.reasoningLevel)) {
        return reply.code(400).send({ error: "Reasoning level is not available for this model" });
      }
      const model = selectedModel ? { provider: selectedModel.provider, id: selectedModel.id } : undefined;
      const reasoningLevel = request.body?.reasoningLevel ?? (!requestedModel && selectedModel
        ? effectiveReasoningLevel(selectedModel, undefined, defaultReasoningLevel(dataDirectory, piAgentDirectory))
        : undefined);
      const conversation = await conversations.create(project, model, reasoningLevel);
      return reply.code(201).send(conversation.summary);
    },
  );

  app.get<{ Params: { projectId: string; imageId: string } }>("/projects/:projectId/conversation-images/:imageId", async (request, reply) => {
    if (!projects.get(request.params.projectId)) return reply.code(404).send({ error: "Project not found" });
    const image = await conversationImages.read(request.params.projectId, request.params.imageId);
    if (!image) return reply.code(404).send({ error: "Image not found" });
    return reply.header("content-type", image.mediaType)
      .header("cache-control", "private, max-age=86400, immutable").send(image.data);
  });

  app.get<{ Params: { projectId: string; conversationId: string }; Querystring: { reset?: string } }>(
    "/projects/:projectId/conversations/:conversationId",
    async (request, reply) => {
      const project = projects.get(request.params.projectId);
      if (!project) return reply.code(404).send({ error: "Project not found" });
      const conversation = await conversations.get(project, request.params.conversationId);
      if (!conversation) return reply.code(404).send({ error: "Conversation not found" });
      const modelRef = await conversations.model(project, conversation);
      const planState = await conversations.planState(project, conversation);
      agents.restorePlanState(conversation, planState);
      const agentRuntime = modelRef && isAgentRuntimeId(modelRef.provider) ? modelRef.provider : undefined;
      const runtime = modelRef && !agentRuntime ? await getModelRuntime() : undefined;
      const model = runtime && modelRef ? resolveModel(runtime, runtime.getModel(modelRef.provider, modelRef.id)) : undefined;
      // A coding agent's models load from its CLI; a slow one leaves the level to the picker rather than delay the conversation.
      const agentModel = agentRuntime && modelRef ? await Promise.race([agentRuntimes.model(agentRuntime, modelRef.id), new Promise<undefined>((resolve) => setTimeout(resolve, 2_000))]) : undefined;
      const storedLevel = model || agentModel ? await conversations.reasoningLevel(project, conversation) : undefined;
      const fallbackLevel = defaultReasoningLevel(project.workspacePath, piAgentDirectory);
      const nativeStoredLevel = agentRuntime && modelRef ? await conversations.nativeReasoningLevel(project, conversation, modelRef) : undefined;
      // Slow discovery must not erase a persisted choice in the initial UI state.
      const nativeLevel = agentModel ? nativeEffort(agentModel, nativeStoredLevel) : nativeStoredLevel;
      const settings = {
        ...(modelRef ? { model: modelRef } : {}),
        ...(model ? { reasoningLevel: effectiveReasoningLevel(model, storedLevel, fallbackLevel) } : {}),
        ...(nativeLevel ? { nativeReasoningLevel: nativeLevel } : {}),
      };
      // Cache reads revalidate after earlier readers settle. Retry only when a
      // run or a delayed turn end changed during this read, so the response's
      // event cursor cannot skip checkpoint metadata missing from its branch.
      let branch: SessionEntry[];
      let run = agents.activeStart(project.id, conversation.summary.id);
      let ends = agents.turnEndsRecorded(project.id, conversation.summary.id);
      for (;;) {
        branch = (await conversations.view(project, conversation)).getBranch();
        const now = agents.activeStart(project.id, conversation.summary.id);
        const endsNow = agents.turnEndsRecorded(project.id, conversation.summary.id);
        if ((!run || run.id === now?.id) && ends === endsNow) break;
        run = now;
        ends = endsNow;
      }
      // Capture live state and its cursor together after all asynchronous reads.
      const currentRun = agents.activeStart(project.id, conversation.summary.id);
      const activeItems = agents.activeItems(project.id, conversation.summary.id);
      const activePlanState = agents.planState(conversation);
      // The end of an earlier turn is kept whatever its time: it is written when a run is over, in the very
      // millisecond in which a message that waited for that starts the next run.
      const before = (entry: SessionEntry) => !currentRun || entry.timestamp < currentRun.timestamp || (entry.type === "custom" && (entry.customType === TURN_END_ENTRY || entry.customType === CHECKPOINT_UNDONE_ENTRY));
      const loadedItems = [
        ...conversationItems(branch.filter(before), !currentRun),
        // A reset must be a complete snapshot. Replaying from the active turn's
        // start is unsafe once a chat produces more events than the replay buffer.
        ...(currentRun ? activeItems : []),
      ].map((item) => conversationImages.item(project.id, item));
      return {
        conversation: conversation.summary,
        agent: agents.agentState(conversation),
        settings,
        plan: activePlanState,
        turns: groupThreadItems(
          conversation.summary.id,
          loadedItems,
          agents.activeTurnId(project.id, conversation.summary.id),
        ),
        cursor: events.cursor(),
        pendingPrompts: agents.pendingPrompts(project.id, conversation.summary.id).map((prompt) => ({
          ...prompt, images: prompt.images.map((image) => conversationImages.project(project.id, image)),
        })),
      } satisfies ConversationDetail;
    },
  );

  app.get<{ Params: { projectId: string; conversationId: string } }>(
    "/projects/:projectId/conversations/:conversationId/capabilities",
    async (request, reply) => {
      const project = projects.get(request.params.projectId);
      if (!project) return reply.code(404).send({ error: "Project not found" });
      const conversation = await conversations.get(project, request.params.conversationId);
      if (!conversation) return reply.code(404).send({ error: "Conversation not found" });
      const [catalog, skills] = await Promise.all([
        plugins.list(),
        agents.skills(project, conversation),
      ]);
      return {
        plugins: enabledPluginMentions(catalog.plugins),
        skills,
      } satisfies ConversationCapabilities;
    },
  );

  app.delete<{ Params: { projectId: string; conversationId: string } }>(
    "/projects/:projectId/conversations/:conversationId",
    async (request, reply) => {
      const project = projects.get(request.params.projectId);
      if (!project) return reply.code(404).send({ error: "Project not found" });
      const conversation = await conversations.get(project, request.params.conversationId);
      if (!conversation) return reply.code(404).send({ error: "Conversation not found" });
      try {
        await agents.deleteConversation(project.id, conversation.summary.id, () => conversations.delete(project, conversation));
      } catch (cause) {
        return reply.code(409).send({ error: cause instanceof Error ? cause.message : String(cause) });
      }
      events.publish(project.id, "conversation.deleted", { conversationId: conversation.summary.id });
      return reply.code(204).send();
    },
  );

  app.patch<{ Params: { projectId: string; conversationId: string }; Body: RenameConversationRequest }>(
    "/projects/:projectId/conversations/:conversationId",
    { schema: renameConversationSchema },
    async (request, reply) => {
      const project = projects.get(request.params.projectId);
      if (!project) return reply.code(404).send({ error: "Project not found" });
      try {
        const conversation = await conversations.rename(project, request.params.conversationId, request.body.title);
        if (conversation) publishConversationRenamed(conversation);
        return conversation ?? reply.code(404).send({ error: "Conversation not found" });
      } catch (cause) {
        return reply.code(400).send({ error: cause instanceof Error ? cause.message : String(cause) });
      }
    },
  );

  app.put<{ Params: { projectId: string; conversationId: string }; Body: SetConversationModelRequest }>(
    "/projects/:projectId/conversations/:conversationId/model",
    { schema: setConversationModelSchema },
    async (request, reply) => {
      const project = projects.get(request.params.projectId);
      if (!project) return reply.code(404).send({ error: "Project not found" });
      const conversation = await conversations.get(project, request.params.conversationId);
      if (!conversation) return reply.code(404).send({ error: "Conversation not found" });
      const agentModel = isAgentRuntimeId(request.body.provider) ? await agentRuntimes.model(request.body.provider, request.body.id) : undefined;
      const model = agentModel ? undefined : await availableModel(request.body.provider, request.body.id);
      if (!model && !agentModel) return reply.code(400).send({ error: "Model is not available" });
      try {
        const persist = () => conversations.setModel(project, conversation, request.body);
        // A session runs one agent: moving to or from a coding agent starts the next message in a new session.
        const current = agents.sessionRuntime(project.id, conversation.summary.id);
        if (agentModel || current) await agents.replaceSession(project.id, conversation.summary.id, persist);
        else await agents.setModel(project.id, conversation.summary.id, model!, persist);
        if (conversation.summary.messageCount > 0) {
          const itemId = randomUUID();
          events.publish(project.id, "conversation.model.changed", {
            item: {
              id: itemId,
              turnId: itemId,
              type: "modelChange",
              model: request.body,
              name: agentModel?.name ?? model!.name,
            },
          }, { conversationId: conversation.summary.id, turnId: itemId });
        }
        if (agentModel) {
          const effort = nativeEffort(agentModel, await conversations.nativeReasoningLevel(project, conversation, agentModel));
          return { model: request.body, ...(effort ? { nativeReasoningLevel: effort } : {}) } satisfies ConversationAgentSettings;
        }
        const levels = supportedReasoningLevels(model!);
        const stored = await conversations.reasoningLevel(project, conversation);
        const fallback = defaultReasoningLevel(project.workspacePath, piAgentDirectory);
        return {
          model: request.body,
          ...(levels.length ? { reasoningLevel: clampReasoningLevel(stored ?? fallback, levels) } : {}),
        } satisfies ConversationAgentSettings;
      } catch (cause) {
        return reply.code(409).send({ error: cause instanceof Error ? cause.message : String(cause) });
      }
    },
  );

  app.put<{ Params: { projectId: string; conversationId: string }; Body: SetConversationReasoningRequest }>(
    "/projects/:projectId/conversations/:conversationId/reasoning",
    { schema: setConversationReasoningSchema },
    async (request, reply) => {
      const project = projects.get(request.params.projectId);
      if (!project) return reply.code(404).send({ error: "Project not found" });
      const conversation = await conversations.get(project, request.params.conversationId);
      if (!conversation) return reply.code(404).send({ error: "Conversation not found" });
      const modelRef = await conversations.model(project, conversation);
      if (!modelRef) return reply.code(409).send({ error: "Select a model before changing reasoning" });
      if (isAgentRuntimeId(modelRef.provider)) {
        const model = await agentRuntimes.model(modelRef.provider, modelRef.id);
        if (!model?.nativeReasoningLevels?.includes(request.body.level)) return reply.code(400).send({ error: "Reasoning level is not available for this model" });
        try {
          await agents.replaceSession(project.id, conversation.summary.id, () => conversations.setNativeReasoningLevel(project, conversation, model, request.body.level));
          return { level: request.body.level };
        } catch (cause) { return reply.code(409).send({ error: cause instanceof Error ? cause.message : String(cause) }); }
      }
      const model = await availableModel(modelRef.provider, modelRef.id);
      const level = parseReasoningLevel(request.body.level);
      if (!model || !level || !supportedReasoningLevels(model).includes(level)) return reply.code(400).send({ error: "Reasoning level is not available for this model" });
      try {
        const active = await agents.setReasoningLevel(project.id, conversation.summary.id, level, () => {
          conversations.setReasoningLevel(project, conversation, level);
        });
        return { level: active ?? level };
      } catch (cause) {
        return reply.code(409).send({ error: cause instanceof Error ? cause.message : String(cause) });
      }
    },
  );

  app.post<{ Params: { projectId: string }; Body: ProjectRunSettings }>("/projects/:projectId/preview/inspect", { schema: runSettingsSchema }, async (request, reply) => {
    const project = projects.get(request.params.projectId);
    if (!project) return reply.code(404).send({ error: "Project not found" });
    try { validatePreviewSettings(request.body); } catch (cause) { return reply.code(400).send({ error: (cause as Error).message }); }
    return inspectPreviewConfiguration({ ...project, ...request.body, packageManager: request.body.packageManager });
  });
  app.delete<{ Params: { projectId: string } }>("/projects/:projectId/preview", async (request, reply) => {
    const project = projects.get(request.params.projectId);
    if (!project) return reply.code(404).send({ error: "Project not found" });
    await previews.stop(project);
    return { preview: project.preview };
  });
  app.put<{ Params: { projectId: string; leaseId: string }; Body: { automatic?: boolean; paused?: boolean } }>(
    "/projects/:projectId/preview/leases/:leaseId",
    { schema: { params: { type: "object", required: ["projectId", "leaseId"], properties: { projectId: { type: "string" }, leaseId: { type: "string", pattern: "^[a-zA-Z0-9-]{1,100}$" } } }, body: { type: "object", additionalProperties: false, properties: { automatic: { type: "boolean" }, paused: { type: "boolean" } } } } },
    async (request, reply) => {
      const project = projects.get(request.params.projectId);
      if (!project) return reply.code(404).send({ error: "Project not found" });
      previews.acquire(project, `editor:${request.params.leaseId}`, request.body.automatic, request.body.paused);
      return { preview: project.preview };
    },
  );
  app.delete<{ Params: { projectId: string; leaseId: string } }>("/projects/:projectId/preview/leases/:leaseId", async (request, reply) => {
    const project = projects.get(request.params.projectId);
    if (!project) return reply.code(404).send({ error: "Project not found" });
    previews.release(project, `editor:${request.params.leaseId}`);
    return reply.code(204).send();
  });

  app.post<{ Params: { projectId: string }; Querystring: { reuse?: string; reinstall?: string } }>("/projects/:projectId/preview", async (request, reply) => {
    const project = projects.get(request.params.projectId);
    if (!project) return reply.code(404).send({ error: "Project not found" });
    const reuse = request.query.reuse === "1";
    if (reuse && !isWebRuntimeProjectType(project.type)) return reply.code(409).send({ error: "Play requires a Web Game or General Game project." });
    try {
      const url = await (reuse ? previews.ensureStarted(project) : previews.start(project, request.query.reinstall === "1"));
      return { url, title: project.name };
    } catch (cause) {
      if (cause instanceof PreviewCancelledError) return reply.code(409).send({ error: cause.message, code: "PREVIEW_CANCELLED" });
      if (cause instanceof ProjectWorkspaceError) return reply.code(409).send({ error: cause.message });
      return reply.code(503).send({ error: cause instanceof Error ? cause.message : String(cause) });
    }
  });

  app.post<{ Params: { projectId: string }; Querystring: { batchId: string; name: string; relativePath?: string }; Body: AsyncIterable<Buffer | string> }>(
    "/projects/:projectId/attachments",
    {
      schema: {
        querystring: {
          type: "object",
          additionalProperties: false,
          required: ["batchId", "name"],
          properties: {
            batchId: { type: "string", pattern: "^[a-fA-F0-9-]{36}$" },
            name: { type: "string", minLength: 1, maxLength: 255 },
            relativePath: { type: "string", minLength: 1, maxLength: 1_000 },
          },
        },
      },
    },
    async (request, reply) => {
      const project = projects.get(request.params.projectId);
      if (!project) return reply.code(404).send({ error: "Project not found" });
      try {
        return reply.code(201).send(await attachments.store(project, {
          batchId: request.query.batchId,
          name: request.query.name,
          relativePath: request.query.relativePath,
          contents: request.body,
        }));
      } catch (cause) {
        const error = cause instanceof Error ? cause.message : String(cause);
        return reply.code(cause instanceof AgentAttachmentError ? cause.statusCode : 500).send({ error });
      }
    },
  );

  app.post<{ Params: { projectId: string; conversationId: string }; Body: PromptRequest }>(
    "/projects/:projectId/conversations/:conversationId/turns",
    { schema: promptSchema, bodyLimit: Number.MAX_SAFE_INTEGER },
    async (request, reply) => {
      const project = projects.get(request.params.projectId);
      if (!project) return reply.code(404).send({ error: "Project not found" });
      const conversation = await conversations.get(project, request.params.conversationId);
      if (!conversation) return reply.code(404).send({ error: "Conversation not found" });
      const selectedModel = await conversations.model(project, conversation);
      if (selectedModel && !modelProviderEnabled(selectedModel.provider)) return reply.code(409).send({ error: "The selected provider is disabled. Enable it in Settings to continue." });
      if (!request.body?.prompt?.trim() && !request.body?.images?.length && !request.body?.attachments?.length) return reply.code(400).send({ error: "Prompt or attachment is required" });
      let mentions;
      try {
        mentions = await plugins.validateMentions(request.body.mentions ?? []);
        if (mentions.some((mention) => !hasPluginMentionToken(request.body.prompt, mention))) {
          return reply.code(400).send({ error: "Plugin mention is missing from the prompt" });
        }
      } catch (cause) {
        return reply.code(400).send({ error: cause instanceof Error ? cause.message : String(cause) });
      }
      let references;
      try {
        references = await Promise.all((request.body.references ?? []).map(async (reference) => ({
          type: reference.type,
          path: await validateWorkspaceFile(project.workspacePath, reference.path),
        })));
      } catch (cause) {
        if (cause instanceof WorkspaceError) return reply.code(400).send({ error: cause.message });
        throw cause;
      }
      const contexts = (request.body.contexts ?? []).filter((context) => context.kind !== "design-document");
      if (request.body.contexts?.some((context) => context.kind === "design-document")) {
        try {
          const documentPath = references.find((reference) => /^canvas\/documents\/[a-zA-Z0-9_-]{1,100}\.md$/.test(reference.path))?.path;
          const detail = await canvasStore.read(project.id, documentPath?.split("/").at(-1)?.slice(0, -3));
          if (!detail) throw new CanvasError("This project does not have a game design document yet", 404);
          contexts.push(gameDesignReference(detail));
          const source = `canvas/documents/${detail.document.id}.md`;
          if (!references.some((reference) => reference.path === source)) references.push({ type: "workspace-file", path: source });
        } catch (cause) {
          return reply.code(cause instanceof CanvasError ? cause.statusCode : 500).send({ error: cause instanceof Error ? cause.message : String(cause) });
        }
      }
      let resolvedAttachments;
      try {
        resolvedAttachments = await Promise.all((request.body.attachments ?? []).map((attachment) => attachments.resolve(project, attachment)));
      } catch (cause) {
        const error = cause instanceof Error ? cause.message : String(cause);
        return reply.code(cause instanceof AgentAttachmentError ? cause.statusCode : 400).send({ error });
      }
      let attachmentImages: PromptImage[];
      try {
        attachmentImages = (await Promise.all(resolvedAttachments.map((attachment) => attachments.promptImage(attachment))))
          .flatMap((image) => image ? [image] : []);
      } catch (cause) {
        return reply.code(400).send({ error: cause instanceof Error ? cause.message : String(cause) });
      }
      try {
        await Promise.all([...(request.body.images ?? []), ...attachmentImages].map((image, index) => (
          addConversationImageToProject(library, projects, project.id, image, index)
        )));
      } catch (cause) {
        const statusCode = cause instanceof AssetLibraryError ? cause.statusCode : 400;
        return reply.code(statusCode).send({ error: cause instanceof Error ? cause.message : String(cause) });
      }
      let turn;
      try {
        await checkpoints.assertUsable(project);
        if (project.type === "interactive-story" && request.body.prompt.startsWith(SCREENPLAY_CONTINUATION_REQUEST)) {
          const { tree } = await readPlayableStoryTree(project.workspacePath);
          if (tree) contexts.push({ kind: "playable-node", label: "Screenplay", text: screenplayContinuationContext(tree) });
        }
        await projects.touch(project.id);
        turn = agents.prompt(
          project,
          conversation,
          request.body.prompt,
          references,
          [...(request.body.images ?? []), ...attachmentImages],
          request.body.mode ?? "normal",
          mentions,
          undefined,
          `${attachments.promptContext(project, resolvedAttachments)}${promptContextBlock(contexts, undefined, request.body.replyLanguage)}`,
          attachments.conversationAttachments(resolvedAttachments),
        );
      } catch (cause) {
        return reply.code(409).send({ error: cause instanceof Error ? cause.message : String(cause) });
      }
      try {
        await attachments.claim(project, resolvedAttachments);
      } catch (cause) {
        request.log.warn({ err: cause }, "failed to retain agent attachments");
      }
      if (turn.queued) {
        try {
          await turn.result;
        } catch (cause) {
          return reply.code(409).send({ error: cause instanceof Error ? cause.message : String(cause) });
        }
      }
      const titled = conversations.setInitialTitle(project, conversation.summary.id, request.body.prompt);
      if (titled) publishConversationRenamed(titled);
      const namingPrompt = mentions.reduce((prompt, mention) => prompt.replaceAll(pluginMentionToken(mention), " "), request.body.prompt);
      projectNaming.start(project, namingPrompt, selectedModel);
      return reply.code(202).send({ turnId: turn.turnId, queued: turn.queued });
    },
  );

  app.post<{ Params: { projectId: string; conversationId: string }; Body: { instructions?: string } }>(
    "/projects/:projectId/conversations/:conversationId/compact",
    {
      schema: {
        body: {
          type: "object",
          additionalProperties: false,
          properties: { instructions: { type: "string", maxLength: 4_000 } },
        },
      },
    },
    async (request, reply) => {
      const project = projects.get(request.params.projectId);
      if (!project) return reply.code(404).send({ error: "Project not found" });
      const conversation = await conversations.get(project, request.params.conversationId);
      if (!conversation) return reply.code(404).send({ error: "Conversation not found" });
      const selectedModel = await conversations.model(project, conversation);
      if (selectedModel && !modelProviderEnabled(selectedModel.provider)) return reply.code(409).send({ error: "The selected provider is disabled. Enable it in Settings to continue." });
      try {
        const turn = await agents.compact(project, conversation, request.body?.instructions?.trim() || undefined);
        await turn.result;
        return reply.code(204).send();
      } catch (cause) {
        return reply.code(409).send({ error: cause instanceof Error ? cause.message : String(cause) });
      }
    },
  );

  app.get<{ Params: { projectId: string; conversationId: string } }>(
    "/projects/:projectId/conversations/:conversationId/context-usage",
    async (request, reply) => {
      const project = projects.get(request.params.projectId);
      if (!project) return reply.code(404).send({ error: "Project not found" });
      const conversation = await conversations.get(project, request.params.conversationId);
      if (!conversation) return reply.code(404).send({ error: "Conversation not found" });
      try {
        return { contextUsage: await agents.contextUsage(project, conversation) };
      } catch (cause) {
        return reply.code(409).send({ error: cause instanceof Error ? cause.message : String(cause) });
      }
    },
  );

  app.post<{ Params: { projectId: string; conversationId: string } }>(
    "/projects/:projectId/conversations/:conversationId/plan/approve",
    async (request, reply) => {
      const project = projects.get(request.params.projectId);
      if (!project) return reply.code(404).send({ error: "Project not found" });
      const conversation = await conversations.get(project, request.params.conversationId);
      if (!conversation) return reply.code(404).send({ error: "Conversation not found" });
      const selectedModel = await conversations.model(project, conversation);
      if (selectedModel && !modelProviderEnabled(selectedModel.provider)) return reply.code(409).send({ error: "The selected provider is disabled. Enable it in Settings to continue." });
      agents.restorePlanState(conversation, await conversations.planState(project, conversation));
      try {
        const turn = await agents.approvePlan(project, conversation);
        return reply.code(202).send({ turnId: turn.turnId, queued: false });
      } catch (cause) {
        return reply.code(409).send({ error: cause instanceof Error ? cause.message : String(cause) });
      }
    },
  );

  app.delete<{ Params: { projectId: string; conversationId: string } }>(
    "/projects/:projectId/conversations/:conversationId/plan",
    async (request, reply) => {
      const project = projects.get(request.params.projectId);
      if (!project) return reply.code(404).send({ error: "Project not found" });
      const conversation = await conversations.get(project, request.params.conversationId);
      if (!conversation) return reply.code(404).send({ error: "Conversation not found" });
      agents.restorePlanState(conversation, await conversations.planState(project, conversation));
      try {
        await agents.cancelPlan(project, conversation);
        return reply.code(204).send();
      } catch (cause) {
        return reply.code(409).send({ error: cause instanceof Error ? cause.message : String(cause) });
      }
    },
  );

  app.post<{ Params: { projectId: string; conversationId: string } }>(
    "/projects/:projectId/conversations/:conversationId/plan/refine",
    async (request, reply) => {
      const project = projects.get(request.params.projectId);
      if (!project) return reply.code(404).send({ error: "Project not found" });
      const conversation = await conversations.get(project, request.params.conversationId);
      if (!conversation) return reply.code(404).send({ error: "Conversation not found" });
      agents.restorePlanState(conversation, await conversations.planState(project, conversation));
      try {
        await agents.refinePlan(project, conversation);
        return reply.code(204).send();
      } catch (cause) {
        return reply.code(409).send({ error: cause instanceof Error ? cause.message : String(cause) });
      }
    },
  );

  app.post<{ Params: { projectId: string; conversationId: string }; Body: AnswerQuestionnaireRequest }>(
    "/projects/:projectId/conversations/:conversationId/questionnaire",
    { schema: answerQuestionnaireSchema },
    async (request, reply) => {
      const project = projects.get(request.params.projectId);
      if (!project) return reply.code(404).send({ error: "Project not found" });
      const conversation = await conversations.get(project, request.params.conversationId);
      if (!conversation) return reply.code(404).send({ error: "Conversation not found" });
      try {
        agents.answerQuestionnaire(
          project.id,
          conversation.summary.id,
          request.body.requestId,
          request.body.answers,
          request.body.cancelled,
        );
        return reply.code(204).send();
      } catch (cause) {
        return reply.code(409).send({ error: cause instanceof Error ? cause.message : String(cause) });
      }
    },
  );

  app.post<{ Params: { projectId: string; conversationId: string; requestId: string }; Body: AnswerApprovalRequest }>(
    "/projects/:projectId/conversations/:conversationId/approvals/:requestId",
    { schema: answerApprovalSchema },
    async (request, reply) => {
      const project = projects.get(request.params.projectId);
      if (!project) return reply.code(404).send({ error: "Project not found" });
      const conversation = await conversations.get(project, request.params.conversationId);
      if (!conversation) return reply.code(404).send({ error: "Conversation not found" });
      try {
        agents.answerApproval(project.id, conversation.summary.id, request.params.requestId, request.body.decision);
        return reply.code(204).send();
      } catch (cause) {
        return reply.code(409).send({ error: cause instanceof Error ? cause.message : String(cause) });
      }
    },
  );

  app.get<{ Querystring: { recheck?: string } }>("/agent-runtimes", async (request) => agentRuntimes.statuses(request.query.recheck === "1"));

  app.patch<{ Params: { runtimeId: string }; Body: UpdateAgentRuntimeRequest }>("/agent-runtimes/:runtimeId", { schema: updateAgentRuntimeSchema }, async (request, reply) => {
    if (!isAgentRuntimeId(request.params.runtimeId)) return reply.code(404).send({ error: "Coding agent not found" });
    try {
      const status = await agentRuntimes.update(request.params.runtimeId, request.body);
      // Open conversations pick up how the agent runs with their next message.
      if (request.body.permissionMode !== undefined || request.body.isolateUserConfig !== undefined || request.body.binaryPath !== undefined) agents.releaseRuntimeSessions(request.params.runtimeId);
      return status;
    } catch (cause) {
      return reply.code(400).send({ error: cause instanceof Error ? cause.message : String(cause) });
    }
  });

  app.post<{ Params: { runtimeId: string } }>("/agent-runtimes/:runtimeId/recheck", async (request, reply) => {
    if (!isAgentRuntimeId(request.params.runtimeId)) return reply.code(404).send({ error: "Coding agent not found" });
    return agentRuntimes.status(request.params.runtimeId, true);
  });

  app.post<{ Params: { runtimeId: string } }>("/agent-runtimes/:runtimeId/login", async (request, reply) => {
    if (!isAgentRuntimeId(request.params.runtimeId)) return reply.code(404).send({ error: "Coding agent not found" });
    try {
      return await agentRuntimes.login(request.params.runtimeId);
    } catch (cause) {
      return reply.code(409).send({ error: cause instanceof Error ? cause.message : String(cause) });
    }
  });

  app.post(AGENT_RUNTIME_BRIDGE_PATH, { bodyLimit: 8 * 1024 * 1024 }, async (request, reply) => {
    const answer = await agentRuntimes.handleBridgeRequest(request.headers.authorization, request.body);
    if (answer.body === undefined) return reply.code(answer.status).send();
    return reply.code(answer.status).type("application/json").send(answer.body);
  });
  // Streamable HTTP clients may open an event stream; this server has nothing to push.
  app.get(AGENT_RUNTIME_BRIDGE_PATH, async (_request, reply) => reply.code(405).header("allow", "POST").send());
  app.delete(AGENT_RUNTIME_BRIDGE_PATH, async (_request, reply) => reply.code(405).header("allow", "POST").send());

  app.post<{ Params: { projectId: string; conversationId: string }; Body: ReviseLastPromptRequest }>(
    "/projects/:projectId/conversations/:conversationId/revise-last",
    { schema: reviseLastPromptSchema },
    async (request, reply) => {
      const project = projects.get(request.params.projectId);
      if (!project) return reply.code(404).send({ error: "Project not found" });
      const conversation = await conversations.get(project, request.params.conversationId);
      if (!conversation) return reply.code(404).send({ error: "Conversation not found" });
      const selectedModel = await conversations.model(project, conversation);
      if (selectedModel && !modelProviderEnabled(selectedModel.provider)) return reply.code(409).send({ error: "The selected provider is disabled. Enable it in Settings to continue." });
      if (!request.body.prompt.trim()) return reply.code(400).send({ error: "Prompt is required" });
      try {
        const turn = await agents.reviseLast(project, conversation, request.body.prompt, async (reference) => ({
          type: reference.type,
          path: await validateWorkspaceFile(project.workspacePath, reference.path),
        }));
        await projects.touch(project.id);
        return reply.code(202).send({ turnId: turn.turnId, queued: false });
      } catch (cause) {
        if (cause instanceof WorkspaceError) return reply.code(400).send({ error: cause.message });
        return reply.code(409).send({ error: cause instanceof Error ? cause.message : String(cause) });
      }
    },
  );

  app.delete<{ Params: { projectId: string; conversationId: string; turnId: string } }>(
    "/projects/:projectId/conversations/:conversationId/queue/:turnId",
    async (request, reply) => {
      const project = projects.get(request.params.projectId);
      if (!project) return reply.code(404).send({ error: "Project not found" });
      const conversation = await conversations.get(project, request.params.conversationId);
      if (!conversation) return reply.code(404).send({ error: "Conversation not found" });
      try {
        if (!(await agents.removePending(project.id, conversation.summary.id, request.params.turnId))) {
          return reply.code(409).send({ error: "Queued message has already started" });
        }
      } catch (cause) {
        return reply.code(409).send({ error: cause instanceof Error ? cause.message : String(cause) });
      }
      return reply.code(204).send();
    },
  );

  app.post<{ Params: { projectId: string; conversationId: string; turnId: string } }>(
    "/projects/:projectId/conversations/:conversationId/queue/:turnId/steer",
    async (request, reply) => {
      const project = projects.get(request.params.projectId);
      if (!project) return reply.code(404).send({ error: "Project not found" });
      const conversation = await conversations.get(project, request.params.conversationId);
      if (!conversation) return reply.code(404).send({ error: "Conversation not found" });
      try {
        if (!(await agents.steerPending(project.id, conversation.summary.id, request.params.turnId))) {
          return reply.code(409).send({ error: "Queued message has already started" });
        }
      } catch (cause) {
        return reply.code(409).send({ error: cause instanceof Error ? cause.message : String(cause) });
      }
      return reply.code(204).send();
    },
  );

  app.post<{ Params: { projectId: string; conversationId: string; turnId: string } }>(
    "/projects/:projectId/conversations/:conversationId/turns/:turnId/cancel",
    async (request, reply) => {
      const project = projects.get(request.params.projectId);
      if (!project) return reply.code(404).send({ error: "Project not found" });
      const conversation = await conversations.get(project, request.params.conversationId);
      if (!conversation) return reply.code(404).send({ error: "Conversation not found" });
      await agents.cancel(project.id, conversation.summary.id, request.params.turnId);
      return reply.code(202).send({ accepted: true });
    },
  );

  const discardDouyinPreviews = registerDouyinPreviews(app, {
    project: (id) => projects.get(id),
    busy: (id) => agents.isProjectBusy(id),
    prepare: (project, unfinished) => artifacts.prepareDouyinPlayer(project, unfinished),
    release: (request) => projectWrites.release(request),
  });

  function sendStoryArchive(reply: FastifyReply, archive: StoryDownloadArchive, projectName: string) {
    try {
      const startedAt = Date.now();
      const { stream, size } = archive.open();
      const abort = () => stream.destroy();
      reply.raw.once("close", abort);
      stream.once("close", () => {
        reply.raw.off("close", abort);
        app.log.info(
          {
            format: archive.format,
            container: archive.container,
            bytes: size,
            streamMs: Date.now() - startedAt,
          },
          "story download stream closed",
        );
        void archive.dispose().catch(cleanupError);
      });
      if (reply.raw.destroyed) stream.destroy();
      const suffix =
        archive.format +
        (archive.preview ? "-preview" : "") +
        (archive.container === "windows-preview-exe" ? "-local" : "");
      const extension = archive.container ? "exe" : "zip";
      const contentType = archive.container ? "application/octet-stream" : "application/zip";
      const filename = encodeURIComponent(projectName + "-" + suffix + "." + extension).replace(/['()*]/g, (c) => "%" + c.charCodeAt(0).toString(16));
      return reply.type(contentType)
        .header("content-disposition", `attachment; filename="project-${suffix}.${extension}"; filename*=UTF-8''${filename}`)
        .header("content-length", size)
        .header("cache-control", "private, no-store")
        .header("x-accel-buffering", "no")
        .send(stream);
    } catch (cause) {
      void archive.dispose().catch(cleanupError);
      throw cause;
    }
  }

  app.get<{ Params: { projectId: string; downloadId: string } }>("/projects/:projectId/interactive-story/downloads/:downloadId", {
    exposeHeadRoute: false,
  }, async (request, reply) => {
    const project = projects.get(request.params.projectId);
    const archive = project && storyDownloads.take(project.id, request.params.downloadId);
    if (!project || !archive) return reply.header("cache-control", "no-store").code(404).send({ error: "Download expired. Export the project again." });
    // The stream only reads the private snapshot; a slow download must not hold up a workspace restore.
    projectWrites.release(request);
    return sendStoryArchive(reply, archive, project.name);
  });

  app.post<{
    Params: { projectId: string };
    Querystring: {
      format?: "playable" | StoryDownloadFormat | "pico-web" | "pico-apk" | "android-apk" | "platform";
      delivery?: "download";
      container?: WindowsStoryContainer;
      target?: PlayableExportTargetId;
      androidFormat?: "apk" | "aab" | "update";
    };
  }>("/projects/:projectId/interactive-story/build", {
    schema: {
      querystring: {
        type: "object",
        additionalProperties: false,
        properties: {
          format: { enum: ["playable", ...STORY_DOWNLOAD_FORMATS, "pico-web", "pico-apk", "android-apk", "platform"] },
          delivery: { const: "download" },
          container: { enum: [...WINDOWS_STORY_CONTAINERS] },
          target: { enum: PLAYABLE_EXPORT_TARGETS.map((target) => target.id) },
          androidFormat: { enum: ["apk", "aab", "update"] },
        },
      },
    },
  }, async (request, reply) => {
    const project = projects.get(request.params.projectId);
    if (!project) return reply.code(404).send({ error: "Project not found" });
    if (project.type !== "interactive-story") return reply.code(409).send({ error: "Build requires an Interactive Story project" });
    if (agents.isProjectBusy(project.id)) return reply.code(409).send({ error: "Wait for the agent to finish before building" });
    try {
      const format = request.query.format ?? "playable";
      const container = request.query.container;
      const targetId = request.query.target;
      const androidFormat = request.query.androidFormat;
      const androidTarget =
        targetId === "google-play" || targetId === "china-android-stores";
      if (container && format !== "douyin-mini-app") {
        return reply.code(400).send({ error: "A Windows container can only be used with Douyin mini program export." });
      }
      if (format === "platform" && !targetId) {
        return reply.code(400).send({ error: "Choose a platform target before exporting." });
      }
      if (format !== "platform" && targetId) {
        return reply.code(400).send({ error: "A platform target can only be used with platform export." });
      }
      if (androidFormat && (format !== "platform" || !androidTarget)) {
        return reply.code(400).send({ error: "Android package formats require an Android platform target." });
      }
      if (format === "platform" && androidTarget && !androidFormat) {
        return reply.code(400).send({ error: "Choose APK, AAB, or content update for Android export." });
      }
      if (
        format === "pico-apk" &&
        !isPlayableExportTargetImplemented("pico-apk")
      ) {
        return reply.code(409).send({
          error: "Platform adaptation and build are not implemented for this target yet.",
        });
      }
      if (format === "android-apk" && !ANDROID_STORY_APK_IMPLEMENTED) {
        return reply.code(409).send({
          error: "Android APK export is paused until automatic Android build environment setup is complete.",
        });
      }
      const target = targetId ? playableExportTarget(targetId) : undefined;
      if (
        format === "platform" &&
        !isPlayableExportTargetImplemented(targetId)
      ) {
        return reply.code(409).send({
          error: "Platform adaptation and build are not implemented for this target yet.",
        });
      }
      if (isStoryDownloadFormat(format)) {
        let options: DouyinMiniAppOptions = {};
        if (request.body != null) {
          const body = request.body;
          if (format !== "douyin-mini-app" || typeof body !== "object" || Array.isArray(body) ||
              Object.keys(body).some((key) => key !== "appId" && key !== "playerUrl" && key !== "previewUnconnected") ||
              ("previewUnconnected" in body && body.previewUnconnected !== true) ||
              ("appId" in body && (typeof body.appId !== "string" || !validDouyinAppId(body.appId))) ||
              ("playerUrl" in body && (typeof body.playerUrl !== "string" || !validDouyinPlayerUrl(body.playerUrl)))) {
            return reply.code(400).send({ error: "Invalid mini program AppID or HTTPS player URL.", code: "invalid_mini_app_settings" });
          }
          options = body as DouyinMiniAppOptions;
        }
        const startedAt = Date.now();
        const launcher = container ? await resolveVerifiedWindowsLauncher(repositoryRoot, windowsLauncherDirectories) : undefined;
        const archive = await artifacts.prepareStoryDownload(
          project,
          format,
          options,
          launcher && container ? { launcher, container } : undefined,
        );
        app.log.info(
          {
            format,
            container: archive.container,
            assetCount: archive.assetCount,
            prepareMs: Date.now() - startedAt,
          },
          "story export prepared",
        );
        if (request.query.delivery === "download") {
          return reply.header("cache-control", "no-store").send({
            downloadId: storyDownloads.offer(project.id, archive),
            ...(archive.container ? { container: archive.container } : {}),
          });
        }
        projectWrites.release(request);
        return sendStoryArchive(reply, archive, project.name);
      }
      if (request.query.delivery) return reply.code(400).send({ error: "This format does not support a prepared download." });
      const artifact = format === "pico-apk"
          ? await artifacts.buildInteractiveStoryPicoApk(project)
        : format === "android-apk"
          ? await artifacts.buildInteractiveStoryAndroid(project, "apk")
        : format === "pico-web"
          ? await artifacts.buildInteractiveStoryPicoWebApp(project)
        : format === "platform" && target?.delivery === "playable"
          ? await artifacts.buildInteractiveStoryPlatformWeb(project, target.id)
        : format === "platform" && target?.delivery === "pico-apk"
          ? await artifacts.buildInteractiveStoryPicoApk(project)
        : format === "platform" && target?.delivery === "pico-web"
          ? await artifacts.buildInteractiveStoryPicoWebApp(project)
        : format === "platform" && androidTarget && androidFormat === "update"
          ? await artifacts.buildInteractiveStoryAndroidContentUpdate(project)
        : format === "platform" && androidTarget
          ? await artifacts.buildInteractiveStoryAndroid(project, androidFormat === "apk" ? "apk" : "aab")
        : format === "platform" && target
          ? await artifacts.buildInteractiveStoryPlatformHandoff(project, target.id)
          : await artifacts.buildInteractiveStory(project);
      const apk = format === "pico-apk" ||
        format === "android-apk" ||
        (format === "platform" && target?.delivery === "pico-apk") ||
        androidFormat === "apk";
      const aab = androidFormat === "aab";
      const filenameSuffix = format === "platform" && target
        ? `${target.id}${androidFormat ? `-${androidFormat}` : ""}`
        : format;
      const extension = apk ? "apk" : aab ? "aab" : "zip";
      const contentType = apk
        ? "application/vnd.android.package-archive"
        : aab
          ? "application/octet-stream"
          : "application/zip";
      return reply
        .header("content-type", contentType)
        .header("content-disposition", `attachment; filename="${encodeURIComponent(project.name)}-${filenameSuffix}.${extension}"`)
        .send(artifact);
    } catch (cause) {
      const statusCode = cause instanceof ArtifactBuildError ? cause.statusCode : 500;
      return reply.code(statusCode).send({ error: cause instanceof Error ? cause.message : String(cause), ...(cause instanceof ArtifactBuildError && cause.code ? { code: cause.code } : {}) });
    }
  });

  app.get<{ Params: { projectId: string }; Querystring: { cursor?: string } }>("/projects/:projectId/events", async (request, reply) => {
    const project = projects.get(request.params.projectId);
    if (!project) return reply.code(404).send({ error: "Project not found" });
    const cursor = Number(request.query.cursor ?? request.headers["last-event-id"] ?? 0) || 0;
    if (!events.canReplay(project.id, cursor)) {
      return reply.code(409).send({ error: "Event cursor expired" });
    }
    const headers = reply.getHeaders();
    for (const [name, value] of Object.entries(headers)) {
      if (value !== undefined) reply.raw.setHeader(name, value);
    }
    reply.hijack();
    reply.raw.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
      connection: "keep-alive",
    });
    reply.raw.write(": connected\n\n");
    const send = (event: RuntimeEvent) => {
      reply.raw.write(`id: ${event.id}\nevent: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
    };
    for (const event of events.since(project.id, cursor)) send(event);
    const unsubscribe = events.subscribe(project.id, send);
    const heartbeat = setInterval(() => reply.raw.write(": heartbeat\n\n"), 15_000);
    request.raw.once("close", () => { clearInterval(heartbeat); unsubscribe(); });
  });

  app.get<{ Params: { operationId: string }; Querystring: { cursor?: string } }>("/settings/model-auth/:operationId/events", async (request, reply) => {
    const cursor = Number(request.query.cursor ?? request.headers["last-event-id"] ?? 0) || 0;
    try {
      const history = modelAuth.eventsSince(request.params.operationId, cursor);
      const headers = reply.getHeaders();
      for (const [name, value] of Object.entries(headers)) {
        if (value !== undefined) reply.raw.setHeader(name, value);
      }
      reply.hijack();
      reply.raw.writeHead(200, {
        "content-type": "text/event-stream",
        "cache-control": "no-cache",
        connection: "keep-alive",
      });
      reply.raw.write(": connected\n\n");
      const send = (event: ReturnType<typeof modelAuth.eventsSince>[number]) => {
        reply.raw.write(`id: ${event.id}\nevent: model-auth\ndata: ${JSON.stringify(event)}\n\n`);
        if (event.type === "completed" || event.type === "cancelled" || event.type === "error") reply.raw.end();
      };
      for (const event of history) {
        send(event);
        if (reply.raw.writableEnded) return;
      }
      const unsubscribe = modelAuth.subscribe(request.params.operationId, send);
      const heartbeat = setInterval(() => reply.raw.write(": heartbeat\n\n"), 15_000);
      request.raw.once("close", () => { clearInterval(heartbeat); unsubscribe(); });
    } catch (cause) {
      if (cause instanceof ModelAuthError) return reply.code(cause.statusCode).send({ error: cause.message });
      throw cause;
    }
  });

  app.addHook("onClose", async () => {
    await storyDownloads.close();
    await projectNaming.close();
    await pluginCapabilities.host.close();
    await canvasStore.close();
    await tools.close();
    modelAuth.close();
    await agents.close();
    await agentRuntimes.close();
    await Promise.allSettled([...agentPlaytests.values()].map((driver) => driver.cleanup()));
    options.playtestDriver?.close();
    await conversationImages.flush();
    await previews.stopAll();
    await playableDrafts.close();
  });
  return app;
}

function enabledPluginMentions(plugins: readonly PluginSummary[]): ConversationCapabilities["plugins"] {
  return plugins
    .filter((plugin) => plugin.enabled)
    .map(({ id, name, displayName, description, marketplace }) => ({
      id,
      name,
      displayName,
      description,
      marketplaceId: marketplace.id,
      marketplaceDisplayName: marketplace.displayName,
    }));
}

function isWebp(value: unknown): value is Buffer {
  return Buffer.isBuffer(value) && sniffImageType(value) === "image/webp";
}

function isImageOfType(value: Buffer, mediaType: CreateLibraryImageRequest["image"]["mediaType"]): boolean {
  return sniffImageType(value) === mediaType;
}

function isLibraryMediaOfType(value: Buffer, mediaType: LibraryUploadMediaType): boolean {
  if (mediaType === "image/png" || mediaType === "image/jpeg" || mediaType === "image/webp") return isImageOfType(value, mediaType);
  if (mediaType === "image/gif") return value.length >= 6 && ["GIF87a", "GIF89a"].includes(value.subarray(0, 6).toString("ascii"));
  if (mediaType === "image/avif") return value.length >= 12 && value.subarray(4, 8).toString("ascii") === "ftyp" && /^(?:avif|avis)$/u.test(value.subarray(8, 12).toString("ascii"));
  if (mediaType === "image/svg+xml") {
    if (!isUtf8(value)) return false;
    const start = value.subarray(0, 64 * 1024).toString("utf8").replace(/^\uFEFF/, "");
    return /^(?:\s|<\?xml[\s\S]*?\?>|<!--[\s\S]*?-->|<!doctype\s+svg(?:\s[^>]*)?>)*<svg(?:\s|\/?>)/i.test(start);
  }
  if (mediaType === "audio/wav") {
    return value.length >= 12 && value.subarray(0, 4).toString("ascii") === "RIFF" && value.subarray(8, 12).toString("ascii") === "WAVE";
  }
  if (mediaType === "audio/mpeg") {
    return value.length >= 3 && (value.subarray(0, 3).toString("ascii") === "ID3" || (value[0] === 0xff && (value[1]! & 0xe0) === 0xe0));
  }
  if (mediaType === "audio/ogg") return value.length >= 4 && value.subarray(0, 4).toString("ascii") === "OggS";
  if (mediaType === "video/webm") {
    return value.length >= 4 && value[0] === 0x1a && value[1] === 0x45 && value[2] === 0xdf && value[3] === 0xa3;
  }
  if (mediaType === "model/gltf-binary") return value.length >= 12 && value.readUInt32LE(0) === 0x46546c67 && value.readUInt32LE(4) === 2 && value.readUInt32LE(8) <= value.length;
  return value.length >= 8 && value.subarray(4, 8).toString("ascii") === "ftyp";
}

function validBase64(value: string): boolean {
  if (value.length % 4 !== 0) return false;
  const padding = value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0;
  const contentLength = value.length - padding;
  if (
    padding === 2 && contentLength % 4 !== 2 ||
    padding === 1 && contentLength % 4 !== 3 ||
    padding === 0 && contentLength % 4 !== 0
  ) return false;

  for (let index = 0; index < contentLength; index += 1) {
    const code = value.charCodeAt(index);
    if (
      !(code >= 65 && code <= 90) &&
      !(code >= 97 && code <= 122) &&
      !(code >= 48 && code <= 57) &&
      code !== 43 && code !== 47
    ) return false;
  }
  return true;
}

async function addConversationImageToProject(
  library: AssetLibrary,
  projects: ProjectManager,
  projectId: string,
  image: PromptImage,
  index: number,
): Promise<void> {
  const contents = Buffer.from(image.data, "base64");
  const extension = {
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/webp": ".webp",
    "image/gif": ".gif",
  }[image.mediaType];
  const originalName = path.basename(image.name ?? `Image ${index + 1}`);
  const stem = path.basename(originalName, path.extname(originalName)).trim() || `Image ${index + 1}`;
  const digest = createHash("sha256").update(contents).digest("hex");
  const asset = await library.add(`${stem}${extension}`, contents, { origin: "uploaded", purpose: "reference", sourceKey: `conversation-image:${image.mediaType}:${digest}` });
  await projects.materializeLibraryAsset(projectId, asset.id);
}

function isCreateConversationRequest(value: unknown): value is CreateConversationRequest | undefined {
  if (value === undefined) return true;
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const body = value as Record<string, unknown>;
  if (Object.keys(body).some((key) => key !== "model" && key !== "reasoningLevel" && key !== "nativeReasoningLevel")) return false;
  if (body.nativeReasoningLevel !== undefined && (typeof body.nativeReasoningLevel !== "string" || !body.nativeReasoningLevel || body.nativeReasoningLevel.length > 100)) return false;
  if (body.reasoningLevel !== undefined && !AGENT_REASONING_LEVELS.includes(body.reasoningLevel as AgentReasoningLevel)) return false;
  if (body.model === undefined) return true;
  return isAgentModelRef(body.model);
}

function isUpdateAgentDefaultsRequest(value: unknown): value is UpdateAgentDefaultsRequest {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const body = value as Record<string, unknown>;
  if (body.nativeReasoningLevel !== undefined && (typeof body.nativeReasoningLevel !== "string" || !body.nativeReasoningLevel || body.nativeReasoningLevel.length > 100)) return false;
  return Object.keys(body).every((key) => key === "model" || key === "reasoningLevel" || key === "nativeReasoningLevel") &&
    isAgentModelRef(body.model) && (body.reasoningLevel === undefined || AGENT_REASONING_LEVELS.includes(body.reasoningLevel as AgentReasoningLevel));
}

function isAgentModelRef(value: unknown): value is AgentModelRef {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const model = value as Record<string, unknown>;
  return Object.keys(model).every((key) => key === "provider" || key === "id") &&
    typeof model.provider === "string" && model.provider.length > 0 && model.provider.length <= 100 &&
    typeof model.id === "string" && model.id.length > 0 && model.id.length <= 200;
}

function effectiveReasoningLevel(
  model: RuntimeModel,
  requested: AgentReasoningLevel | undefined,
  fallback: AgentReasoningLevel,
): AgentReasoningLevel {
  return clampReasoningLevel(requested ?? fallback, supportedReasoningLevels(model));
}

function defaultReasoningLevel(cwd: string, agentDir: string): AgentReasoningLevel {
  return parseReasoningLevel(SettingsManager.create(cwd, agentDir).getDefaultThinkingLevel()) ?? "medium";
}

function configuredDefaultModel(cwd: string, agentDir: string): AgentModelRef | undefined {
  const settings = SettingsManager.create(cwd, agentDir);
  const provider = settings.getDefaultProvider();
  const id = settings.getDefaultModel();
  return provider && id ? { provider, id } : undefined;
}

/** Parses a single `Range: bytes=` request against a known file size. */
function parseByteRange(header: string | undefined, size: number): { start: number; end: number } | "invalid" | undefined {
  if (!header?.startsWith("bytes=")) return undefined;
  const [first] = header.slice("bytes=".length).split(",");
  const [rawStart, rawEnd] = first.split("-");
  if (rawStart === "" && rawEnd) {
    const length = Number(rawEnd);
    if (!Number.isFinite(length) || length <= 0) return "invalid";
    return { start: Math.max(0, size - length), end: size - 1 };
  }
  const start = Number(rawStart);
  const end = rawEnd ? Number(rawEnd) : size - 1;
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= size || end < start) return "invalid";
  return { start, end: Math.min(end, size - 1) };
}
