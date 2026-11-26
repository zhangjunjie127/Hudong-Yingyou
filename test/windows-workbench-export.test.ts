import { expect, it } from "vitest";
import { wrapWindowsStory } from "../src/renderer/windows-workbench-export.js";

it.each([
  ["windows-exe", "HDIDE001"],
  ["windows-preview-exe", "HDWBPK01"],
] as const)("exports %s with the selected launcher and complete ZIP", async (container, magic) => {
  const head = Uint8Array.of(77, 90, 0, 1),
    zip = Uint8Array.of(80, 75, 3, 4, 5, 6, 7);
  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(zip.subarray(0, 2));
      c.enqueue(zip.subarray(2));
      c.close();
    },
  });
  const b = new Uint8Array(
    await new Response(wrapWindowsStory(head, stream, container)).arrayBuffer(),
  );
  expect(new TextDecoder().decode(b.slice(-16, -8))).toBe(magic);
  const len = Number(new DataView(b.buffer).getBigUint64(b.length - 8, true));
  expect(b.slice(-16 - len, -16)).toEqual(zip);
  expect(b.slice(0, b.length - len - 16)).toEqual(head);
});
