import { spawn } from "node:child_process";
import { createHash, randomBytes, X509Certificate } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import {
  chmod,
  cp,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import type { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { ZipFile } from "yazl";

export type AndroidStoryArtifact = "apk" | "aab";

const ANDROID_COMPILE_SDK = 36;
const ANDROID_BUILD_TOOLS = "36.0.0";
const ANDROID_GRADLE_PLUGIN = "8.13.2";
const GRADLE_VERSION = "8.13";
const ANDROID_UPDATE_MAX_FILE_BYTES = 2_000_000_000;
const ANDROID_UPDATE_MAX_TOTAL_BYTES = 4_000_000_000;
const SIGNING_ALIAS = "story-release";
const signingTasks = new Map<string, Promise<SigningIdentity>>();
const androidBuildLocks = new Map<string, Promise<void>>();

interface SigningIdentity {
  keystore: string;
  storePassword: string;
  keyPassword: string;
  certificateFingerprint: string;
}

interface AndroidBuildRecord {
  versionCode: number;
}

export function androidApplicationId(projectId: string): string {
  const suffix = createHash("sha256")
    .update(projectId)
    .digest("hex")
    .slice(0, 16);
  return `ai.ohmygame.story.p${suffix}`;
}

export function androidLocalServerPort(projectId: string): number {
  const suffix = Number.parseInt(
    createHash("sha256").update(projectId).digest("hex").slice(0, 4),
    16,
  );
  return 41_000 + (suffix % 20_000);
}

export async function writeAndroidStoryProject(
  root: string,
  input: {
    name: string;
    applicationId: string;
    localServerPort: number;
    versionCode: number;
    sdkDirectory: string;
    siteDirectory: string;
    siteVersion: string;
    certificateFingerprint: string;
    orientation: "portrait" | "landscape";
  },
): Promise<void> {
  const app = path.join(root, "app");
  const java = path.join(app, "src", "main", "java", "ai", "ohmygame", "story");
  const resources = path.join(app, "src", "main", "res", "values");
  const chineseResources = path.join(
    app,
    "src",
    "main",
    "res",
    "values-zh-rCN",
  );
  const assets = path.join(app, "src", "main", "assets", "site");
  await Promise.all([
    mkdir(java, { recursive: true }),
    mkdir(resources, { recursive: true }),
    mkdir(chineseResources, { recursive: true }),
    mkdir(assets, { recursive: true }),
  ]);
  await cp(input.siteDirectory, assets, { recursive: true });
  const escapedSdk = input.sdkDirectory;
  const packageName = input.applicationId;
  const source = [
    ["settings.gradle", settingsGradle],
    ["build.gradle", rootGradle],
    ["gradle.properties", gradleProperties],
    [
      "local.properties",
      `sdk.dir=${escapedSdk.replace(/\\/g, "\\\\").replace(/:/g, "\\:")}\n`,
    ],
    ["app/build.gradle", appGradle(packageName, input.versionCode)],
    [
      "app/src/main/AndroidManifest.xml",
      manifest(packageName, input.orientation),
    ],
    [
      "app/src/main/res/values/strings.xml",
      strings(input.name, false, input.siteVersion),
    ],
    [
      "app/src/main/res/values-zh-rCN/strings.xml",
      strings(input.name, true, input.siteVersion),
    ],
    [
      "app/src/main/java/ai/ohmygame/story/MainActivity.java",
      mainActivity(input.certificateFingerprint),
    ],
    [
      "app/src/main/java/ai/ohmygame/story/EmbeddedStoryServer.java",
      embeddedStoryServer(input.localServerPort),
    ],
  ] as const;
  await Promise.all(
    source.map(([relative, content]) =>
      writeFile(path.join(root, relative), content),
    ),
  );
}

export async function buildAndroidStoryApp(
  siteDirectory: string,
  projectName: string,
  projectId: string,
  dataDirectory: string,
  artifact: AndroidStoryArtifact,
): Promise<Buffer> {
  const lockKey = createHash("sha256").update(projectId).digest("hex");
  const previous = androidBuildLocks.get(lockKey) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const queued = previous.then(() => current);
  androidBuildLocks.set(lockKey, queued);
  await previous;
  try {
    return await buildAndroidStoryAppLocked(
      siteDirectory,
      projectName,
      projectId,
      dataDirectory,
      artifact,
    );
  } finally {
    release();
    if (androidBuildLocks.get(lockKey) === queued) {
      androidBuildLocks.delete(lockKey);
    }
  }
}

async function buildAndroidStoryAppLocked(
  siteDirectory: string,
  projectName: string,
  projectId: string,
  dataDirectory: string,
  artifact: AndroidStoryArtifact,
): Promise<Buffer> {
  const sdk = await resolveAndroidSdk();
  const gradle = await resolveGradle();
  const signing = await getSigningIdentity(dataDirectory, projectId);
  const recordPath = androidBuildRecordPath(dataDirectory, projectId);
  const record = await readBuildRecord(recordPath);
  if (record.versionCode >= 2_100_000_000) {
    throw new Error(
      "Android versionCode reached the Play limit. A new app identity is required.",
    );
  }
  const versionCode = record.versionCode + 1;
  const siteVersion = await directoryHash(siteDirectory);
  const root = await mkdtemp(path.join(tmpdir(), "puteng-android-story-"));
  try {
    await writeAndroidStoryProject(root, {
      name: projectName,
      applicationId: androidApplicationId(projectId),
      localServerPort: androidLocalServerPort(projectId),
      versionCode,
      sdkDirectory: sdk,
      siteDirectory,
      siteVersion,
      certificateFingerprint: signing.certificateFingerprint,
      orientation: await storyOrientation(siteDirectory),
    });
    await runCommand(
      gradle,
      [
        "--no-daemon",
        artifact === "apk" ? ":app:assembleRelease" : ":app:bundleRelease",
      ],
      root,
      {
        ANDROID_HOME: sdk,
        ANDROID_SDK_ROOT: sdk,
        PUTENG_ANDROID_KEYSTORE: signing.keystore,
        PUTENG_ANDROID_STORE_PASSWORD: signing.storePassword,
        PUTENG_ANDROID_KEY_PASSWORD: signing.keyPassword,
      },
    );
    const output =
      artifact === "apk"
        ? path.join(
            root,
            "app",
            "build",
            "outputs",
            "apk",
            "release",
            "app-release.apk",
          )
        : path.join(
            root,
            "app",
            "build",
            "outputs",
            "bundle",
            "release",
            "app-release.aab",
          );
    const result = await readFile(output);
    await mkdir(path.dirname(recordPath), { recursive: true });
    const temporaryRecord = `${recordPath}.${randomBytes(8).toString("hex")}.tmp`;
    try {
      await writeFile(
        temporaryRecord,
        `${JSON.stringify({ versionCode }, null, 2)}\n`,
      );
      await rename(temporaryRecord, recordPath);
    } finally {
      await rm(temporaryRecord, { force: true });
    }
    return result;
  } catch (cause) {
    throw new Error(
      `Android ${artifact.toUpperCase()} build failed: ${cause instanceof Error ? cause.message : String(cause)}`,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

export async function buildAndroidStoryContentUpdate(
  siteDirectory: string,
  projectId: string,
  dataDirectory: string,
): Promise<Buffer> {
  const signing = await getSigningIdentity(dataDirectory, projectId);
  const root = await mkdtemp(path.join(tmpdir(), "puteng-android-update-"));
  try {
    const contentRoot = path.join(root, "content");
    await mkdir(contentRoot, { recursive: true });
    const files = ["manifest.json", "playable.json"];
    for (const file of await filesUnderIfPresent(
      path.join(siteDirectory, "assets", "media"),
    )) {
      files.push(`assets/media/${file}`);
    }
    const entries: { path: string; size: number; sha256: string }[] = [];
    let totalBytes = 0;
    for (const relative of files.sort()) {
      const source = path.join(siteDirectory, ...relative.split("/"));
      const fileStats = await stat(source);
      if (fileStats.size > ANDROID_UPDATE_MAX_FILE_BYTES) {
        throw new Error(
          `Update file exceeds the ${ANDROID_UPDATE_MAX_FILE_BYTES}-byte limit: ${relative}`,
        );
      }
      totalBytes += fileStats.size;
      if (totalBytes > ANDROID_UPDATE_MAX_TOTAL_BYTES) {
        throw new Error(
          `Content update exceeds the ${ANDROID_UPDATE_MAX_TOTAL_BYTES}-byte total limit.`,
        );
      }
      const target = path.join(contentRoot, ...relative.split("/"));
      await mkdir(path.dirname(target), { recursive: true });
      await cp(source, target);
      entries.push({
        path: relative,
        size: fileStats.size,
        sha256: await fileHash(source),
      });
    }
    await writeFile(
      path.join(contentRoot, "content-update.json"),
      `${JSON.stringify(
        {
          schema: "putenggame/android-content-update",
          version: 1,
          applicationId: androidApplicationId(projectId),
          files: entries,
        },
        null,
        2,
      )}\n`,
    );
    const unsignedArchive = path.join(root, "content-update-unsigned.zip");
    await writeZip(contentRoot, unsignedArchive);
    const signedArchive = path.join(root, "content-update.zip");
    await runCommand(
      resolveJavaTool("jarsigner"),
      [
        "-keystore",
        signing.keystore,
        "-storetype",
        "JKS",
        "-storepass:env",
        "PUTENG_ANDROID_STORE_PASSWORD",
        "-keypass:env",
        "PUTENG_ANDROID_KEY_PASSWORD",
        "-signedjar",
        signedArchive,
        unsignedArchive,
        SIGNING_ALIAS,
      ],
      root,
      {
        PUTENG_ANDROID_STORE_PASSWORD: signing.storePassword,
        PUTENG_ANDROID_KEY_PASSWORD: signing.keyPassword,
      },
    );
    return await readFile(signedArchive);
  } catch (cause) {
    throw new Error(
      `Android content update export failed: ${cause instanceof Error ? cause.message : String(cause)}`,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

async function getSigningIdentity(
  dataDirectory: string,
  projectId: string,
): Promise<SigningIdentity> {
  const key = createHash("sha256").update(projectId).digest("hex");
  const existing = signingTasks.get(key);
  if (existing) return existing;
  const task = createSigningIdentity(dataDirectory, key);
  signingTasks.set(key, task);
  try {
    return await task;
  } finally {
    signingTasks.delete(key);
  }
}

async function createSigningIdentity(
  dataDirectory: string,
  key: string,
): Promise<SigningIdentity> {
  const directory = path.join(dataDirectory, "android-signing");
  const keystore = path.join(directory, `${key}.jks`);
  const secretPath = path.join(directory, `${key}.json`);
  await mkdir(directory, { recursive: true });
  let credentials: { storePassword: string; keyPassword: string };
  const hasKey = await readFile(keystore).then(
    () => true,
    () => false,
  );
  const hasSecret = await readFile(secretPath).then(
    () => true,
    () => false,
  );
  if (hasKey !== hasSecret) {
    throw new Error(
      "Android signing data is incomplete. Restore both the keystore and its matching credentials before building; do not create a replacement key.",
    );
  }
  if (hasKey && hasSecret) {
    try {
      credentials = JSON.parse(
        await readFile(secretPath, "utf8"),
      ) as typeof credentials;
    } catch {
      throw new Error("Android signing credentials are invalid.");
    }
  } else {
    credentials = {
      storePassword: randomBytes(32).toString("base64url"),
      keyPassword: randomBytes(32).toString("base64url"),
    };
    const temporary = await mkdtemp(path.join(directory, `${key}.`));
    const temporaryKey = path.join(temporary, "release.jks");
    const temporarySecret = path.join(temporary, "credentials.json");
    try {
      await runCommand(
        resolveJavaTool("keytool"),
        [
          "-genkeypair",
          "-keystore",
          temporaryKey,
          "-storetype",
          "JKS",
          "-storepass:env",
          "PUTENG_ANDROID_STORE_PASSWORD",
          "-keypass:env",
          "PUTENG_ANDROID_KEY_PASSWORD",
          "-alias",
          SIGNING_ALIAS,
          "-keyalg",
          "RSA",
          "-keysize",
          "3072",
          "-validity",
          "10000",
          "-dname",
          "CN=Interactive Story, O=puteng game",
          "-noprompt",
        ],
        temporary,
        {
          PUTENG_ANDROID_STORE_PASSWORD: credentials.storePassword,
          PUTENG_ANDROID_KEY_PASSWORD: credentials.keyPassword,
        },
      );
      await writeFile(temporarySecret, `${JSON.stringify(credentials)}\n`, {
        mode: 0o600,
      });
      await chmod(temporarySecret, 0o600).catch(() => undefined);
      await rename(temporaryKey, keystore);
      await rename(temporarySecret, secretPath);
    } finally {
      await rm(temporary, { recursive: true, force: true });
    }
  }
  if (
    typeof credentials.storePassword !== "string" ||
    typeof credentials.keyPassword !== "string"
  ) {
    throw new Error("Android signing credentials are invalid.");
  }
  const pem = await runCommand(
    resolveJavaTool("keytool"),
    [
      "-exportcert",
      "-rfc",
      "-keystore",
      keystore,
      "-storetype",
      "JKS",
      "-storepass:env",
      "PUTENG_ANDROID_STORE_PASSWORD",
      "-alias",
      SIGNING_ALIAS,
    ],
    directory,
    { PUTENG_ANDROID_STORE_PASSWORD: credentials.storePassword },
  );
  const certificate = new X509Certificate(pem.stdout);
  return {
    keystore,
    ...credentials,
    certificateFingerprint: certificate.fingerprint256
      .replaceAll(":", "")
      .toLowerCase(),
  };
}

async function resolveAndroidSdk(): Promise<string> {
  const configured = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT;
  const candidates = configured
    ? [configured]
    : [
        path.join(homedir(), "AppData", "Local", "Android", "Sdk"),
        path.join(homedir(), "Library", "Android", "sdk"),
        path.join(homedir(), "Android", "Sdk"),
      ];
  for (const sdk of candidates) {
    try {
      await readFile(
        path.join(
          sdk,
          "platforms",
          `android-${ANDROID_COMPILE_SDK}`,
          "android.jar",
        ),
      );
      await readFile(
        path.join(
          sdk,
          "build-tools",
          ANDROID_BUILD_TOOLS,
          process.platform === "win32" ? "aapt2.exe" : "aapt2",
        ),
      );
      return sdk;
    } catch {
      continue;
    }
  }
  throw new Error(
    `Android SDK Platform ${ANDROID_COMPILE_SDK} and Build Tools ${ANDROID_BUILD_TOOLS} are required. Install them with Android Studio SDK Manager, then set ANDROID_HOME or ANDROID_SDK_ROOT.`,
  );
}

async function resolveGradle(): Promise<string> {
  const command = process.platform === "win32" ? "gradle.bat" : "gradle";
  const local =
    process.env.LOCALAPPDATA ?? path.join(homedir(), "AppData", "Local");
  const candidates = [
    path.join(local, "puteng-game", `gradle-${GRADLE_VERSION}`, "bin", command),
    path.join(
      homedir(),
      ".gradle",
      "wrapper",
      "dists",
      `gradle-${GRADLE_VERSION}-bin`,
    ),
  ];
  for (const candidate of candidates) {
    try {
      const info = await readFile(candidate).then(() => candidate);
      return info;
    } catch {
      try {
        for (const hash of await readdir(candidate)) {
          const executable = path.join(
            candidate,
            hash,
            `gradle-${GRADLE_VERSION}`,
            "bin",
            command,
          );
          await readFile(executable);
          return executable;
        }
      } catch {
        continue;
      }
    }
  }
  try {
    const result = await runCommand(command, ["--version"], process.cwd());
    if (result.code === 0) return command;
  } catch {
    // Report the specific setup needed below.
  }
  throw new Error(
    `Gradle ${GRADLE_VERSION} is required. Install it or add it to PATH; the Android build plugin will resolve from Google's Maven repository on first build.`,
  );
}

function resolveJavaTool(name: "keytool" | "jarsigner"): string {
  const executable = process.platform === "win32" ? `${name}.exe` : name;
  const javaHome = process.env.JAVA_HOME;
  if (javaHome) return path.join(javaHome, "bin", executable);
  return executable;
}

async function runCommand(
  command: string,
  args: string[],
  cwd: string,
  env: Record<string, string> = {},
): Promise<{ code: number; stdout: Buffer; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      env: { ...process.env, ...env },
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
      shell: process.platform === "win32" && /\.(?:bat|cmd)$/iu.test(command),
    });
    const stdout: Buffer[] = [];
    let stderr = "";
    child.stdout?.on("data", (chunk: Buffer) => stdout.push(chunk));
    child.stderr?.on("data", (chunk: Buffer) => {
      stderr = `${stderr}${String(chunk)}`.slice(-8_000);
    });
    child.once("error", reject);
    child.once("exit", (code) => {
      if (code === 0) resolve({ code, stdout: Buffer.concat(stdout), stderr });
      else
        reject(
          new Error(
            stderr.trim() ||
              `${path.basename(command)} exited with status ${code ?? "unknown"}.`,
          ),
        );
    });
  });
}

async function directoryHash(directory: string): Promise<string> {
  const hash = createHash("sha256");
  for (const relative of await filesUnder(directory)) {
    hash.update(relative);
    hash.update("\0");
    hash.update(await fileHash(path.join(directory, ...relative.split("/"))));
    hash.update("\0");
  }
  return hash.digest("hex");
}

async function fileHash(file: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}

async function storyOrientation(
  siteDirectory: string,
): Promise<"portrait" | "landscape"> {
  try {
    const definition = JSON.parse(
      await readFile(path.join(siteDirectory, "playable.json"), "utf8"),
    ) as { graph?: { viewport?: { width?: number; height?: number } } };
    const viewport = definition.graph?.viewport;
    return viewport && (viewport.width ?? 0) > (viewport.height ?? 0)
      ? "landscape"
      : "portrait";
  } catch {
    return "portrait";
  }
}

async function filesUnder(root: string, relative = ""): Promise<string[]> {
  const files: string[] = [];
  for (const entry of (
    await readdir(path.join(root, relative), { withFileTypes: true })
  ).sort((left, right) => left.name.localeCompare(right.name))) {
    const child = relative ? `${relative}/${entry.name}` : entry.name;
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) files.push(...(await filesUnder(root, child)));
    else if (entry.isFile()) files.push(child);
  }
  return files;
}

async function filesUnderIfPresent(root: string): Promise<string[]> {
  try {
    return await filesUnder(root);
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw cause;
  }
}

async function writeZip(source: string, outputPath: string): Promise<void> {
  const zip = new ZipFile();
  for (const relative of await filesUnder(source)) {
    zip.addFile(path.join(source, ...relative.split("/")), relative, {
      mtime: new Date(1980, 0, 2),
      forceDosTimestamp: true,
    });
  }
  const output = zip.outputStream as Readable;
  zip.once("error", (error) => output.destroy(error));
  const completed = pipeline(output, createWriteStream(outputPath));
  zip.end();
  await completed;
}

function androidBuildRecordPath(
  dataDirectory: string,
  projectId: string,
): string {
  const key = createHash("sha256").update(projectId).digest("hex");
  return path.join(dataDirectory, "android-builds", `${key}.json`);
}

async function readBuildRecord(file: string): Promise<AndroidBuildRecord> {
  try {
    const value = JSON.parse(
      await readFile(file, "utf8"),
    ) as AndroidBuildRecord;
    return Number.isSafeInteger(value.versionCode) && value.versionCode >= 0
      ? value
      : { versionCode: 0 };
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === "ENOENT")
      return { versionCode: 0 };
    throw new Error("Android build version data is invalid.");
  }
}

const settingsGradle = `
pluginManagement { repositories { google(); mavenCentral(); gradlePluginPortal() } }
dependencyResolutionManagement { repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS); repositories { google(); mavenCentral() } }
rootProject.name = "PutengStory"
include(":app")
`.trimStart();

const rootGradle = `
plugins {
    id 'com.android.application' version '${ANDROID_GRADLE_PLUGIN}' apply false
}
`;

const gradleProperties = `
org.gradle.jvmargs=-Xmx3g -Dfile.encoding=UTF-8
org.gradle.parallel=true
android.useAndroidX=true
`;

function appGradle(applicationId: string, versionCode: number): string {
  return `
plugins {
    id 'com.android.application'
}

def signingStore = System.getenv("PUTENG_ANDROID_KEYSTORE")
def signingStorePassword = System.getenv("PUTENG_ANDROID_STORE_PASSWORD")
def signingKeyPassword = System.getenv("PUTENG_ANDROID_KEY_PASSWORD")

android {
    namespace 'ai.ohmygame.story'
    compileSdk ${ANDROID_COMPILE_SDK}
    buildToolsVersion '${ANDROID_BUILD_TOOLS}'

    defaultConfig {
        applicationId '${applicationId}'
        minSdk 23
        targetSdk 36
        versionCode ${versionCode}
        versionName '1.0.${versionCode}'
    }

    signingConfigs {
        release {
            storeFile file(signingStore)
            storePassword signingStorePassword
            keyAlias '${SIGNING_ALIAS}'
            keyPassword signingKeyPassword
            storeType 'JKS'
        }
    }

    buildTypes {
        release {
            signingConfig signingConfigs.release
            minifyEnabled false
        }
    }
}
`;
}

function manifest(
  applicationId: string,
  orientation: "portrait" | "landscape",
): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <uses-permission android:name="android.permission.INTERNET" />
    <application android:allowBackup="false" android:label="@string/app_name" android:theme="@android:style/Theme.Material.Light.NoActionBar" android:usesCleartextTraffic="true">
        <activity android:name="ai.ohmygame.story.MainActivity" android:configChanges="orientation|screenSize|keyboardHidden" android:exported="true" android:screenOrientation="${orientation}">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
    </application>
</manifest>
`;
}

function strings(name: string, chinese: boolean, siteVersion: string): string {
  const copy = chinese
    ? {
        preparing: "正在准备作品…",
        ready: "作品已就绪",
        play: "开始播放",
        import: "导入内容更新包",
        reset: "恢复初始内容",
        importing: "正在校验并导入…",
        imported: "内容更新已导入",
        noUpdate: "当前使用应用内置内容",
        resetDone: "已恢复应用内置内容",
        importFailed: "导入失败：",
        confirmReset: "恢复后将移除已导入的内容更新。是否继续？",
        siteVersion: "播放器版本标识",
        updateApplied: "内容更新已生效",
        updateSignature: "更新包签名无效或与此应用不匹配。",
      }
    : {
        preparing: "Preparing story...",
        ready: "Story is ready",
        play: "Play",
        import: "Import content update",
        reset: "Restore original content",
        importing: "Verifying and importing...",
        imported: "Content update imported",
        noUpdate: "Using the content bundled with this app",
        resetDone: "Bundled content restored",
        importFailed: "Import failed: ",
        confirmReset: "This removes the imported content update. Continue?",
        siteVersion: "Player version marker",
        updateApplied: "Content update applied",
        updateSignature:
          "The update signature is invalid or does not match this app.",
      };
  return `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <string name="app_name">${escapeXml(name)}</string>
    <string name="preparing">${copy.preparing}</string>
    <string name="ready">${copy.ready}</string>
    <string name="play">${copy.play}</string>
    <string name="import_update">${copy.import}</string>
    <string name="restore_content">${copy.reset}</string>
    <string name="importing">${copy.importing}</string>
    <string name="imported">${copy.imported}</string>
    <string name="no_update">${copy.noUpdate}</string>
    <string name="restore_done">${copy.resetDone}</string>
    <string name="import_failed">${copy.importFailed}</string>
    <string name="confirm_restore">${copy.confirmReset}</string>
    <string name="site_version">${siteVersion}</string>
    <string name="update_applied">${copy.updateApplied}</string>
    <string name="update_signature">${copy.updateSignature}</string>
</resources>
`;
}

function mainActivity(certificateFingerprint: string): string {
  return `package ai.ohmygame.story;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.ByteArrayOutputStream;
import java.security.MessageDigest;
import java.security.cert.Certificate;
import java.util.ArrayList;
import java.util.Enumeration;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.jar.JarEntry;
import java.util.jar.JarInputStream;
import org.json.JSONArray;
import org.json.JSONObject;

public final class MainActivity extends Activity {
    private static final int PICK_UPDATE = 41;
    private static final String TRUSTED_CERT = "${certificateFingerprint}";
    private EmbeddedStoryServer server;
    private WebView webView;
    private TextView status;
    private Button playButton;
    private Button importButton;
    private Button restoreButton;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        showHome(getString(R.string.ready));
    }

    private void showHome(String message) {
        getWindow().getDecorView().setSystemUiVisibility(0);
        if (webView != null) {
            webView.stopLoading();
            webView.destroy();
            webView = null;
        }
        if (server != null) {
            server.close();
            server = null;
        }
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER);
        root.setPadding(dp(28), dp(24), dp(28), dp(24));
        root.setBackgroundColor(Color.rgb(18, 22, 29));

        TextView title = new TextView(this);
        title.setText(getString(R.string.app_name));
        title.setTextColor(Color.WHITE);
        title.setTextSize(24);
        title.setGravity(Gravity.CENTER);
        root.addView(title, new LinearLayout.LayoutParams(-1, -2));

        status = new TextView(this);
        status.setText(message);
        status.setTextColor(Color.rgb(190, 199, 211));
        status.setTextSize(15);
        status.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams statusParams = new LinearLayout.LayoutParams(-1, -2);
        statusParams.topMargin = dp(12);
        root.addView(status, statusParams);

        playButton = addButton(root, R.string.play, view -> playStory());
        importButton = addButton(root, R.string.import_update, view -> chooseUpdate());
        restoreButton = addButton(root, R.string.restore_content, view -> confirmRestore());
        restoreButton.setVisibility(hasUpdate() ? View.VISIBLE : View.GONE);
        playButton.setEnabled(true);
        importButton.setEnabled(true);
        setContentView(root);
    }

    private Button addButton(LinearLayout root, int label, View.OnClickListener click) {
        Button button = new Button(this);
        button.setText(label);
        button.setOnClickListener(click);
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
        params.topMargin = dp(14);
        root.addView(button, params);
        return button;
    }

    private void playStory() {
        if (status != null) status.setText(R.string.preparing);
        if (playButton != null) playButton.setEnabled(false);
        new Thread(() -> {
            try {
                EmbeddedStoryServer started = new EmbeddedStoryServer(getAssets(), getFilesDir(), getString(R.string.site_version));
                started.start();
                runOnUiThread(() -> {
                    server = started;
                    getWindow().getDecorView().setSystemUiVisibility(5894 | 1024 | 512);
                    webView = new WebView(this);
                    webView.setBackgroundColor(Color.BLACK);
                    webView.getSettings().setJavaScriptEnabled(true);
                    webView.getSettings().setDomStorageEnabled(true);
                    webView.getSettings().setMediaPlaybackRequiresUserGesture(false);
                    webView.getSettings().setAllowFileAccess(false);
                    webView.getSettings().setAllowContentAccess(false);
                    webView.getSettings().setMixedContentMode(android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW);
                    webView.setWebChromeClient(new WebChromeClient());
                    webView.setWebViewClient(new WebViewClient() {
                        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                            return !("127.0.0.1".equals(request.getUrl().getHost()) && request.getUrl().getPort() == server.port());
                        }
                    });
                    setContentView(webView);
                    webView.loadUrl("http://127.0.0.1:" + server.port() + "/");
                });
            } catch (Exception error) {
                runOnUiThread(() -> showHome(error.getMessage() == null ? getString(R.string.preparing) : error.getMessage()));
            }
        }).start();
    }

    private void chooseUpdate() {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("application/zip");
        startActivityForResult(intent, PICK_UPDATE);
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != PICK_UPDATE || resultCode != RESULT_OK || data == null || data.getData() == null) return;
        Uri uri = data.getData();
        showHome(getString(R.string.importing));
        importButton.setEnabled(false);
        new Thread(() -> {
            try {
                importUpdate(uri);
                runOnUiThread(() -> showHome(getString(R.string.imported)));
            } catch (Exception error) {
                String detail = error.getMessage() == null ? getString(R.string.update_signature) : error.getMessage();
                runOnUiThread(() -> showHome(getString(R.string.import_failed) + detail));
            }
        }).start();
    }

    private void importUpdate(Uri uri) throws Exception {
        File stage = new File(getFilesDir(), "story-content-next");
        File current = new File(getFilesDir(), "story-content");
        File backup = new File(getFilesDir(), "story-content-backup");
        deleteRecursively(stage);
        if (!stage.mkdirs() && !stage.isDirectory()) throw new Exception("Cannot create staging folder.");

        JSONObject update = null;
        Map<String, EntryDigest> payload = new HashMap<>();
        Set<String> seen = new HashSet<>();
        long totalBytes = 0;
        try (InputStream raw = getContentResolver().openInputStream(uri);
             JarInputStream jar = new JarInputStream(new BufferedInputStream(raw), true)) {
            if (raw == null) throw new Exception("Cannot open the selected file.");
            JarEntry entry;
            byte[] buffer = new byte[64 * 1024];
            while ((entry = jar.getNextJarEntry()) != null) {
                String name = entry.getName();
                if (entry.isDirectory()) continue;
                if (isSignatureFile(name)) {
                    drain(jar, buffer);
                    continue;
                }
                if (!isAllowedUpdatePath(name) || !seen.add(name)) throw new Exception(getString(R.string.update_signature));
                File destination = new File(stage, name).getCanonicalFile();
                if (!isWithin(stage, destination)) throw new Exception(getString(R.string.update_signature));
                File parent = destination.getParentFile();
                if (parent != null && !parent.exists() && !parent.mkdirs()) throw new Exception("Cannot create update folders.");
                MessageDigest digest = MessageDigest.getInstance("SHA-256");
                long entryBytes = 0;
                ByteArrayOutputStreamMaybe metadata = "content-update.json".equals(name) ? new ByteArrayOutputStreamMaybe(4 * 1024 * 1024) : null;
                try (BufferedOutputStream output = metadata == null ? new BufferedOutputStream(new FileOutputStream(destination)) : null) {
                    int count;
                    while ((count = jar.read(buffer)) != -1) {
                        entryBytes += count;
                        totalBytes += count;
                        if (entryBytes > ${ANDROID_UPDATE_MAX_FILE_BYTES}L || totalBytes > ${ANDROID_UPDATE_MAX_TOTAL_BYTES}L) throw new Exception("The update package is too large.");
                        digest.update(buffer, 0, count);
                        if (metadata != null) metadata.write(buffer, 0, count);
                        else output.write(buffer, 0, count);
                    }
                    if (output != null) output.close();
                }
                verifyEntryCertificate(jar.getCertificates());
                EntryDigest result = new EntryDigest(entryBytes, hex(digest.digest()));
                if (metadata != null) {
                    update = new JSONObject(new String(metadata.toByteArray(), java.nio.charset.StandardCharsets.UTF_8));
                    destination.delete();
                } else {
                    payload.put(name, result);
                }
            }
        } catch (Exception error) {
            deleteRecursively(stage);
            throw error;
        }
        if (update == null) {
            deleteRecursively(stage);
            throw new Exception(getString(R.string.update_signature));
        }
        verifyUpdateManifest(update, payload);
        new File(stage, "content-update.json").delete();
        deleteRecursively(backup);
        boolean hadPrevious = current.exists();
        if (hadPrevious && !current.renameTo(backup)) {
            deleteRecursively(stage);
            throw new Exception("Cannot preserve the current content.");
        }
        if (!stage.renameTo(current)) {
            if (hadPrevious) backup.renameTo(current);
            deleteRecursively(stage);
            throw new Exception("Cannot activate the imported content.");
        }
        deleteRecursively(backup);
    }

    private void verifyUpdateManifest(JSONObject update, Map<String, EntryDigest> payload) throws Exception {
        if (!"putenggame/android-content-update".equals(update.optString("schema"))
            || update.optInt("version", -1) != 1
            || !getPackageName().equals(update.optString("applicationId"))) {
            throw new Exception(getString(R.string.update_signature));
        }
        JSONArray files = update.optJSONArray("files");
        if (files == null || files.length() != payload.size()) throw new Exception(getString(R.string.update_signature));
        Set<String> declared = new HashSet<>();
        for (int i = 0; i < files.length(); i++) {
            JSONObject file = files.getJSONObject(i);
            String name = file.optString("path");
            EntryDigest actual = payload.get(name);
            if (!isAllowedPayloadPath(name) || actual == null || !declared.add(name)
                || actual.size != file.optLong("size", -1)
                || !actual.sha256.equals(file.optString("sha256"))) {
                throw new Exception(getString(R.string.update_signature));
            }
        }
        if (!declared.equals(payload.keySet())
            || !payload.containsKey("manifest.json")
            || !payload.containsKey("playable.json")) {
            throw new Exception(getString(R.string.update_signature));
        }
    }

    private void verifyEntryCertificate(Certificate[] certificates) throws Exception {
        if (certificates == null || certificates.length == 0) throw new Exception(getString(R.string.update_signature));
        for (Certificate certificate : certificates) {
            String fingerprint = hex(MessageDigest.getInstance("SHA-256").digest(certificate.getEncoded()));
            if (TRUSTED_CERT.equals(fingerprint)) return;
        }
        throw new Exception(getString(R.string.update_signature));
    }

    private boolean isSignatureFile(String name) {
        String normalized = name.toUpperCase(java.util.Locale.ROOT);
        return normalized.startsWith("META-INF/")
            && (normalized.endsWith(".SF") || normalized.endsWith(".RSA") || normalized.endsWith(".DSA")
                || normalized.endsWith(".EC") || normalized.equals("META-INF/MANIFEST.MF"));
    }

    private boolean isAllowedUpdatePath(String name) {
        return "content-update.json".equals(name) || isAllowedPayloadPath(name);
    }

    private boolean isAllowedPayloadPath(String name) {
        return "manifest.json".equals(name)
            || "playable.json".equals(name)
            || name.matches("assets/media/[a-f0-9]{64}(?:\\\\.[a-z0-9]{1,10})?");
    }

    private boolean isWithin(File root, File child) throws Exception {
        String rootPath = root.getCanonicalPath();
        String childPath = child.getCanonicalPath();
        return childPath.equals(rootPath) || childPath.startsWith(rootPath + File.separator);
    }

    private void confirmRestore() {
        new AlertDialog.Builder(this)
            .setMessage(R.string.confirm_restore)
            .setNegativeButton(android.R.string.cancel, null)
            .setPositiveButton(android.R.string.ok, (dialog, which) -> {
                deleteRecursively(new File(getFilesDir(), "story-content"));
                showHome(getString(R.string.restore_done));
            })
            .show();
    }

    private boolean hasUpdate() {
        return new File(getFilesDir(), "story-content/manifest.json").isFile();
    }

    private void drain(InputStream input, byte[] buffer) throws Exception {
        while (input.read(buffer) != -1) { }
    }

    private String hex(byte[] bytes) {
        StringBuilder result = new StringBuilder(bytes.length * 2);
        for (byte value : bytes) result.append(String.format(java.util.Locale.ROOT, "%02x", value & 0xff));
        return result.toString();
    }

    private void deleteRecursively(File file) {
        if (!file.exists()) return;
        File[] children = file.listFiles();
        if (children != null) for (File child : children) deleteRecursively(child);
        file.delete();
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    @Override public void onBackPressed() {
        if (webView != null) showHome(getString(hasUpdate() ? R.string.update_applied : R.string.no_update));
        else super.onBackPressed();
    }

    private static final class EntryDigest {
        final long size;
        final String sha256;
        EntryDigest(long size, String sha256) { this.size = size; this.sha256 = sha256; }
    }

    private static final class ByteArrayOutputStreamMaybe extends java.io.ByteArrayOutputStream {
        private final int maxBytes;
        ByteArrayOutputStreamMaybe(int maxBytes) { this.maxBytes = maxBytes; }
        @Override public synchronized void write(byte[] bytes, int offset, int length) {
            if (count + length > maxBytes) throw new IllegalArgumentException("Update metadata is too large.");
            super.write(bytes, offset, length);
        }
    }
}
`;
}

function escapeXml(value: string): string {
  return value.replace(
    /[<>&'"]/g,
    (character) =>
      ({
        "<": "&lt;",
        ">": "&gt;",
        "&": "&amp;",
        "'": "&apos;",
        '"': "&quot;",
      })[character]!,
  );
}

function embeddedStoryServer(localServerPort: number): string {
  return `package ai.ohmygame.story;

