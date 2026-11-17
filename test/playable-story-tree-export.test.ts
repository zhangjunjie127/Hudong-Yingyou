import yauzl from "yauzl";
import { expect, it } from "vitest";
import { createPlayableStoryTreeWordDocument } from "../src/daemon/playable-story-tree-export.js";
import { parseScreenplayText } from "../src/shared/playable-story-tree.js";

it("creates a Word document containing the complete screenplay text", async () => {
  const tree = parseScreenplayText(
    [
      "第1篇章，旧城",
      "第1集：来信",
      "1-1 信箱",
      "选项一：立即拆开信",
      "选项二：把信交给警方",
    ],
    "screenplay.txt",
  ).tree;
  const document = await createPlayableStoryTreeWordDocument(tree);

  expect(await zipEntryText(document, "[Content_Types].xml")).toContain(
    "wordprocessingml.document.main+xml",
  );
  const xml = await zipEntryText(document, "word/document.xml");
  expect(xml).toContain("第1篇章，旧城");
  expect(xml).toContain("第1集：来信");
  expect(xml).toContain("1-1 信箱");
  expect(xml).toContain("选项一：立即拆开信");
  expect(xml).toContain("选项二：把信交给警方");
});

function zipEntryText(archive: Buffer, target: string): Promise<string> {
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(archive, { lazyEntries: true }, (openError, zipFile) => {
      if (openError || !zipFile) {
        reject(openError ?? new Error("Could not open Word document archive"));
        return;
      }
      zipFile.once("error", reject);
      zipFile.once("end", () =>
        reject(new Error(`Missing ZIP entry: ${target}`)),
      );
      zipFile.on("entry", (entry) => {
        if (entry.fileName !== target) {
          zipFile.readEntry();
          return;
        }
        zipFile.openReadStream(entry, (streamError, stream) => {
          if (streamError || !stream) {
            reject(
              streamError ?? new Error(`Could not read ZIP entry: ${target}`),
            );
            return;
          }
          const chunks: Buffer[] = [];
          stream.on("data", (chunk: Buffer) => chunks.push(chunk));
          stream.once("error", reject);
          stream.once("end", () =>
            resolve(Buffer.concat(chunks).toString("utf8")),
          );
        });
      });
      zipFile.readEntry();
    });
  });
}
