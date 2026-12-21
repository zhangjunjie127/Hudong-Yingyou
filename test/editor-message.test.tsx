import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { AgentTimeline } from "../src/renderer/agent-timeline.js";
import { playableMoveRequest, playableTextEditRequest } from "../src/shared/playable-chat-context.js";

vi.hoisted(() => localStorage.setItem("ohmygame:language", "zh-CN"));

it("shows saved editor requests in Chinese without translating free-form messages", () => {
  const render = (text: string) => renderToStaticMarkup(<AgentTimeline turns={[{
    id: "turn", conversationId: "chat", status: "completed",
    items: [{ id: "user", turnId: "turn", type: "userMessage", text }],
  }]} />);
  const move = playableMoveRequest({ x: 20.94, y: -31.69 });
  expect(render(move)).toContain("我在预览中拖动了这个元素，偏移量为 20.94cqw -31.69cqh");
  expect(render(move)).not.toContain("In the preview");
  expect(render(playableMoveRequest({ x: 0, y: 0 }))).toContain("拖回了原位");
  expect(render(playableTextEditRequest("A", "B"))).toContain("将「A」改成了「B」");
  expect(render("The preview of 平炉车间_2 shows this error:\n- Missing asset 1-3\nFix it.")).toContain("场景「平炉车间_2」预览出错，请修复：\n- Missing asset 1-3");
  expect(render("I wrote: " + move)).toContain("I wrote: In the preview");
});
