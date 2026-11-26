// Build a Windows x64 PE on the build machine. No compiler is needed by the exporter or end user.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import { ZipFile } from "yazl";
import { cp, mkdir, readFile, rm, writeFile, copyFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../", import.meta.url));
const source = path.join(root, "desktop/douyin-workbench");
const cache = path.join(root, ".runtime/windows-workbench");
const out = process.argv[2]
  ? path.resolve(process.argv[2], "downloads")
  : cache;
function run(file, args, cwd, env = process.env) {
  const c = spawnSync(file, args, { cwd, env, stdio: "inherit" });
  if (c.error) throw c.error;
  if (c.status !== 0) throw new Error(file + " exited " + c.status);
}
run("bun", ["run", "build:player"], root);
const embed = path.join(source, "player");
for (const name of [
  "index.html",
  "playable-sandbox.html",
  "assets",
  "system-button-art",
  "ancient-button-art",
]) {
  const dest = path.join(embed, name);
  await rm(dest, { force: true, recursive: true });
  await cp(path.join(root, "dist/player", name), dest, { recursive: true });
}
await mkdir(cache, { recursive: true });
const filename = "DouyinWorkbench.exe";
const exe = path.join(cache, filename);
run(
  "go",
  [
    "build",
    "-mod=readonly",
    "-trimpath",
    "-buildvcs=false",
    "-ldflags=-s -w -H=windowsgui -buildid=",
    "-o",
    exe,
    ".",
  ],
  source,
  { ...process.env, CGO_ENABLED: "0", GOOS: "windows", GOARCH: "amd64" },
);
const bytes = await readFile(exe);
if (
  bytes.toString("ascii", 0, 2) !== "MZ" ||
  bytes.toString(
    "ascii",
    bytes.readUInt32LE(60),
    bytes.readUInt32LE(60) + 2,
  ) !== "PE"
)
  throw Error("Invalid Windows executable");
const meta =
  JSON.stringify({
    format: "HDWBPK01",
    bytes: bytes.length,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  }) + "\n";
await writeFile(path.join(cache, "DouyinWorkbench.json"), meta);
if (out !== cache) {
  await mkdir(out, { recursive: true });
  await copyFile(exe, path.join(out, filename));
  await writeFile(path.join(out, "DouyinWorkbench.json"), meta);
}
console.log("Windows workbench:", bytes.length, "bytes");

const skillName = "douyin-workbench-skill.zip";
const pack = new ZipFile();
pack.addBuffer(
  await readFile(path.join(source, "skill/SKILL.md")),
  "douyin-workbench/SKILL.md",
  { mtime: new Date("2020-01-01T00:00:00Z") },
);
const written = pipeline(
  pack.outputStream,
  createWriteStream(path.join(cache, skillName)),
);
pack.end();
await written;
if (out !== cache)
  await copyFile(path.join(cache, skillName), path.join(out, skillName));
