import { setPlayableOriginalText } from "../shared/playable-text-source.js";

// Keep the last translated value separately from the authored value so the
// observer can distinguish its own translations from later scene edits.
const renderedTexts = new WeakMap<WeakMap<Text, string>, WeakMap<Text, string>>();

export function translateSandboxTextNodes(
  root: Node,
  translate: (value: string) => string,
  originals: WeakMap<Text, string>,
): void {
  let rendered = renderedTexts.get(originals);
  if (!rendered) {
    rendered = new WeakMap<Text, string>();
    renderedTexts.set(originals, rendered);
  }
  const document = root.nodeType === 9
    ? root as Document
    : root.ownerDocument!;
  const walker = document.createTreeWalker(
    root,
    document.defaultView?.NodeFilter.SHOW_TEXT ?? 4,
  );
  let node: Node | null;
  while ((node = walker.nextNode())) {
    const parent = node.parentElement;
    if (
      !parent ||
      parent.closest("script, style, code, pre, textarea, input, [contenteditable]")
    )
      continue;
    const text = node as Text;
    const current = text.nodeValue ?? "";
    const previousRendered = rendered.get(text);
    let source = originals.get(text);
    if (source === undefined ||
        (previousRendered !== undefined && current !== previousRendered)) {
      source = current;
      originals.set(text, source);
    }
    setPlayableOriginalText(text, source);
    const next = translate(source);
    rendered.set(text, next);
    if (current !== next) text.nodeValue = next;
  }
}
