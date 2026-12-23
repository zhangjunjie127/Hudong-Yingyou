import { expect, test } from "vitest";
import { chatChoice } from "../src/renderer/chat-choice.js";

test("personal chat avoids specialized endpoints and preserves explicit choices", () => {
  const models = ["codex-auto-review", "gpt-6-chat-thinking", "gpt-6.3-astra"];
  expect(chatChoice(models)).toBe("gpt-6.3-astra");
  expect(chatChoice(models, "gpt-6-chat-thinking")).toBe("gpt-6-chat-thinking");
  expect(chatChoice(["text-embedding-3", "gpt-image-2.6"])).toBeUndefined();
  expect(chatChoice(["other", "deepseek-chat"])).toBe("deepseek-chat");
});