import android.content.res.AssetManager;
import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.Locale;

final class EmbeddedStoryServer {
    private final AssetManager assets;
    private final File files;
    private final String siteVersion;
    private volatile boolean running;
    private ServerSocket socket;
    private Thread acceptThread;
    private File bundledSite;
    private File updateSite;

    EmbeddedStoryServer(AssetManager assets, File files, String siteVersion) {
        this.assets = assets;
        this.files = files;
        this.siteVersion = siteVersion;
    }

    void start() throws Exception {
        bundledSite = new File(files, "story-site");
        updateSite = new File(files, "story-content");
        File marker = new File(bundledSite, ".site-version");
        String installedVersion = marker.isFile()
            ? new String(readFile(marker), StandardCharsets.UTF_8)
            : "";
        if (!siteVersion.equals(installedVersion)) {
            deleteRecursively(bundledSite);
            copyAssets("site", bundledSite);
            writeFile(new File(bundledSite, ".site-version"), siteVersion.getBytes(StandardCharsets.UTF_8));
        }
        socket = new ServerSocket(${localServerPort}, 16, InetAddress.getByName("127.0.0.1"));
        running = true;
        acceptThread = new Thread(() -> {
            while (running) {
                try {
                    Socket client = socket.accept();
                    new Thread(() -> serve(client), "puteng-story-request").start();
                } catch (Exception error) {
                    if (running) android.util.Log.w("PutengStory", "Local request failed", error);
                }
            }
        }, "puteng-story-http");
        acceptThread.start();
    }

