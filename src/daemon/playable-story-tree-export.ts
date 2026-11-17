import { Readable } from "node:stream";
import { ZipFile } from "yazl";
import {
  playableStoryTreeScreenplayText,
  type PlayableStoryTree,
} from "../shared/playable-story-tree.js";

const WORD_CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

const WORD_ROOT_RELATIONSHIPS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

export async function createPlayableStoryTreeWordDocument(
  tree: PlayableStoryTree,
): Promise<Buffer> {
  const paragraphs = playableStoryTreeScreenplayText(tree)
    .split("\n")
    .map((line) =>
      line
        ? `<w:p><w:r><w:t xml:space="preserve">${escapeXml(line)}</w:t></w:r></w:p>`
        : "<w:p/>",
    )
    .join("");
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>${paragraphs}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body>
</w:document>`;

  const zip = new ZipFile();
  zip.addBuffer(Buffer.from(WORD_CONTENT_TYPES), "[Content_Types].xml");
  zip.addBuffer(Buffer.from(WORD_ROOT_RELATIONSHIPS), "_rels/.rels");
  zip.addBuffer(Buffer.from(document), "word/document.xml");

  const output = zip.outputStream as Readable;
  return new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    output.on("data", (chunk: Buffer) => chunks.push(chunk));
    output.once("error", reject);
    zip.once("error", reject);
    output.once("end", () => resolve(Buffer.concat(chunks)));
    zip.end();
  });
}

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}
