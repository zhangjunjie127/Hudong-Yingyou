import { readFile, realpath } from "node:fs/promises";
import path from "node:path";
import { defineTool, type ToolDefinition as PiToolDefinition } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { type PlanMode, type PlanState, type ProjectState, type QuestionnaireResult, type RunToolRequest, type RunVideoToolRequest, type ToolId } from "../shared/contracts.js";
import { supportsWebPreview } from "../shared/project-runtime.js";
import type { PluginDetail } from "../shared/plugins.js";
import type { ProjectManager } from "./projects.js";
import type { ToolRunner } from "./tools.js";
import { getWorkspaceMedia } from "./workspace.js";
import type { GameRuntimeAdapter, GameUseOpenTarget } from "../shared/playtest.js";
import type { WebSearchExecution, WebSearchInput } from "../shared/web-search.js";
import { createGameUseTool } from "./playtest-tools.js";
import { addPlayableNode } from "./playable-add-node.js";
import { validatePlayableProject } from "./playable-project.js";
import { PLAYABLE_PRESET_IDS, PLAYABLE_PRESETS } from "./playable-presets.js";
import { checkCanvasWorkspace } from "./canvas-check.js";
import type { CanvasStore } from "./canvas-workspace.js";
import { readCanvasAssets } from "./canvas-assets.js";
import { AUDIO_VOICE_ID_MAX_LENGTH, AUDIO_VOICE_ID_PATTERN } from "../shared/audio.js";
import { inspectPluginDraft } from "./plugin-draft.js";
import type { PlayableStoryCreationResult } from "../shared/playable-story-generation.js";
import { fillAgentScreenplayScenes, saveAgentScreenplay } from "./playable-agent-screenplay.js";
import { requestedEpisodes, screenplayAssignment } from "./generated-screenplay.js";

const PI_TOOL_NAMES: Record<ToolId, string> = {
  "generate-image": "generate_image",
  "generate-video": "generate_video",
  "generate-speech": "generate_speech",
  "generate-sound-effect": "generate_sound_effect",
  "generate-music": "generate_music",
};
const PI_BUILTIN_TOOL_NAMES = new Set(["read", "write", "edit", "bash", "grep", "find", "ls", "web_search", "update_plan", "questionnaire", "install_plugin", "generate_canvas_media"]);

export function activePiToolNames(enabledTools: readonly ToolId[], registeredToolNames: readonly string[] = [], webSearchEnabled = true): string[] {
  const ohMyGameToolNames = new Set(Object.values(PI_TOOL_NAMES));
  const extensionTools = registeredToolNames.filter((name) => !ohMyGameToolNames.has(name) && !PI_BUILTIN_TOOL_NAMES.has(name));
  return [...new Set([...extensionTools, "read", "write", "edit", "bash", ...(webSearchEnabled ? ["web_search"] : []), "questionnaire", "update_plan", "install_plugin", ...enabledTools.map((id) => PI_TOOL_NAMES[id]), ...(enabledTools.length && registeredToolNames.includes("generate_canvas_media") ? ["generate_canvas_media"] : [])])];
}

export function planningPiToolNames(webSearchEnabled = true): string[] {
  return ["read", "grep", "find", "ls", ...(webSearchEnabled ? ["web_search"] : []), "questionnaire", "update_plan"];
}

export function projectPiToolNames(
  mode: PlanMode,
  enabledTools: readonly ToolId[],
  registeredToolNames: readonly string[] = [],
  webSearchEnabled = true,
): string[] {
  return mode === "planning"
    ? [...planningPiToolNames(webSearchEnabled), ...(registeredToolNames.includes("canvas_check") ? ["canvas_check"] : [])]
    : activePiToolNames(enabledTools, registeredToolNames, webSearchEnabled);
}

export type AskQuestionnaire = (
  toolCallId: string,
  input: {
    questions: Array<{
      id: string;
      prompt: string;
      options: Array<{ value: string; label: string; description?: string; recommended?: boolean }>;
      allowOther?: boolean;
    }>;
  },
  signal?: AbortSignal,
) => Promise<QuestionnaireResult>;

export type InstallPlugin = (sourcePath: string) => Promise<PluginDetail>;
export type SearchWeb = (input: WebSearchInput, signal?: AbortSignal) => Promise<WebSearchExecution>;
export type CreatePlayableStory = (
  brief: string,
  signal?: AbortSignal,
) => Promise<PlayableStoryCreationResult>;