    int port() { return socket.getLocalPort(); }

    private void copyAssets(String source, File destination) throws Exception {
        destination.mkdirs();
        for (String child : assets.list(source)) {
            String relative = source + "/" + child;
            String[] descendants = assets.list(relative);
            File output = new File(destination, child);
            if (descendants != null && descendants.length > 0) {
                copyAssets(relative, output);
            } else {
                output.getParentFile().mkdirs();
                try (InputStream input = assets.open(relative)) {
                    copyFile(input, output);
                }
            }
        }
    }

    private byte[] readFile(File file) throws Exception {
        try (InputStream input = new FileInputStream(file);
             ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[8192];
            int count;
            while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
            return output.toByteArray();
        }
    }

    private void writeFile(File file, byte[] content) throws Exception {
        File parent = file.getParentFile();
        if (parent != null && !parent.exists() && !parent.mkdirs()) throw new Exception("Cannot create story folders.");
        try (FileOutputStream output = new FileOutputStream(file)) {
            output.write(content);
        }
    }

    private void copyFile(InputStream input, File file) throws Exception {
        try (FileOutputStream output = new FileOutputStream(file)) {
            byte[] buffer = new byte[65536];
            int count;
            while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
        }
    }

    private void serve(Socket client) {
        try (Socket connection = client;
             BufferedInputStream input = new BufferedInputStream(connection.getInputStream());
             BufferedOutputStream output = new BufferedOutputStream(connection.getOutputStream())) {
            String request = readLine(input);
            if (request == null) return;
            String[] parts = request.split(" ");
            boolean head = parts.length > 0 && "HEAD".equals(parts[0]);
            if (parts.length < 2 || (!"GET".equals(parts[0]) && !head)) {
                respond(output, 405, "Method Not Allowed", "text/plain", new byte[0], null, true);
                return;
            }
            String rawPath = parts[1].split("\\\\?", 2)[0];
            String decoded = URLDecoder.decode(rawPath, StandardCharsets.UTF_8.name()).replace('\\\\', '/');
            if (decoded.equals("/")) decoded = "/index.html";
            String range = null;
            while (true) {
                String header = readLine(input);
                if (header == null || header.isEmpty()) break;
                if (header.regionMatches(true, 0, "Range:", 0, 6)) range = header.substring(6).trim();
            }
            serveFile(output, decoded, head, range);
        } catch (Exception error) {
            android.util.Log.w("PutengStory", "Unable to serve local file", error);
        }
    }

