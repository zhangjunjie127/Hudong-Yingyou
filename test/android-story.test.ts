import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import yauzl from "yauzl";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  androidApplicationId,
  androidLocalServerPort,
  buildAndroidStoryApp,
  buildAndroidStoryContentUpdate,
  writeAndroidStoryProject,
} from "../src/daemon/publish/android-story.js";

const roots: string[] = [];

afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(
    roots.splice(0).map((root) => rm(root, { recursive: true, force: true })),
  );
});

describe("Android interactive story export", () => {
  it("uses a stable, project-specific Android application ID", () => {
    expect(androidApplicationId("project-one")).toBe(
      androidApplicationId("project-one"),
    );
    expect(androidApplicationId("project-one")).not.toBe(
      androidApplicationId("project-two"),
    );
    expect(androidApplicationId("project-one")).toMatch(
      /^ai\.ohmygame\.story\.p[a-f0-9]{16}$/u,
    );
    expect(androidLocalServerPort("project-one")).toBe(
      androidLocalServerPort("project-one"),
    );
    expect(androidLocalServerPort("project-one")).toBeGreaterThanOrEqual(
      41_000,
    );
    expect(androidLocalServerPort("project-one")).toBeLessThanOrEqual(60_999);
  });

  it("writes a release-signed standalone WebView project with bundled story files", async () => {
    const root = await temporary("puteng-android-project-");
    const site = path.join(root, "site");
    const output = path.join(root, "android");
    await mkdir(site, { recursive: true });
    await writeFile(path.join(site, "index.html"), "<main>story</main>");
    await writeAndroidStoryProject(output, {
      name: "A Story & More",
      applicationId: androidApplicationId("project-one"),
      localServerPort: 45_231,
      versionCode: 3,
      sdkDirectory: "C:\\Android\\Sdk",
      siteDirectory: site,
      siteVersion: "abc123",
      certificateFingerprint: "a".repeat(64),
      orientation: "portrait",
    });

    const gradle = await readFile(
      path.join(output, "app", "build.gradle"),
      "utf8",
    );
    const manifest = await readFile(
      path.join(output, "app", "src", "main", "AndroidManifest.xml"),
      "utf8",
    );
    const activity = await readFile(
      path.join(
        output,
        "app",
        "src",
        "main",
        "java",
        "ai",
        "ohmygame",
        "story",
        "MainActivity.java",
      ),
      "utf8",
    );
    const server = await readFile(
      path.join(
        output,
        "app",
        "src",
        "main",
        "java",
        "ai",
        "ohmygame",
        "story",
        "EmbeddedStoryServer.java",
      ),
      "utf8",
    );

    expect(gradle).toContain(
      `applicationId '${androidApplicationId("project-one")}'`,
    );
    expect(gradle).toContain("minSdk 23");
    expect(gradle).toContain("targetSdk 36");
    expect(gradle).toContain("signingConfig signingConfigs.release");
    expect(gradle).toContain("versionCode 3");
    expect(manifest).toContain('android:screenOrientation="portrait"');
    expect(manifest).toContain("ai.ohmygame.story.MainActivity");
    expect(activity).toContain("importUpdate(Uri uri)");
    expect(activity).toContain("TRUSTED_CERT");
    expect(activity).toContain("isWithin(stage, destination)");
    expect(activity).not.toContain("java.nio.file");
    expect(server).toContain("new ServerSocket(45231");
    expect(server).toContain("getCanonicalPath()");
    expect(server).toContain(
      "isWithin(isUpdated ? updateRoot : bundled, file)",
    );
    expect(server).not.toContain("java.nio.file");
    expect(
      await readFile(
        path.join(output, "app", "src", "main", "assets", "site", "index.html"),
        "utf8",
      ),
    ).toBe("<main>story</main>");
  });

  it("builds APK and AAB artifacts and advances the persisted version code", async () => {
    const root = await temporary("puteng-android-build-");
    const site = path.join(root, "site");
    const sdk = path.join(root, "sdk");
    const gradleRoot = path.join(root, "puteng-game", "gradle-8.13", "bin");
    await Promise.all([
      mkdir(site, { recursive: true }),
      mkdir(path.join(sdk, "platforms", "android-36"), { recursive: true }),
      mkdir(path.join(sdk, "build-tools", "36.0.0"), { recursive: true }),
      mkdir(gradleRoot, { recursive: true }),
    ]);
    await Promise.all([
      writeFile(path.join(site, "index.html"), "<main>story</main>"),
      writeFile(
        path.join(site, "playable.json"),
        '{"graph":{"viewport":{"width":720,"height":1280}}}',
      ),
      writeFile(
        path.join(sdk, "platforms", "android-36", "android.jar"),
        "sdk",
      ),
      writeFile(
        path.join(
          sdk,
          "build-tools",
          "36.0.0",
          process.platform === "win32" ? "aapt2.exe" : "aapt2",
        ),
        "sdk",
      ),
    ]);
    const gradle = path.join(
      gradleRoot,
      process.platform === "win32" ? "gradle.bat" : "gradle",
    );
    if (process.platform === "win32") {
      await writeFile(
        gradle,
        "@echo off\r\n" +
          'if not exist "app\\build\\outputs\\apk\\release" mkdir "app\\build\\outputs\\apk\\release"\r\n' +
          'if not exist "app\\build\\outputs\\bundle\\release" mkdir "app\\build\\outputs\\bundle\\release"\r\n' +
          '> "app\\build\\outputs\\apk\\release\\app-release.apk" echo fake-apk\r\n' +
          '> "app\\build\\outputs\\bundle\\release\\app-release.aab" echo fake-aab\r\n',
      );
    } else {
      await writeFile(
        gradle,
        "#!/bin/sh\n" +
          "mkdir -p app/build/outputs/apk/release app/build/outputs/bundle/release\n" +
          "printf fake-apk > app/build/outputs/apk/release/app-release.apk\n" +
          "printf fake-aab > app/build/outputs/bundle/release/app-release.aab\n",
      );
      await chmod(gradle, 0o755);
    }
    vi.stubEnv("ANDROID_HOME", sdk);
    vi.stubEnv("ANDROID_SDK_ROOT", "");
    vi.stubEnv("LOCALAPPDATA", root);

    const data = path.join(root, "data");
    const [apk, aab] = await Promise.all([
      buildAndroidStoryApp(site, "A Story", "project-one", data, "apk"),
      buildAndroidStoryApp(site, "A Story", "project-one", data, "aab"),
    ]);
    const buildRecord = JSON.parse(
      await readFile(
        path.join(
          data,
          "android-builds",
          `${createHash("sha256").update("project-one").digest("hex")}.json`,
        ),
        "utf8",
      ),
    );

    expect(apk.toString()).toContain("fake-apk");
    expect(aab.toString()).toContain("fake-aab");
    expect(buildRecord.versionCode).toBe(2);
  });

  it("exports a signed content-only update and excludes player runtime files", async () => {
    const root = await temporary("puteng-android-update-");
    const site = path.join(root, "site");
    const data = path.join(root, "data");
    const media = path.join(site, "assets", "media");
    await mkdir(media, { recursive: true });
    await Promise.all([
      writeFile(path.join(site, "index.html"), "<main>runtime shell</main>"),
      writeFile(path.join(site, "runtime.js"), "runtime code"),
      writeFile(path.join(site, "manifest.json"), '{"version":1}\n'),
      writeFile(path.join(site, "playable.json"), '{"graph":{"nodes":[]}}\n'),
      writeFile(path.join(media, `${"a".repeat(64)}.mp4`), "video-data"),
    ]);

    const update = await buildAndroidStoryContentUpdate(
      site,
      "project-one",
      data,
    );
    const entries = await readZip(update);
    const manifest = JSON.parse(
      entries.get("content-update.json")!.toString("utf8"),
    );

    expect(entries.has("META-INF/MANIFEST.MF")).toBe(true);
    expect([...entries.keys()].some((name) => name.endsWith(".SF"))).toBe(true);
    expect(entries.has("manifest.json")).toBe(true);
    expect(entries.has("playable.json")).toBe(true);
    expect(entries.has(`assets/media/${"a".repeat(64)}.mp4`)).toBe(true);
    expect(entries.has("index.html")).toBe(false);
    expect(entries.has("runtime.js")).toBe(false);
    expect(manifest).toMatchObject({
      schema: "putenggame/android-content-update",
      version: 1,
      applicationId: androidApplicationId("project-one"),
    });
    expect(manifest.files).toHaveLength(3);
  });

  it("exports a signed content update when the story has no media folder", async () => {
    const root = await temporary("puteng-android-update-no-media-");
    const site = path.join(root, "site");
    const data = path.join(root, "data");
    await mkdir(site, { recursive: true });
    await Promise.all([
      writeFile(path.join(site, "manifest.json"), '{"version":1}\n'),
      writeFile(path.join(site, "playable.json"), '{"graph":{"nodes":[]}}\n'),
    ]);

    const update = await buildAndroidStoryContentUpdate(
      site,
      "project-no-media",
      data,
    );
    const entries = await readZip(update);

    expect(entries.has("manifest.json")).toBe(true);
    expect(entries.has("playable.json")).toBe(true);
    expect(entries.has("content-update.json")).toBe(true);
    expect(
      [...entries.keys()].some((name) => name.startsWith("assets/media/")),
    ).toBe(false);
  });
});

async function temporary(prefix: string): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), prefix));
  roots.push(root);
  return root;
}

async function readZip(buffer: Buffer): Promise<Map<string, Buffer>> {
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(buffer, { lazyEntries: true }, (error, archive) => {
      if (error || !archive) {
        reject(error ?? new Error("Unable to read the generated ZIP."));
        return;
      }
      const entries = new Map<string, Buffer>();
      archive.on("error", reject);
      archive.on("entry", (entry) => {
        archive.openReadStream(entry, (streamError, stream) => {
          if (streamError || !stream) {
            reject(streamError ?? new Error("Unable to read a ZIP entry."));
            return;
          }
          const chunks: Buffer[] = [];
          stream.on("data", (chunk: Buffer) => chunks.push(chunk));
          stream.on("error", reject);
          stream.on("end", () => {
            entries.set(entry.fileName, Buffer.concat(chunks));
            archive.readEntry();
          });
        });
      });
      archive.on("end", () => resolve(entries));
      archive.readEntry();
    });
  });
}
