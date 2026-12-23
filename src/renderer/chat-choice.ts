/** Prefer the user's current choice, then a general-purpose chat model. */
export function chatChoice(ids: string[], current?: string) {
  if (current && ids.includes(current)) return current;
  const candidates = ids.filter(
    (id) =>
      !/(?:^|[-_/.:])(review|embedding[s]?|rerank|tts|whisper|moderation|image|video|audio|realtime|transcribe|codex)(?:$|[-_/.:])/i.test(
        id,
      ),
  );
  return (
    candidates.find((id) => id === "gpt-6.3-astra") ??
    candidates.find((id) => /(?:^|[-_/])chat(?:$|[-_/])/i.test(id)) ??
    candidates.find((id) =>
      /^(gpt-|claude-|gemini-|deepseek-|qwen)/i.test(id),
    ) ??
    candidates[0]
  );
}
