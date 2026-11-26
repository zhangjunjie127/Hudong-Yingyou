// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { QuestionnaireCard } from "../src/renderer/questionnaire-card.js";
import type { ThreadItem } from "../src/shared/contracts.js";

const request: Extract<ThreadItem, { type: "userInputRequest" }> = {
  id: "item", turnId: "turn", type: "userInputRequest", requestId: "request", status: "inProgress",
  questions: [{ id: "genre", prompt: "What kind of story?", allowOther: true, options: [
    { value: "mystery", label: "Mystery" },
    { value: "fantasy", label: "Fantasy" },
    { value: "romance", label: "Romance" },
  ] }],
};

it.each(["suggestion", "custom"])("submits a %s answer to the waiting AI", async (kind) => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const onSubmit = vi.fn(async () => true);
  try {
    await act(async () => root.render(<QuestionnaireCard request={request} onSubmit={onSubmit} onSkip={async () => true} />));
    expect(host.querySelectorAll(".questionnaire-options button")).toHaveLength(3);
    expect(host.querySelector(".questionnaire-navigation span")).toBeNull();
    if (kind === "suggestion") {
      await act(async () => host.querySelector<HTMLButtonElement>(".questionnaire-options button")!.click());
      expect(onSubmit).toHaveBeenCalledWith([{ questionId: "genre", value: "mystery" }]);
    } else {
      await act(async () => host.querySelector<HTMLButtonElement>(".inline-answer")!.click());
      const input = host.querySelector<HTMLInputElement>(".inline-answer-input")!;
      const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      await act(async () => {
        setValue.call(input, "A story of my own");
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await act(async () => host.querySelector<HTMLButtonElement>(".inline-answer-submit")!.click());
      expect(onSubmit).toHaveBeenCalledWith([{ questionId: "genre", value: "A story of my own" }]);
    }
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});
