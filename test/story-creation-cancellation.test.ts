import type { ModelRuntime } from "@earendil-works/pi-coding-agent";
import { describe, expect, it, vi } from "vitest";
import type { RuntimeModel } from "../src/daemon/agent.js";
import { adaptPlayableNovel, enrichImportedPlayableStoryTree, generatePlayableStoryNovel } from "../src/daemon/text-generation.js";
import { parseScreenplayText } from "../src/shared/playable-story-tree.js";

const model: RuntimeModel = {
  provider: "fixture", id: "fixture", name: "Fixture", api: "openai-completions",
  baseUrl: "http://127.0.0.1:1", reasoning: false, input: ["text"],
  contextWindow: 128_000, maxTokens: 16_384,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
};
const branchNovel = [
  "【主线】", "林雨找到了线索。", "【分支点：如何行动】",
  "【分支一：开门】", "林雨推开了门。", "【分支二：离开】", "林雨离开了。", "【汇合回主线】", "林雨继续调查。",
].join("\n");
const plan = { branchOptionCounts: [2], convergenceCount: 1 };

describe("story creation cancellation", () => {
  it.each(["novel", "adaptation", "summary", "analysis"] as const)(
    "interrupts the in-flight %s model request and does not retry",
    async (stage) => {
      const controller = new AbortController();
      let started!: () => void;
      const requestStarted = new Promise<void>((resolve) => { started = resolve; });
      const completeSimple = vi.fn<ModelRuntime["completeSimple"]>(async (_model, _request, options) => {
        const signal = options?.signal;
        if (!signal) throw new Error("Missing model cancellation signal");
        started();
        return await new Promise<never>((_resolve, reject) => {
          if (signal.aborted) reject(signal.reason);
          else signal.addEventListener("abort", () => reject(signal.reason), { once: true });
        });
      });
      const runtime = { completeSimple } as unknown as ModelRuntime;
      const tree = parseScreenplayText(["第1集", "1-1 图书馆", "林雨找到线索。"], "test.txt").tree;
      const source = stage === "summary" ? branchNovel.replace("林雨找到了线索。", "林雨找到了线索。".repeat(12_000)) : branchNovel;
      const result = stage === "novel"
        ? generatePlayableStoryNovel(runtime, model, "写一部故事", undefined, controller.signal)
        : stage === "analysis"
          ? enrichImportedPlayableStoryTree(runtime, model, tree, undefined, controller.signal)
          : adaptPlayableNovel(runtime, model, source, "test.txt", undefined, undefined, plan, controller.signal);
      const outcome = expect(result).rejects.toMatchObject({ name: "AbortError" });
      await requestStarted;
      controller.abort();
      await outcome;
      expect(completeSimple).toHaveBeenCalledTimes(1);
      const expectedPrompt = {
        novel: "professional fiction writer creating an original story",
        adaptation: "professional interactive-drama screenwriter adapting",
        summary: "preparing supplied novel material",
        analysis: "Analyze the supplied screenplay",
      }[stage];
      expect(completeSimple.mock.calls[0]![1].systemPrompt).toContain(expectedPrompt);
      const sentSignal = completeSimple.mock.calls[0]![2]!.signal!;
      expect(sentSignal.aborted).toBe(true);
    },
  );

  it("does not start a request when cancellation has already been requested", async () => {
    const completeSimple = vi.fn<ModelRuntime["completeSimple"]>();
    const runtime = { completeSimple } as unknown as ModelRuntime;
    await expect(generatePlayableStoryNovel(runtime, model, "写一部故事", undefined, AbortSignal.abort())).rejects.toMatchObject({ name: "AbortError" });
    expect(completeSimple).not.toHaveBeenCalled();
  });
});
