import { language, t } from "./i18n.js";

// Older conversations also store editor actions as English wire prompts.
// Only translate complete templates; never rewrite free-form messages or error details.
export function editorMessage(text: string): string {
  if (language === "en") return text;
  const move = /^In the preview I dragged this element to a new place: `translate: ([-.0-9]+(?:cqw)? [-.0-9]+(?:cqh)?)` from where its layout puts it \(cqw and cqh are hundredths of the screen's width and height\)\. Move it there in the source and keep its animations working\.$/.exec(text);
  if (move) return t("timeline.previewMove", { offset: move[1] });
  if (text === "In the preview I dragged this element back to where its layout puts it. Remove its offset in the source.")
    return t("timeline.previewReset");
  const edit = /^In the preview I changed the text "(.*?)" to "(.*)"\. Make that change in the source, wherever the text comes from\.$/s.exec(text);
  if (edit) return t("timeline.previewEdit", { before: edit[1], after: edit[2] });
  const fix = /^The preview of (.+) shows (?:this error|these errors):\n(- [\s\S]+)\nFix (?:it|them)\.$/.exec(text);
  if (fix) return t("timeline.previewFix", { title: fix[1], errors: fix[2] });
  const playtest = /^Something broke while I was playtesting\. Find the cause and fix it\.(?:\nI was in (.+)\.)?(?:\n\nWhat I did:\n([\s\S]+?))?\n\nErrors:\n([\s\S]+)$/.exec(text);
  if (!playtest) return text;
  const lines = [t("timeline.playtestFix")];
  if (playtest[1]) lines.push(t("timeline.playtestScene", { scene: playtest[1] }));
  if (playtest[2]) lines.push("", t("timeline.playtestSteps"),
    playtest[2].replace(/→ goes nowhere$/gm, () => "→ " + t("timeline.playtestUnlinked")));
  return [...lines, "", t("timeline.playtestErrors"), playtest[3]].join("\n");
}
