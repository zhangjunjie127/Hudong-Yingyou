import { playableBackdrop, playableBackdropAsset } from "../shared/playable-backdrop.js";
import { PLAYABLE_MOTION_ATTRIBUTES } from "../shared/playable-motion.js";
import { playableBrowserAssetSource, type PlayableAssetDefinition } from "../shared/playable-nodes.js";

function browserCover(asset?: PlayableAssetDefinition) {
  return asset?.browserPreviewAssetId ? { ...asset, source: playableBrowserAssetSource(asset) } : asset;
}

/** Chooses a Scene's backdrop without mistaking button artwork for that backdrop. */
export function playableNodeCoverAsset(
  html: string | undefined,
  nodeAssetIds: readonly string[],
  assets: Readonly<Record<string, PlayableAssetDefinition>>,
): PlayableAssetDefinition | undefined {
  // An old or missing compilation cannot tell us which assets belong to controls.
  if (!html?.trim()) return undefined;
  const backdrop = playableBackdropAsset(html);
  if (backdrop) {
    const asset = assets[backdrop.assetId];
    return asset?.type === backdrop.type ? browserCover(asset) : undefined;
  }

  // An explicitly empty background slot means the scene has no background;
  // retained Library assets must not become its cover after a button reset.
  if (playableBackdrop(html) === "missing") return undefined;

  const document = new DOMParser().parseFromString(html, "text/html");
  const controlAssets = new Set<string>();
  for (const attribute of [
    PLAYABLE_MOTION_ATTRIBUTES.asset,
    PLAYABLE_MOTION_ATTRIBUTES.pressedAsset,
    PLAYABLE_MOTION_ATTRIBUTES.ringAsset,
    PLAYABLE_MOTION_ATTRIBUTES.barAsset,
    PLAYABLE_MOTION_ATTRIBUTES.swipeAsset,
    PLAYABLE_MOTION_ATTRIBUTES.swipeThumbAsset,
  ]) {
    for (const element of document.querySelectorAll(`[${attribute}]`)) {
      const id = element.getAttribute(attribute)?.trim();
      if (id) controlAssets.add(id);
    }
  }
  for (const element of document.querySelectorAll(
    'button[data-putenggame-asset], button [data-putenggame-asset], [role="button"][data-putenggame-asset], [role="button"] [data-putenggame-asset]',
  )) {
    const id = element.getAttribute("data-putenggame-asset")?.trim();
    if (id) controlAssets.add(id);
  }
  const id = nodeAssetIds.find((candidate) => {
    const type = assets[candidate]?.type;
    return !controlAssets.has(candidate) && (type === "image" || type === "video");
  });
  return id ? browserCover(assets[id]) : undefined;
}