    private void serveFile(OutputStream output, String requestPath, boolean head, String range) throws Exception {
        File bundled = bundledSite.getCanonicalFile();
        File relative = new File(requestPath.substring(1));
        if (relative.isAbsolute()) {
            respond(output, 403, "Forbidden", "text/plain", new byte[0], null, head);
            return;
        }
        File updated = new File(updateSite, relative.getPath()).getCanonicalFile();
        File updateRoot = updateSite.getCanonicalFile();
        boolean isUpdated = isWithin(updateRoot, updated) && updated.isFile();
        File file = isUpdated
            ? updated
            : new File(bundled, relative.getPath()).getCanonicalFile();
        if (!isWithin(isUpdated ? updateRoot : bundled, file)) {
            respond(output, 403, "Forbidden", "text/plain", new byte[0], null, head);
            return;
        }
        if (!file.isFile()) {
            respond(output, 404, "Not Found", "text/plain", new byte[0], null, head);
            return;
        }
        long size = file.length();
        long start = 0;
        long end = size - 1;
        int code = 200;
        if (range != null && range.startsWith("bytes=")) {
            String[] bounds = range.substring(6).split("-", 2);
            if (bounds.length != 2 || range.contains(",")) {
                respond(output, 416, "Range Not Satisfiable", "text/plain", new byte[0], "Content-Range: bytes */" + size + "\\r\\n", head);
                return;
            }
            if (bounds[0].isEmpty()) start = Math.max(0, size - Long.parseLong(bounds[1]));
            else start = Long.parseLong(bounds[0]);
            if (!bounds[1].isEmpty()) end = Math.min(size - 1, Long.parseLong(bounds[1]));
            if (start > end || start >= size) {
                respond(output, 416, "Range Not Satisfiable", "text/plain", new byte[0], "Content-Range: bytes */" + size + "\\r\\n", head);
                return;
            }
            code = 206;
        }
        long length = size == 0 ? 0 : end - start + 1;
        output.write(("HTTP/1.1 " + code + (code == 206 ? " Partial Content" : " OK") + "\\r\\n"
            + "Content-Type: " + mime(file.getName()) + "\\r\\n"
            + "Content-Length: " + length + "\\r\\n"
            + "Accept-Ranges: bytes\\r\\n"
            + (code == 206 ? "Content-Range: bytes " + start + "-" + end + "/" + size + "\\r\\n" : "")
            + "Connection: close\\r\\n\\r\\n").getBytes(StandardCharsets.US_ASCII));
        if (!head && length > 0) {
            try (FileInputStream stream = new FileInputStream(file)) {
                stream.getChannel().position(start);
                byte[] buffer = new byte[65536];
                long remaining = length;
                while (remaining > 0) {
                    int count = stream.read(buffer, 0, (int) Math.min(buffer.length, remaining));
                    if (count < 0) break;
                    output.write(buffer, 0, count);
                    remaining -= count;
                }
            }
        }
        output.flush();
    }