const mediaModelParameter = () => Type.Object({
  provider: Type.String({ description: "Model provider ID" }),
  id: Type.String({ description: "Provider model ID" }),
}, { description: "Override the project or global default generation model" });

export function createAgentTools(
  project: ProjectState,
  tools: ToolRunner,
  projects: ProjectManager,
  askQuestionnaire?: AskQuestionnaire,
  installPlugin?: InstallPlugin,
  playtest?: { driver: GameRuntimeAdapter; resolveOpenTarget: () => Promise<GameUseOpenTarget> },
  searchWeb?: SearchWeb,
  canvasStore?: CanvasStore,
  createPlayableStory?: CreatePlayableStory,
  currentScreenplayPrompt?: () => { prompt: string; answers?: string[] },
): PiToolDefinition[] {
  const confirmedAssignment = () => {
    const current = currentScreenplayPrompt?.();
    const assignment = screenplayAssignment(current?.prompt, current?.answers);
    if (/[:：]\s*(?:完整剧本|Complete screenplay)/iu.test(assignment) && !requestedEpisodes(assignment)) {
      throw new Error("Ask the author for the total episode count before writing the complete screenplay.");
    }
    return assignment;
  };
  const saveGeneratedAudio = async (
    toolId: "generate-speech" | "generate-sound-effect" | "generate-music",
    request: RunToolRequest,
    prompt: string,
    prefix: string,
    signal?: AbortSignal,
  ) => {
    const run = await tools.run(toolId, request, signal, project.id);
    try {
      const output = run.files[0];
      if (!output) throw new Error("Audio generator returned no output");
      const file = await tools.file(run.id, output.name);
      if (!file) throw new Error("Generated audio could not be read");
      signal?.throwIfAborted();
      const extension = output.mediaType === "audio/wav" ? "wav" : "mp3";
      const relativePath = await projects.addGeneratedAsset(project.id, `${prefix}-${run.id}.${extension}`, file.bytes, {
        prompt,
        ...(file.assetId ? { libraryAssetId: file.assetId } : {}),
      });
      return {
        content: [{ type: "text" as const, text: `Generated audio saved to ${relativePath}` }],
        details: { artifact: { type: "audio", path: relativePath, mediaType: output.mediaType } },
      };
    } finally { await tools.removeRun(run.id); }
  };
  return [defineTool({
    name: "questionnaire",
    label: "Ask Questions",
    description: "Ask the user up to three concise questions with selectable answers when requested for a guided conversation, or when an important choice needs clarification. Allow a custom answer unless the user explicitly restricts it. Do not ask for information already provided or discoverable from the project.",
    parameters: Type.Object({
      questions: Type.Array(Type.Object({
        id: Type.String({ minLength: 1, maxLength: 80, description: "Unique question identifier" }),
        prompt: Type.String({ minLength: 1, maxLength: 500, description: "Question shown to the user" }),
        options: Type.Array(Type.Object({
          value: Type.String({ minLength: 1, maxLength: 200, description: "Value returned for this option" }),
          label: Type.String({ minLength: 1, maxLength: 120, description: "Short option label" }),
          description: Type.Optional(Type.String({ maxLength: 300, description: "Optional explanation" })),
          recommended: Type.Optional(Type.Boolean({ description: "Whether this is the recommended option" })),
        }), { minItems: 2, maxItems: 3 }),
        allowOther: Type.Optional(Type.Boolean({ description: "Allow a custom answer; defaults to true" })),
      }), { minItems: 1, maxItems: 3 }),
    }),
    execute: async (toolCallId, input, signal) => {
      if (!askQuestionnaire) throw new Error("Questionnaire is not available");
      const result = await askQuestionnaire(toolCallId, input, signal);
      if (result.cancelled) {
        return { content: [{ type: "text", text: "The user skipped these questions. Continue with reasonable defaults." }], details: result };
      }
      return {
        content: [{ type: "text", text: result.answers.map((answer) => `${answer.questionId}: ${answer.label}`).join("\n") }],
        details: result,
      };
    },
  }), ...(searchWeb ? [defineTool({
    name: "web_search",
    label: "Search Web",
    description: "Search the public web for current or external information. Always use this tool when the user explicitly asks to search or browse online, or when an answer depends on current or external facts. Base the answer on the results, cite their source URLs, and never claim to have searched unless this tool succeeded.",
    parameters: Type.Object({
      query: Type.String({ minLength: 1, maxLength: 1_000, description: "Search query" }),
      numResults: Type.Optional(Type.Integer({ minimum: 1, maximum: 20, description: "Number of results; defaults to 8" })),
      livecrawl: Type.Optional(Type.Union([Type.Literal("fallback"), Type.Literal("preferred")], { description: "Whether live crawling is a fallback or preferred" })),
      type: Type.Optional(Type.Union([Type.Literal("auto"), Type.Literal("fast"), Type.Literal("deep")], { description: "Search depth" })),
      contextMaxCharacters: Type.Optional(Type.Integer({ minimum: 1_000, maximum: 50_000, description: "Maximum returned context characters" })),
    }),
    execute: async (_toolCallId, input, signal) => {
      signal?.throwIfAborted();
      const result = await searchWeb(input, signal);
      return {
        content: [{ type: "text" as const, text: result.content }],
        details: { webSearch: { provider: result.provider, providerName: result.providerName, ...(result.fallbackFrom ? { fallbackFrom: result.fallbackFrom } : {}) } },
      };
    },
  })] : []), defineTool({
    name: "install_plugin",
    label: "Install Plugin",
    description: "Validate and install a PuTeng Game plugin directory from the current workspace. Use this after creating or updating a plugin with the plugin-creator skill.",
    parameters: Type.Object({
      path: Type.String({ minLength: 1, description: "Plugin directory relative to the current workspace" }),
    }),
    execute: async (_toolCallId, input, signal) => {
      if (!installPlugin) throw new Error("Plugin installation is not available");
      signal?.throwIfAborted();
      const [workspacePath, sourcePath] = await Promise.all([
        realpath(project.workspacePath),
        realpath(path.resolve(project.workspacePath, input.path)),
      ]);
      const relative = path.relative(workspacePath, sourcePath);
      if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
        throw new Error("Plugin directory must be inside the current workspace");
      }
      const draft = await inspectPluginDraft(sourcePath);
      if (draft.errors.length) throw new Error(draft.errors.join("\n"));
      const plugin = await installPlugin(sourcePath);
      const counts = [
        plugin.skills.length ? `${plugin.skills.length} Skill${plugin.skills.length === 1 ? "" : "s"}` : undefined,
        plugin.mcpServers?.length ? `${plugin.mcpServers.length} MCP service${plugin.mcpServers.length === 1 ? "" : "s"}` : undefined,
        plugin.connections.length ? `${plugin.connections.length} Connection${plugin.connections.length === 1 ? "" : "s"}` : undefined,
      ].filter(Boolean).join(" · ") || "No components";
      return {
        content: [{ type: "text", text: `Created and installed ${plugin.displayName}.\n${counts}\nSource: ${sourcePath}` }],
        details: { plugin: { id: plugin.id, displayName: plugin.displayName, sourcePath } },
      };
    },
  }), defineTool({
    name: "update_plan",
    label: "Update Plan",
    description: "Create or update a concise implementation plan for multi-step work. Use at most one in_progress step.",
    parameters: Type.Object({
      explanation: Type.Optional(Type.String({ maxLength: 2_000, description: "Optional explanation for this plan update" })),
      plan: Type.Array(Type.Object({
        step: Type.String({ minLength: 1, maxLength: 500, description: "Task step" }),
        status: Type.Union([
          Type.Literal("pending"),
          Type.Literal("in_progress"),
          Type.Literal("completed"),
        ]),
      }), { minItems: 1, maxItems: 12, description: "The complete list of plan steps" }),
    }),
    execute: async (_toolCallId, input) => {
      const steps = input.plan.map((item) => ({ step: item.step.trim(), status: item.status }));
      if (steps.some((item) => !item.step)) throw new Error("Plan steps cannot be blank");
      if (steps.filter((item) => item.status === "in_progress").length > 1) {
        throw new Error("A plan can have at most one in_progress step");
      }
      const plan: PlanState = {
        ...(input.explanation?.trim() ? { explanation: input.explanation.trim() } : {}),
        steps,
      };
      const completed = steps.filter((item) => item.status === "completed").length;
      return {
        content: [{ type: "text", text: `Plan updated: ${completed}/${steps.length} steps completed.` }],
        details: { plan },
      };
    },
  }), defineTool({
    name: PI_TOOL_NAMES["generate-image"],
    label: "Generate Image",
    description: "Generate an image using the project or global default model and save it into the current project workspace.",
    parameters: Type.Object({
      prompt: Type.String({ description: "A detailed description of the image to generate" }),
      imageModel: Type.Optional(mediaModelParameter()),
      size: Type.Optional(Type.Union([
        Type.Literal("1024x1024"),
        Type.Literal("1536x1024"),
        Type.Literal("1024x1536"),
      ], { description: "Legacy output size. Do not combine with resolution or aspectRatio." })),
      resolution: Type.Optional(Type.Union([
        Type.Literal("512"),
        Type.Literal("1K"),
        Type.Literal("2K"),
        Type.Literal("4K"),
      ], { description: "Output resolution. Provide together with aspectRatio; do not combine with size. Use a value supported by the selected image model." })),
      aspectRatio: Type.Optional(Type.Union([
        Type.Literal("1:1"),
        Type.Literal("2:3"),
        Type.Literal("3:2"),
        Type.Literal("3:4"),
        Type.Literal("4:3"),
        Type.Literal("4:5"),
        Type.Literal("5:4"),
        Type.Literal("9:16"),
        Type.Literal("16:9"),
        Type.Literal("21:9"),
      ], { description: "Output aspect ratio. Provide together with resolution; do not combine with size. Use a value supported by the selected image model." })),
    }),
    execute: async (_toolCallId, input, signal) => {
      signal?.throwIfAborted();
      const configured = input.resolution !== undefined || input.aspectRatio !== undefined;
      if (input.size !== undefined && configured) throw new Error("Image size cannot be combined with resolution or aspect ratio");
      if (configured && (input.resolution === undefined || input.aspectRatio === undefined)) throw new Error("Image resolution and aspect ratio must be provided together");
      const request = input.resolution !== undefined && input.aspectRatio !== undefined
        ? { prompt: input.prompt, ...(input.imageModel ? { imageModel: input.imageModel } : {}), resolution: input.resolution, aspectRatio: input.aspectRatio }
        : { prompt: input.prompt, ...(input.imageModel ? { imageModel: input.imageModel } : {}), ...(input.size !== undefined ? { size: input.size } : {}) };
      const run = await tools.run("generate-image", request, signal, project.id);
      try {
        const output = run.files[0];
        if (!output) throw new Error("Image generator returned no output");
        const file = await tools.file(run.id, output.name);
        if (!file) throw new Error("Generated image could not be read");
        signal?.throwIfAborted();
        const extension = output.mediaType === "image/png" ? "png" : output.mediaType === "image/jpeg" ? "jpg" : "webp";
        const fileName = `image-${run.id}.${extension}`;
        const relativePath = await projects.addGeneratedAsset(project.id, fileName, file.bytes, {
          prompt: input.prompt,
          ...(file.assetId ? { libraryAssetId: file.assetId } : {}),
        });
        return {
          content: [{ type: "text", text: `Generated image saved to ${relativePath}` }],
          details: { artifact: { type: "image", path: relativePath, mediaType: output.mediaType } },
        };
      } finally {
        await tools.removeRun(run.id);
      }
    },
  }), defineTool({
    name: PI_TOOL_NAMES["generate-video"],
    label: "Generate Video",
    description: "Generate a video from a text prompt, optionally animating a PNG, JPEG, or WebP image from the current project.",
    parameters: Type.Object({
      prompt: Type.String({ description: "Describe the motion and camera movement" }),
      model: Type.Optional(mediaModelParameter()),
      imagePath: Type.Optional(Type.String({ description: "Optional path to a PNG, JPEG, or WebP image in the current project workspace" })),
      duration: Type.Optional(Type.Integer({ minimum: 1, maximum: 60, description: "Video duration in seconds" })),
      aspectRatio: Type.Optional(Type.Union([Type.Literal("adaptive"), Type.Literal("21:9"), Type.Literal("16:9"), Type.Literal("4:3"), Type.Literal("3:2"), Type.Literal("1:1"), Type.Literal("2:3"), Type.Literal("3:4"), Type.Literal("9:16"), Type.Literal("9:21")], { description: "Video aspect ratio" })),
      resolution: Type.Optional(Type.Union([Type.Literal("480p"), Type.Literal("720p"), Type.Literal("768p"), Type.Literal("1080p"), Type.Literal("1K"), Type.Literal("2K"), Type.Literal("4K")], { description: "Video resolution" })),
    }),
    execute: async (_toolCallId, input, signal) => {
      signal?.throwIfAborted();
      const source = input.imagePath ? await getWorkspaceMedia(project.workspacePath, input.imagePath) : undefined;
      if (source && source.contentType !== "image/png" && source.contentType !== "image/jpeg" && source.contentType !== "image/webp") {
        throw new Error("Video generation requires a PNG, JPEG, or WebP image");
      }
      const assetId = source ? await projects.ensureLibraryAsset(project.id, input.imagePath!) : undefined;
      const request: RunVideoToolRequest = {
        prompt: input.prompt,
        model: input.model,
        duration: input.duration,
        aspectRatio: input.aspectRatio,
        resolution: input.resolution,
        ...(assetId ? { references: [{ type: "image", assetId }] } : {}),
      };
      const run = await tools.run("generate-video", request, signal, project.id);
      try {
        const output = run.files[0];
        if (!output) throw new Error("Video generator returned no output");
        const file = await tools.file(run.id, output.name);
        if (!file) throw new Error("Generated video could not be read");
        signal?.throwIfAborted();
        const relativePath = await projects.addGeneratedAsset(project.id, `video-${run.id}.mp4`, file.bytes, {
          prompt: input.prompt,
          ...(file.assetId ? { libraryAssetId: file.assetId } : {}),
        });
        return {
          content: [{ type: "text", text: `Generated video saved to ${relativePath}` }],
          details: { artifact: { type: "video", path: relativePath, mediaType: output.mediaType } },
        };
      } finally {
        await tools.removeRun(run.id);
      }
    },
  }), defineTool({
    name: PI_TOOL_NAMES["generate-speech"],
    label: "Generate Speech",
    description: "Generate character or narrator speech and save it into the current project. Use an exact voice ID supported by the connected speech provider.",
    parameters: Type.Object({
      text: Type.String({ minLength: 1, maxLength: 10_000, description: "The words to speak" }),
      voiceId: Type.Optional(Type.String({ minLength: 1, maxLength: AUDIO_VOICE_ID_MAX_LENGTH, pattern: AUDIO_VOICE_ID_PATTERN, description: "Provider Speaker ID; omit to use the configured default" })),
      model: Type.Optional(mediaModelParameter()),
      language: Type.Optional(Type.String({ maxLength: 40 })),
      style: Type.Optional(Type.String({ maxLength: 2_000, description: "Delivery or emotional direction" })),
      speed: Type.Optional(Type.Number({ minimum: -50, maximum: 100 })),
      format: Type.Optional(Type.Union([Type.Literal("mp3"), Type.Literal("wav")], { description: "Output format supported by the selected model; Doubao Speech supports mp3 only" })),
      sampleRate: Type.Optional(Type.Union([8_000, 16_000, 22_050, 24_000, 32_000, 44_100, 48_000].map((value) => Type.Literal(value)))),
    }),
    execute: async (_toolCallId, input, signal) => saveGeneratedAudio("generate-speech", {
      text: input.text, voiceId: input.voiceId, model: input.model, language: input.language, style: input.style, speed: input.speed,
      output: { format: input.format, sampleRate: input.sampleRate },
    }, input.text, "speech", signal),
  }), defineTool({
    name: PI_TOOL_NAMES["generate-sound-effect"],
    label: "Generate Sound Effect",
    description: "Generate a sound effect with a compatible connected audio provider and save it into the current project.",
    parameters: Type.Object({
      prompt: Type.String({ minLength: 1, maxLength: 4_000, description: "Describe the sound, environment, timing, and intensity" }),
      model: Type.Optional(mediaModelParameter()),
      durationSeconds: Type.Optional(Type.Number({ minimum: 0.1, maximum: 600 })),
      loop: Type.Optional(Type.Boolean()),
      negativePrompt: Type.Optional(Type.String({ maxLength: 4_000 })),
      format: Type.Optional(Type.Union([Type.Literal("mp3"), Type.Literal("wav")])),
    }),
    execute: async (_toolCallId, input, signal) => saveGeneratedAudio("generate-sound-effect", {
      prompt: input.prompt, model: input.model, durationSeconds: input.durationSeconds, loop: input.loop,
      negativePrompt: input.negativePrompt, output: { format: input.format },
    }, input.prompt, "sound-effect", signal),
  }), defineTool({
    name: PI_TOOL_NAMES["generate-music"],
    label: "Generate Music",
    description: "Generate music with a compatible connected audio provider and save it into the current project.",
    parameters: Type.Object({
      prompt: Type.String({ minLength: 1, maxLength: 4_000, description: "Describe genre, mood, tempo, instrumentation, and structure" }),
      model: Type.Optional(mediaModelParameter()),
      instrumental: Type.Boolean({ description: "Generate without vocals" }),
      lyrics: Type.Optional(Type.String({ maxLength: 20_000 })),
      durationSeconds: Type.Optional(Type.Number({ minimum: 0.1, maximum: 600 })),
      loop: Type.Optional(Type.Boolean()),
      format: Type.Optional(Type.Union([Type.Literal("mp3"), Type.Literal("wav")])),
    }),
    execute: async (_toolCallId, input, signal) => saveGeneratedAudio("generate-music", {
      prompt: input.prompt, model: input.model, instrumental: input.instrumental, lyrics: input.lyrics,
      durationSeconds: input.durationSeconds, loop: input.loop, output: { format: input.format },
    }, input.prompt, "music", signal),
  }), ...(project.type === "interactive-story" ? [
    defineTool({
      name: "playable_save_screenplay",
      label: "Save Screenplay",
      description: "Save actual screenplay text to the Screenplay panel, not ordinary chat or brainstorming. For new episodes supply screenplay with 第1集：标题 and a numbered scene heading such as 1-1 场景名 before each scene. For existing empty scenes read editor/story-tree.json first and supply sections with each exact sectionId and its screenplay text. Supply exactly one of screenplay or sections. Put screenplay bodies in the tool call, not the chat. Existing screenplay is never overwritten. On failure, do not claim it was saved; correct the format or explain the conflict.",
      parameters: Type.Object({
        screenplay: Type.Optional(Type.String({ minLength: 1, maxLength: 200_000, description: "Full screenplay text for complete new episodes, with numbered episode and scene headings" })),
        episodeRange: Type.Optional(Type.String({ maxLength: 64, description: "Exact approved range for this batch, e.g. Episodes 1-3. Include the whole requested batch in one save." })),
        sections: Type.Optional(Type.Array(Type.Object({
          sectionId: Type.String({ minLength: 1, maxLength: 100 }),
          text: Type.String({ minLength: 1, maxLength: 100_000 }),
        }), { minItems: 1, maxItems: 200, description: "Screenplay bodies for existing empty scenes, identified by section ID" })),
      }),
      execute: async (_toolCallId, input, signal) => {
        if (Boolean(input.screenplay) === Boolean(input.sections)) throw new Error("Provide exactly one of screenplay or sections. Nothing was saved.");
        const assignment = input.screenplay ? confirmedAssignment() : "";
        const result = input.screenplay
          ? await saveAgentScreenplay(project.workspacePath, input.screenplay, signal,
              requestedEpisodes(assignment) ? assignment : [assignment, input.episodeRange].filter(Boolean).join("\n"))
          : await fillAgentScreenplayScenes(project.workspacePath, input.sections!, signal);
        await projects.touch(project.id).catch(() => {});
        return { content: [{ type: "text" as const, text: `Screenplay saved to the Screenplay panel (${result.addedScenes} scenes). Existing scenes were preserved.` }], details: {} };
      },
    }),
    ...(createPlayableStory ? [defineTool({
      name: "playable_create_story",
      label: "Create Interactive Story",
      description: [
        "Create the requested episodes from the user's creative brief: write and locally save a novel with the mainline and 2-4-option branches (prose only for explicit linear mode), then derive the outline, character profiles, screenplay scenes and routes from that novel and save the Story Tree. Preserve the exact episode range and branching preference in brief.",
        "Use this only when the user explicitly asks to create a new story from a brief and the Story Tree has no scenes. The creation workflow checks that the tree is empty and never overwrites existing scenes.",
        "Do not generate canvas Nodes. The user reviews the completed Story Tree before choosing when to generate the canvas.",
      ].join("\n"),
      parameters: Type.Object({
        brief: Type.String({
          minLength: 1,
          maxLength: 12_000,
          description: "The user's story concept and creative requirements",
        }),
      }),
      execute: async (_toolCallId, input, signal) => {
        signal?.throwIfAborted();
        const assignment = confirmedAssignment();
        const brief = input.brief.trim();
        const result = await createPlayableStory(assignment && !brief.includes(assignment) ? `${assignment}\n${brief}` : brief, signal);
        const episodeCount = result.tree.chapters.reduce(
          (count, chapter) => count + chapter.episodes.length,
          0,
        );
        const sceneCount = result.tree.chapters.reduce(
          (count, chapter) =>
            count +
            chapter.episodes.reduce(
              (episodeTotal, episode) =>
                episodeTotal +
                episode.sections.filter((section) => !section.sourceRemoved)
                  .length,
              0,
            ),
          0,
        );
        return {
          content: [{
            type: "text",
            text: [
              "The story has been created and saved. Its Story Tree is ready for the user to review; no canvas Nodes were generated.",
              `Structure: ${result.tree.chapters.length} chapters, ${episodeCount} episodes, ${sceneCount} scenes.`,
              `Story branch points: ${result.materials.branchPointCount}; branch routes: ${result.materials.branchCount}.`,
              `Generated story source: ${result.savedFiles.novel}`,
              `Story outline and character profiles: ${result.savedFiles.storyBible}`,
            ].join("\n"),
          }],
          details: {
            playableStoryCreation: {
              creationId: result.creationId,
              savedFiles: result.savedFiles,
            },
          },
        };
      },
    })] : []),
    defineTool({
    name: "playable_add_node",
    label: "Add Node",
    description: [
      "Create a Playable Node from a Preset. Presets are starting points, not Node types: the starter source uses the Project Style and is yours to rewrite.",
      `Presets: ${PLAYABLE_PRESETS.map((preset) => `${preset.id} (${preset.label})`).join(", ")}.`,
      "The Node is added to graph.json with its starter Signals and placed on the canvas. Connect it with an edge afterwards, then edit the written files.",
    ].join("\n"),
    parameters: Type.Object({
      preset: Type.Union(
        PLAYABLE_PRESET_IDS.map((id) => Type.Literal(id)),
        { description: "Preset to start from" },
      ),
      id: Type.String({ minLength: 1, maxLength: 60, description: "Node ID, used as the directory name under nodes/" }),
      title: Type.Optional(Type.String({ minLength: 1, maxLength: 120, description: "Node title; defaults to the next Node N" })),
    }),
    execute: async (_toolCallId, input, signal) => {
      signal?.throwIfAborted();
      const result = await addPlayableNode(project.workspacePath, input);
      const signals = result.signals.length ? result.signals.join(", ") : "none";
      return {
        content: [{
          type: "text",
          text: [
            `Added Node "${result.id}" (${result.title}) from the ${result.preset} Preset.`,
            `Files: ${result.files.join(", ")}`,
            `Starter Signals: ${signals}`,
            result.brief,
          ].join("\n"),
        }],
        details: { playableNode: { id: result.id, preset: result.preset, files: result.files, signals: result.signals } },
      };
    },
  }), defineTool({
    name: "playable_check",
    label: "Check Project",
    description: [
      "Validate the Playable Nodes project: graph.json against its schema and references, then compile every Node and the shared modules it imports.",
      "Run it after changing the project and fix every issue it reports. Use mode \"export\" before exporting; it also requires every Signal other than navigation or in-scene interaction ones to be connected and every source file to exist.",
    ].join("\n"),
    parameters: Type.Object({
      mode: Type.Optional(Type.Union([Type.Literal("draft"), Type.Literal("export")], { description: "Validation strictness; defaults to draft" })),
    }),
    execute: async (_toolCallId, input, signal) => {
      signal?.throwIfAborted();
      const mode = input.mode ?? "draft";
      const result = await validatePlayableProject(project.workspacePath, mode);
      const issues = result.issues.map(({ phase, code, path: issuePath, message, surfaceId }) => ({ phase, code, path: issuePath, message, ...(surfaceId ? { surfaceId } : {}) }));
      const text = result.ok
        ? `The project passes ${mode} validation.`
        : [
          `The project has ${issues.length} ${mode} validation ${issues.length === 1 ? "issue" : "issues"}:`,
          ...issues.map((issue) => `- [${issue.phase}] ${issue.surfaceId ? `${issue.surfaceId} ` : ""}${issue.path}: ${issue.message} (${issue.code})`),
        ].join("\n");
      return { content: [{ type: "text", text }], details: { playableCheck: { mode, ok: result.ok, issues } } };
    },
  })] : []), defineTool({
    name: "canvas_check",
    label: "Check Canvas",
    description: "Validate the canvas workspace files, node/document/table references and local media paths. Run after editing canvas files and fix every reported issue. This tool only reads files.",
    parameters: Type.Object({}),
    execute: async (_toolCallId, _input, signal) => {
      signal?.throwIfAborted();
      const result = await checkCanvasWorkspace(project.workspacePath);
      return { content: [{ type: "text", text: result.ok ? "Canvas files and references are valid." : result.issues.map((issue) => `${issue.file}: ${issue.message}`).join("\n") }], details: { canvasCheck: result } };
    },
  }), ...(canvasStore ? [defineTool({
    name: "canvas_initialize",
    label: "Initialize Canvas",
    description: "Initialize the canvas file contract and an empty board when the requested design or asset work needs a canvas. Preserves existing boards, documents, tables and assets. Read canvas/AGENTS.md, index.json and schemas/ afterwards. Do not use for casual conversation or planning-only requests.",
    parameters: Type.Object({}),
    execute: async (_toolCallId, _input, signal) => {
      signal?.throwIfAborted();
      const workspace = await canvasStore.workspace(project.id);
      return {
        content: [{ type: "text", text: `Canvas ready. Read canvas/AGENTS.md, canvas/index.json and canvas/schemas/. Boards: ${JSON.stringify(workspace.boards)}.` }],
        details: {},
      };
    },
  }), defineTool({
    name: "generate_canvas_media",
    label: "Generate Canvas Media",
    description: "Generate a saved media node using its current prompt, configured model and references. Use it only for a node whose generation model is available. A game-creation request includes its needed media unless the user narrows the scope; editing a prompt or reference alone does not request generation. Saves output into the project, updates the node and shares the canvas generation history. Edit ordinary canvas files before calling this tool.",
    parameters: Type.Object({ boardId: Type.String({ minLength: 1, maxLength: 100 }), nodeId: Type.String({ minLength: 1, maxLength: 120 }) }),
    execute: async (_toolCallId, input, signal) => {
      signal?.throwIfAborted();
      const job = await canvasStore.generateNode(project.id, input.boardId, input.nodeId);
      const cancel = () => { void canvasStore.cancel(project.id, job.id).catch(() => {}); };
      signal?.addEventListener("abort", cancel, { once: true });
      if (signal?.aborted) cancel();
      try {
        let current = job;
        while (current.status === "running") {
          signal?.throwIfAborted();
          await new Promise((resolve) => setTimeout(resolve, 250));
          const next = (await canvasStore.jobs(project.id)).find((candidate) => candidate.id === job.id);
          if (!next) throw new Error("Generation job is no longer available");
          current = next;
        }
        signal?.throwIfAborted();
        if (current.status !== "succeeded") throw new Error(current.error || "Generation failed");
        const manifest = await readCanvasAssets(project.workspacePath);
        const paths = current.run?.files.map((file) => file.assetId && manifest.assets[file.assetId]?.path).filter(Boolean) ?? [];
        return { content: [{ type: "text", text: `Generated media for node ${input.nodeId}. Saved: ${paths.join(", ")}. Inspect or play the relevant output to evaluate the actual result.` }], details: { canvasGeneration: current } };
      } finally { signal?.removeEventListener("abort", cancel); }
    },
  })] : []), ...(playtest?.driver.available && playtest.driver.capabilities.projectTypes.includes(project.type) && (project.type !== "general" || supportsWebPreview(project))
    ? [createGameUseTool(playtest.driver, playtest.resolveOpenTarget, { bridge: project.type === "interactive-story" ? "reset" : "full" })]
    : [])];
}
