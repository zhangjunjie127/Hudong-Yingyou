import { createHash, randomUUID } from "node:crypto";
import { pipeline } from "node:stream/promises";
import { type TenantVideoStore, mediaId } from "./tenant-media.js";
import { createReadStream, createWriteStream } from "node:fs";
import { copyFile, lstat, mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import type { LibraryAsset, LibraryAssetCategory, LibraryAssetOrigin, LibraryAssetPurpose, LibrarySourceFolderCategory, LibrarySourceFolders } from "../shared/contracts.js";
import { LIBRARY_ASSET_CATEGORIES, LIBRARY_SOURCE_FOLDER_CATEGORIES } from "../shared/contracts.js";
import { librarySourceFolderMatchesMediaType } from "../shared/library-source-folders.js";
import { workspaceMediaInfo } from "./workspace.js";
import { readMediaDimensions } from "./media-dimensions.js";

interface StoredLibrary {
  version: 1;
  assets: LibraryAsset[];
  sources: Record<string, string>;
  sourceFolders: LibrarySourceFolders;
}

const scopedBrowserSource = /^browser-folder-v2:([^:]+):([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}):(.+)$/isu;

interface AddAssetOptions {
  prompt?: string;
  model3d?: LibraryAsset["model3d"];
  sourceKey?: string;
  duration?: number;
  origin?: LibraryAssetOrigin;
  purpose?: LibraryAssetPurpose;
  category?: LibrarySourceFolderCategory;
  modifiedAt?: string;
}

export class AssetLibraryError extends Error {
  constructor(message: string, readonly statusCode: number) {
    super(message);
  }
}

export class AssetLibrary {
  readonly #filesDirectory: string;
  readonly #metadataFile: string;
  #state: StoredLibrary = emptyLibrary();
  #mutationChain = Promise.resolve();
  readonly #digests = new WeakMap<LibraryAsset, Promise<string | undefined>>();

  readonly #downloads = new Map<string, Promise<void>>();

  constructor(dataDirectory: string, readonly remote?: TenantVideoStore) {
    const directory = path.join(dataDirectory, "library");
    this.#filesDirectory = path.join(directory, "files");
    this.#metadataFile = path.join(directory, "assets.json");
  }

  async load(): Promise<void> {
    await mkdir(this.#filesDirectory, { recursive: true });
    try {
      const parsed: unknown = JSON.parse(await readFile(this.#metadataFile, "utf8"));
      const parsedLibrary = parseLibrary(parsed);
      if (!parsedLibrary) throw new Error("Invalid Library metadata");
      const assets: LibraryAsset[] = [];
      // Sequential reads keep a large Library from exhausting file handles while older records gain dimensions.
      for (const asset of parsedLibrary.assets) assets.push(await this.#withDimensions(asset));
      const stored = { ...parsedLibrary, assets };
      if (JSON.stringify(stored) !== JSON.stringify(parsed)) await this.#write(stored);
      this.#state = stored;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }

  list(): LibraryAsset[] {
    return [...this.#state.assets].sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  }

  get(id: string): LibraryAsset | undefined {
    return this.#state.assets.find((asset) => asset.id === id);
  }

  async sameVideo(leftId: string, rightId: string): Promise<boolean> {
    const left = this.get(leftId), right = this.get(rightId);
    if (!left || !right || left.mediaType !== "video" || right.mediaType !== "video" ||
      left.size !== right.size || left.name.normalize("NFKC").toLowerCase() !== right.name.normalize("NFKC").toLowerCase()) return false;
    const a = await this.#digest(left);
    return a !== undefined && a === await this.#digest(right);
  }

  /** Only compare same-name, same-size videos when Match videos needs to resolve a tie. */
  async listForVideoMatching(): Promise<Array<LibraryAsset & { videoContentSha256?: string }>> {
    const assets = this.list();
    const names = new Map<string, number>();
    const key = (asset: LibraryAsset) => JSON.stringify([asset.name.normalize("NFKC").toLowerCase(), asset.size]);
    for (const asset of assets) {
      if (asset.mediaType === "video" && asset.purpose !== "reference") names.set(key(asset), (names.get(key(asset)) ?? 0) + 1);
    }
    const result: Array<LibraryAsset & { videoContentSha256?: string }> = [];
    for (const asset of assets) {
      if (asset.mediaType !== "video" || asset.purpose === "reference" || (names.get(key(asset)) ?? 0) < 2) {
        result.push(asset);
        continue;
      }
      const videoContentSha256 = await this.#digest(asset);
      result.push(videoContentSha256 ? { ...asset, videoContentSha256 } : asset);
    }
    return result;
  }

  async add(
    fileName: string,
    contents: Uint8Array,
    options: AddAssetOptions = {},
  ): Promise<LibraryAsset> {
    return this.#mutate(async () => {
      const existing = this.#existing(options.sourceKey);
      if (existing) return existing;
      const media = workspaceMediaInfo(fileName);
      if (!media) throw new AssetLibraryError("File is not a supported media asset", 400);
      const identical = await this.#identicalAsset(fileName, contents.byteLength, media.mediaType, async () =>
        createHash("sha256").update(contents).digest("hex"));
      if (identical) return await this.#reuse(identical, options);
      const id = randomUUID();
      const destination = this.#contentPath(id, fileName);
      const temporary = `${destination}.${randomUUID()}.tmp`;
      try {
        await writeFile(temporary, contents, { flag: "wx" });
        await rename(temporary, destination);
        return await this.#record(id, fileName, contents.byteLength, media, options);
      } catch (error) {
        if (!existing) await rm(destination, { force: true });
        throw error;
      } finally {
        await rm(temporary, { force: true });
      }
    });
  }

  async syncSourceFile(
    fileName: string,
    contents: Uint8Array,
    options: AddAssetOptions & { sourceKey: string; modifiedAt: string },
  ): Promise<LibraryAsset> {
    return this.#mutate(async () => {
      const media = workspaceMediaInfo(fileName);
      if (!media) throw new AssetLibraryError("File is not a supported media asset", 400);
      if (
        options.category &&
        !librarySourceFolderMatchesMediaType(options.category, media.mediaType)
      ) throw new AssetLibraryError("File does not match its Library folder category", 400);
      const assetCategory = assetCategoryForSourceFolder(options.category);

      const existing = this.#existing(options.sourceKey);
      if (options.sourceKey.startsWith("browser-folder-v2:")) {
        const scope = scopedBrowserSource.exec(options.sourceKey);
        if (!scope || scope[1] !== options.category) throw new AssetLibraryError("Invalid browser folder source key", 400);
        const legacyKey = `browser-folder:${scope[1]}:${scope[3]}`;
        const legacy = !existing && this.#existing(legacyKey);
        if (legacy && legacy.size === contents.byteLength && legacy.modifiedAt === options.modifiedAt &&
          legacy.name === path.basename(fileName) && await this.#digest(legacy) === createHash("sha256").update(contents).digest("hex")) {
          const sources = { ...this.#state.sources, [options.sourceKey]: legacy.id };
          delete sources[legacyKey];
          const next = { ...this.#state, sources };
          await this.#write(next);
          this.#state = next;
          return legacy;
        }
      }
      if (
        existing?.size === contents.byteLength &&
        existing.modifiedAt === options.modifiedAt &&
        existing.category === assetCategory
      ) return existing;

      const id = existing?.id ?? randomUUID();
      const destination = this.#contentPath(id, fileName);
      const temporary = `${destination}.${randomUUID()}.tmp`;
      try {
        await writeFile(temporary, contents, { flag: "wx" });
        await rename(temporary, destination);
        if (!existing)
          return await this.#record(id, fileName, contents.byteLength, media, {
            ...options,
            category: assetCategory,
          });

        const updated = await this.#withDimensions({
          ...existing,
          name: path.basename(fileName),
          size: contents.byteLength,
          ...media,
          category: assetCategory,
          modifiedAt: options.modifiedAt,
          origin: options.origin ?? "local",
          width: undefined,
          height: undefined,
        });
        const state = {
          ...this.#state,
          assets: this.#state.assets.map((asset) => asset.id === id ? updated : asset),
        };
        await this.#write(state);
        this.#state = state;
        if (this.#contentPath(id, existing.name) !== destination)
          await rm(this.#contentPath(id, existing.name), { force: true });
        return updated;
      } catch (error) {
        if (!existing) await rm(destination, { force: true });
        throw error;
      } finally {
        await rm(temporary, { force: true });
      }
    });
  }

  async addFile(
    fileName: string,
    sourcePath: string,
    options: AddAssetOptions = {},
    consumeStagedUpload = false,
  ): Promise<LibraryAsset> {
    return this.#mutate(async () => {
      const media = workspaceMediaInfo(fileName);
      if (!media) throw new AssetLibraryError("File is not a supported media asset", 400);
      if (
        options.category &&
        !librarySourceFolderMatchesMediaType(options.category, media.mediaType)
      ) throw new AssetLibraryError("File does not match its Library folder category", 400);
      const assetCategory = assetCategoryForSourceFolder(options.category);
      const source = await stat(sourcePath);
      if (!source.isFile()) throw new AssetLibraryError("Asset source is not a file", 400);
      const modifiedAt = source.mtime.toISOString();
      const existing = this.#existing(options.sourceKey);
      if (!options.category && existing) return existing;
      if (
        existing &&
        existing.size === source.size &&
        existing.modifiedAt === modifiedAt &&
        existing.category === assetCategory
      ) return existing;
      if (!existing) {
        const identical = await this.#identicalAsset(fileName, source.size, media.mediaType, async () => {
          const hash = createHash("sha256");
          for await (const bytes of createReadStream(sourcePath)) hash.update(bytes);
          return hash.digest("hex");
        });
        if (identical) return await this.#reuse(identical, options);
      }
      const id = existing?.id ?? randomUUID();
      const destination = this.#contentPath(id, fileName);
      const temporary = `${destination}.${randomUUID()}.tmp`;
      let movedUpload = false;
      try {
        if (consumeStagedUpload) {
          // Same filesystem: install the assembled file without copying the whole video.
          await rename(sourcePath, destination);
          movedUpload = true;
        } else {
          await copyFile(sourcePath, temporary);
          await rename(temporary, destination);
        }
        if (!existing)
          return await this.#record(id, fileName, source.size, media, {
            ...options,
            category: assetCategory,
            modifiedAt,
          });
        const updated = await this.#withDimensions({
          ...existing,
          name: path.basename(fileName),
          size: source.size,
          ...media,
          category: assetCategory,
          modifiedAt,
          width: undefined,
          height: undefined,
        });
        const state = {
          ...this.#state,
          assets: this.#state.assets.map((asset) => asset.id === id ? updated : asset),
        };
        await this.#write(state);
        this.#state = state;
        return updated;
      } catch (error) {
        if (movedUpload) await rename(destination, sourcePath);
        else if (!existing) await rm(destination, { force: true });
        throw error;
      } finally {
        await rm(temporary, { force: true });
      }
    });
  }

  sourceFolders(): LibrarySourceFolders {
    return { ...this.#state.sourceFolders };
  }

  async setSourceFolder(
    category: LibrarySourceFolderCategory,
    directory: string | undefined,
  ): Promise<LibrarySourceFolders> {
    if (directory) {
      if (!path.isAbsolute(directory) || directory.length > 4_000)
        throw new AssetLibraryError("Select a valid local folder", 400);
      const info = await stat(directory);
      if (!info.isDirectory())
        throw new AssetLibraryError("Selected path is not a folder", 400);
    }
    await this.#mutate(async () => {
      const sourceFolders = { ...this.#state.sourceFolders };
      if (directory) sourceFolders[category] = path.resolve(directory);
      else delete sourceFolders[category];
      const state = { ...this.#state, sourceFolders };
      await this.#write(state);
      this.#state = state;
    });
    return this.sourceFolders();
  }

  async syncSourceFolders(
    shouldRetainAsset?: (assetId: string) => Promise<boolean>,
  ): Promise<void> {
    for (const [category, directory] of Object.entries(this.#state.sourceFolders) as [
      LibrarySourceFolderCategory,
      string,
    ][]) {
      const seenSourceKeys: string[] = [];
      for (const sourcePath of await filesInDirectory(directory)) {
        const fileName = path.basename(sourcePath);
        const media = workspaceMediaInfo(fileName);
        if (!media || !librarySourceFolderMatchesMediaType(category, media.mediaType)) continue;
        const sourceKey = `local-folder:${category}:${sourcePath}`;
        seenSourceKeys.push(sourceKey);
        await this.addFile(fileName, sourcePath, {
          category,
          origin: "local",
          sourceKey,
        });
      }
      await this.reconcileSourceFiles(category, "local-folder", seenSourceKeys, shouldRetainAsset);
    }
  }

  browserSourcePaths(category: LibrarySourceFolderCategory): string[] {
    const legacy = `browser-folder:${category}:`;
    return [...new Set(Object.keys(this.#state.sources).flatMap((key) => {
      if (key.startsWith(legacy)) return [key.slice(legacy.length)];
      const scope = scopedBrowserSource.exec(key);
      if (scope?.[1] === category) return [scope[3]!];
      return [];
    }))];
  }

  async reconcileSourceFiles(
    category: LibrarySourceFolderCategory,
    source: "local-folder" | "browser-folder",
    seenSourceKeys: readonly string[],
    shouldRetainAsset?: (assetId: string) => Promise<boolean>,
    browserFolderId?: string,
  ): Promise<void> {
    if (browserFolderId !== undefined && (source !== "browser-folder" || !/^[0-9a-f-]{36}$/i.test(browserFolderId)))
      throw new AssetLibraryError("Invalid browser folder ID", 400);
    // Keep legacy scans separate: an old browser may still reconcile the entire legacy category.
    const prefix = browserFolderId ? `browser-folder-v2:${category}:${browserFolderId}:` : `${source}:${category}:`;
    if (seenSourceKeys.some((sourceKey) => !sourceKey.startsWith(prefix) || sourceKey.length > 4_000))
      throw new AssetLibraryError("Invalid Library source key", 400);
    const seen = new Set(seenSourceKeys);
    await this.#mutate(async () => {
      const stale = Object.entries(this.#state.sources)
        .filter(([sourceKey]) => sourceKey.startsWith(prefix) && !seen.has(sourceKey));
      if (!stale.length) return;

      const staleIds = new Set(stale.map(([, id]) => id));
      const sources = Object.fromEntries(
        Object.entries(this.#state.sources).filter(([sourceKey]) => !sourceKey.startsWith(prefix) || seen.has(sourceKey)),
      );
      const retainedIds = new Set(Object.values(sources));
      const staleAssetIds = [...new Set(stale.map(([, id]) => id))]
        .filter((id) => !retainedIds.has(id));
      const protectedIds = new Set(
        shouldRetainAsset
          ? (await Promise.all(staleAssetIds.map(async (id) => (await shouldRetainAsset(id)) ? id : undefined)))
            .filter((id): id is string => id !== undefined)
          : [],
      );
      const removedAssets = this.#state.assets.filter((asset) =>
        staleIds.has(asset.id) &&
        !retainedIds.has(asset.id) &&
        !protectedIds.has(asset.id) &&
        asset.origin === "local" &&
        assetMatchesSourceFolder(asset, category),
      );
      const removedIds = new Set(removedAssets.map((asset) => asset.id));
      const state = {
        ...this.#state,
        assets: this.#state.assets.filter((asset) => !removedIds.has(asset.id)),
        sources,
      };
      await this.#write(state);
      this.#state = state;
      await Promise.all(removedAssets.map((asset) => rm(this.#contentPath(asset.id, asset.name), { force: true })));
    });
  }

  async addRemoteVideo(id: string, name: string, size: number, duration?: number): Promise<LibraryAsset> {
    return this.#mutate(async () => {
      const media = workspaceMediaInfo(name);
      if (!this.remote || !mediaId.test(id) || !media || media.mediaType !== "video") throw new AssetLibraryError("Invalid remote video.", 400);
      const existing = this.get(id);
      if (existing) {
        if (existing.storage !== "oss" || existing.size !== size) throw new AssetLibraryError("Conflicting media ID.", 409);
        return existing;
      }
      const identical = await this.#identicalAsset(name, size, "video", async () => {
        const hash = createHash("sha256");
        for await (const bytes of await this.remote!.read(id)) hash.update(bytes);
        return hash.digest("hex");
      });
      if (identical) return this.#reuse(identical, { origin: "uploaded" });
      const asset: LibraryAsset = { id, name, ...media, size, duration, storage: "oss", createdAt: new Date().toISOString(), saved: true, origin: "uploaded", purpose: "asset" };
      const state = { ...this.#state, assets: [...this.#state.assets, asset] };
      await this.#write(state);
      this.#state = state;
      return asset;
    });
  }

  /** Server-only consumers (exports, imports) need a path. Browser playback never populates this cache. */
  async #materialize(asset: LibraryAsset, destination: string): Promise<void> {
    if (!this.remote) throw new AssetLibraryError("Remote media storage is unavailable.", 503);
    const temporary = destination + "." + randomUUID() + ".tmp";
    try {
      await pipeline(await this.remote.read(asset.id), createWriteStream(temporary, { flags: "wx", mode: 0o600 }));
      if ((await stat(temporary)).size !== asset.size || !this.get(asset.id)) throw new AssetLibraryError("Remote video is incomplete or was deleted.", 409);
      await rename(temporary, destination);
    } finally { await rm(temporary, { force: true }); }
  }

  async content(id: string): Promise<{ asset: LibraryAsset; absolutePath: string }> {
    const asset = this.get(id);
    if (!asset) throw new AssetLibraryError("Library asset not found", 404);
    const absolutePath = this.#contentPath(asset.id, asset.name);
    try {
      if (!(await lstat(absolutePath)).isFile()) throw new AssetLibraryError("Library asset content not found", 404);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      if (asset.storage !== "oss") throw new AssetLibraryError("Library asset content not found", 404);
      let work = this.#downloads.get(id);
      if (!work) {
        work = this.#materialize(asset, absolutePath).finally(() => this.#downloads.delete(id));
        this.#downloads.set(id, work);
      }
      await work;
    }
    return { asset, absolutePath };
  }

  async rename(id: string, name: string): Promise<LibraryAsset> {
    return this.#mutate(async () => {
      const asset = this.get(id);
      if (!asset) throw new AssetLibraryError("Library asset not found", 404);
      const trimmed = name.trim();
      const extension = path.extname(asset.name);
      if (!trimmed || /[\\/]/.test(trimmed)) throw new AssetLibraryError("Invalid asset name", 400);
      const updated = { ...asset, name: `${trimmed}${extension}` };
      const state = { ...this.#state, assets: this.#state.assets.map((candidate) => candidate.id === id ? updated : candidate) };
      await this.#write(state);
      this.#state = state;
      return updated;
    });
  }

  async save(id: string): Promise<LibraryAsset> {
    return this.#mutate(async () => {
      const asset = this.get(id);
      if (!asset) throw new AssetLibraryError("Library asset not found", 404);
      if (asset.purpose === "asset" && asset.saved) return asset;
      const updated = { ...asset, purpose: "asset" as const, saved: true };
      const state = { ...this.#state, assets: this.#state.assets.map((candidate) => candidate.id === id ? updated : candidate) };
      await this.#write(state);
      this.#state = state;
      return updated;
    });
  }

  async delete(id: string): Promise<void> {
    await this.#mutate(async () => {
      const asset = this.get(id);
      if (!asset) throw new AssetLibraryError("Library asset not found", 404);
      if (asset.storage === "oss") {
        if (!this.remote) throw new AssetLibraryError("Remote media storage is unavailable.", 503);
        await this.remote.remove(id);
        await this.#downloads.get(id)?.catch(() => {});
      }
      const sources = Object.fromEntries(Object.entries(this.#state.sources).filter(([, assetId]) => assetId !== id));
      const state = { ...this.#state, assets: this.#state.assets.filter((candidate) => candidate.id !== id), sources };
      await this.#write(state);
      this.#state = state;
      await rm(this.#contentPath(asset.id, asset.name), { force: true });
    });
  }

  /** Reuse identical content instead of listing the same file twice under two sources. */
  async #identicalAsset(
    fileName: string,
    size: number,
    mediaType: LibraryAsset["mediaType"],
    digest: () => Promise<string | undefined>,
  ): Promise<LibraryAsset | undefined> {
    const name = path.basename(fileName);
    const candidates = this.#state.assets.filter((asset) =>
      asset.size === size &&
      asset.mediaType === mediaType &&
      asset.name === name);
    if (!candidates.length) return undefined;
    const target = await digest();
    if (!target) return undefined;
    for (const candidate of candidates) {
      if (await this.#digest(candidate) === target) return candidate;
    }
    return undefined;
  }

  async #reuse(asset: LibraryAsset, options: AddAssetOptions): Promise<LibraryAsset> {
    const origin = options.origin ?? originFromSource(options.sourceKey);
    const promoted = origin && origin !== "local" && asset.origin === "local"
      ? { ...asset, origin, saved: true }
      : asset;
    const sources = options.sourceKey ? { ...this.#state.sources, [options.sourceKey]: asset.id } : this.#state.sources;
    if (promoted === asset && options.sourceKey === undefined) return asset;
    const state = {
      ...this.#state,
      assets: promoted === asset ? this.#state.assets : this.#state.assets.map((candidate) => candidate.id === asset.id ? promoted : candidate),
      sources,
    };
    await this.#write(state);
    this.#state = state;
    return promoted;
  }

  #existing(sourceKey?: string): LibraryAsset | undefined {
    const id = sourceKey ? this.#state.sources[sourceKey] : undefined;
    return id ? this.get(id) : undefined;
  }

  #digest(asset: LibraryAsset): Promise<string | undefined> {
    // Writes replace the metadata object, so a changed file gets a new cache entry.
    let digest = this.#digests.get(asset);
    if (!digest) {
      digest = (async () => {
        const hash = createHash("sha256");
        for await (const bytes of createReadStream((await this.content(asset.id)).absolutePath)) hash.update(bytes);
        return hash.digest("hex");
      })().catch(() => { this.#digests.delete(asset); return undefined; });
      this.#digests.set(asset, digest);
    }
    return digest;
  }

  async #record(
    id: string,
    fileName: string,
    size: number,
    media: { mediaType: LibraryAsset["mediaType"]; contentType: string },
    options: AddAssetOptions,
  ): Promise<LibraryAsset> {
    const origin = options.origin ?? originFromSource(options.sourceKey);
    const category = assetCategoryForSourceFolder(options.category);
    const asset: LibraryAsset = await this.#withDimensions({
      id,
      name: path.basename(fileName),
      size,
      ...media,
      createdAt: new Date().toISOString(),
      origin,
      purpose: options.purpose ?? "asset",
      saved: origin !== "workspace",
      ...(category ? { category } : {}),
      ...(options.modifiedAt ? { modifiedAt: options.modifiedAt } : {}),
      ...(options.model3d ? { model3d: options.model3d } : {}),
      ...(options.duration !== undefined ? { duration: options.duration } : {}),
      ...(options.prompt?.trim() ? { prompt: options.prompt.trim() } : {}),
    });
    const state = {
      ...this.#state,
      assets: [...this.#state.assets, asset],
      sources: options.sourceKey ? { ...this.#state.sources, [options.sourceKey]: id } : this.#state.sources,
    };
    await this.#write(state);
    this.#state = state;
    return asset;
  }

  async #withDimensions(asset: LibraryAsset): Promise<LibraryAsset> {
    if (asset.storage === "oss" || asset.width !== undefined || (asset.mediaType !== "image" && asset.mediaType !== "video")) return asset;
    const dimensions = await readMediaDimensions(this.#contentPath(asset.id, asset.name));
    return dimensions ? { ...asset, ...dimensions } : asset;
  }

  #contentPath(id: string, fileName: string): string {
    return path.join(this.#filesDirectory, `${id}${path.extname(fileName).toLowerCase()}`);
  }

  async #mutate<T>(operation: () => Promise<T>): Promise<T> {
    const mutation = this.#mutationChain.catch(() => undefined).then(operation);
    this.#mutationChain = mutation.then(() => undefined, () => undefined);
    return mutation;
  }

  async #write(state: StoredLibrary): Promise<void> {
    const temporary = `${this.#metadataFile}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporary, `${JSON.stringify(state, null, 2)}\n`, { flag: "wx" });
      await rename(temporary, this.#metadataFile);
    } finally {
      await rm(temporary, { force: true });
    }
  }
}

function emptyLibrary(): StoredLibrary {
  return { version: 1, assets: [], sources: {}, sourceFolders: {} };
}

function parseLibrary(value: unknown): StoredLibrary | undefined {
  if (!value || typeof value !== "object") return undefined;
  const stored = value as Partial<StoredLibrary>;
  if (stored.version !== 1 || !Array.isArray(stored.assets) || !stored.sources || typeof stored.sources !== "object" || Array.isArray(stored.sources)) return undefined;
  const ids = new Set<string>();
  if (!stored.assets.every((asset) => isLibraryAsset(asset) && !ids.has(asset.id) && Boolean(ids.add(asset.id)))) return undefined;
  if (!Object.entries(stored.sources).every(([source, id]) => Boolean(source) && typeof id === "string" && ids.has(id))) return undefined;
  const sources = new Map<string, string[]>();
  for (const [source, id] of Object.entries(stored.sources)) {
    const keys = sources.get(id) ?? [];
    keys.push(source);
    sources.set(id, keys);
  }
  const storedSourceFolders = stored.sourceFolders && typeof stored.sourceFolders === "object" && !Array.isArray(stored.sourceFolders)
    ? stored.sourceFolders
    : {};
  if (!Object.entries(storedSourceFolders).every(([category, directory]) =>
    LIBRARY_SOURCE_FOLDER_CATEGORIES.includes(category as LibrarySourceFolderCategory) &&
    typeof directory === "string" &&
    path.isAbsolute(directory)
  )) return undefined;
  const sourceFolders = storedSourceFolders as LibrarySourceFolders;
  return {
    ...(stored as StoredLibrary),
    sourceFolders,
    assets: stored.assets.map((asset) => {
      const keys = sources.get(asset.id) ?? [];
      const inferred = keys.map(originFromSource);
      const known = inferred.find((origin) => origin === "generated") ?? inferred.find((origin) => origin !== "unknown");
      // Legacy source-less records were created by the upload endpoints.
      const origin = asset.origin && asset.origin !== "unknown" ? asset.origin : known ?? asset.origin ?? (keys.length ? "unknown" : "uploaded");
      return {
        ...asset,
        origin,
        purpose: asset.purpose ?? (keys.some((key) => key.startsWith("conversation-image:")) ? "reference" : "asset"),
        saved: asset.saved ?? origin !== "workspace",
      };
    }),
  };
}

function originFromSource(source?: string): LibraryAssetOrigin {
  if (source?.startsWith("tool:")) return "generated";
  if (source?.startsWith("conversation-image:")) return "uploaded";
  if (source?.startsWith("builtin:")) return "builtin";
  if (source?.startsWith("local-folder:")) return "local";
  if (source?.startsWith("project:") || source?.startsWith("canvas:")) return "workspace";
  return "unknown";
}

function isLibraryAsset(value: unknown): value is LibraryAsset {
  if (!value || typeof value !== "object") return false;
  const asset = value as Partial<LibraryAsset>;
  return typeof asset.id === "string" && Boolean(asset.id) && typeof asset.name === "string" && Boolean(asset.name) &&
    (asset.storage === undefined || asset.storage === "oss" && asset.mediaType === "video" && mediaId.test(asset.id)) &&
    typeof asset.size === "number" && asset.size >= 0 &&
    (asset.mediaType === "image" || asset.mediaType === "video" || asset.mediaType === "audio" || asset.mediaType === "model") &&
    typeof asset.contentType === "string" && typeof asset.createdAt === "string" && Number.isFinite(Date.parse(asset.createdAt)) &&
    (asset.duration === undefined || typeof asset.duration === "number" && Number.isFinite(asset.duration) && asset.duration >= 0) &&
    [asset.width, asset.height].every((value) => value === undefined || Number.isInteger(value) && value > 0) &&
    (asset.prompt === undefined || typeof asset.prompt === "string") &&
    (asset.origin === undefined || ["generated", "uploaded", "workspace", "builtin", "local", "unknown"].includes(asset.origin)) &&
    (asset.purpose === undefined || asset.purpose === "asset" || asset.purpose === "reference") &&
    (asset.saved === undefined || typeof asset.saved === "boolean") &&
    (asset.category === undefined || LIBRARY_ASSET_CATEGORIES.includes(asset.category)) &&
    (asset.modifiedAt === undefined || typeof asset.modifiedAt === "string" && Number.isFinite(Date.parse(asset.modifiedAt)));
}

function assetCategoryForSourceFolder(
  category: LibrarySourceFolderCategory | undefined,
): LibraryAssetCategory | undefined {
  return category === "audio" || category === "model" ? undefined : category;
}

function assetMatchesSourceFolder(
  asset: LibraryAsset,
  category: LibrarySourceFolderCategory,
): boolean {
  return category === "audio" || category === "model"
    ? asset.mediaType === category
    : asset.category === category;
}

async function filesInDirectory(directory: string): Promise<string[]> {
  const files: string[] = [];
  const pending = [directory];
  while (pending.length) {
    const current = pending.pop()!;
    const entries = await readdir(current, { withFileTypes: true });
    for (const entry of entries) {
      const absolutePath = path.join(current, entry.name);
      if (entry.isDirectory()) pending.push(absolutePath);
      else if (entry.isFile()) files.push(absolutePath);
    }
  }
  return files;
}