    private boolean isWithin(File root, File child) throws Exception {
        String rootPath = root.getCanonicalPath();
        String childPath = child.getCanonicalPath();
        return childPath.equals(rootPath) || childPath.startsWith(rootPath + File.separator);
    }

    private void respond(OutputStream output, int code, String label, String mime, byte[] body, String extra, boolean head) throws Exception {
        output.write(("HTTP/1.1 " + code + " " + label + "\\r\\nContent-Type: " + mime
            + "\\r\\nContent-Length: " + body.length + "\\r\\n"
            + (extra == null ? "" : extra) + "Connection: close\\r\\n\\r\\n").getBytes(StandardCharsets.US_ASCII));
        if (!head) output.write(body);
        output.flush();
    }

    private String readLine(InputStream input) throws Exception {
        StringBuilder line = new StringBuilder();
        int previous = -1;
        int current;
        while ((current = input.read()) != -1) {
            if (previous == '\\r' && current == '\\n') {
                line.setLength(Math.max(0, line.length() - 1));
                return line.toString();
            }
            line.append((char) current);
            previous = current;
            if (line.length() > 8192) return null;
        }
        return null;
    }

    private String mime(String name) {
        String value = name.toLowerCase(Locale.ROOT);
        if (value.endsWith(".html")) return "text/html; charset=utf-8";
        if (value.endsWith(".js") || value.endsWith(".mjs")) return "text/javascript; charset=utf-8";
        if (value.endsWith(".css")) return "text/css; charset=utf-8";
        if (value.endsWith(".json") || value.endsWith(".webmanifest")) return "application/json; charset=utf-8";
        if (value.endsWith(".svg")) return "image/svg+xml";
        if (value.endsWith(".png")) return "image/png";
        if (value.endsWith(".webp")) return "image/webp";
        if (value.endsWith(".jpg") || value.endsWith(".jpeg")) return "image/jpeg";
        if (value.endsWith(".mp4") || value.endsWith(".m4v")) return "video/mp4";
        if (value.endsWith(".webm")) return "video/webm";
        if (value.endsWith(".mov")) return "video/quicktime";
        if (value.endsWith(".mp3")) return "audio/mpeg";
        if (value.endsWith(".wav")) return "audio/wav";
        if (value.endsWith(".ogg")) return "audio/ogg";
        if (value.endsWith(".woff2")) return "font/woff2";
        return "application/octet-stream";
    }

    void close() {
        running = false;
        try { if (socket != null) socket.close(); } catch (Exception ignored) { }
    }

    private void deleteRecursively(File file) throws Exception {
        if (!file.exists()) return;
        File[] children = file.listFiles();
        if (children != null) for (File child : children) deleteRecursively(child);
        Files.deleteIfExists(file.toPath());
    }
}
`;
}
