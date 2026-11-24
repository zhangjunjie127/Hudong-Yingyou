import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { ProjectState } from "../../shared/contracts.js";
import { validatePlayableProject } from "../playable-project.js";
import { readPlayableStoryTree } from "../playable-story-tree-store.js";
import {
  playableStoryTreeSections,
  playableStoryTreeScreenplayText,
} from "../../shared/playable-story-tree.js";
import type { AssetLibrary } from "../asset-library.js";
import { writeProjectResources } from "./story-resources.js";

export async function writeTomatoInteractiveDramaHandoff(
  output: string,
  project: ProjectState,
  library: AssetLibrary,
): Promise<void> {
  const checks: Array<{ level: "pass" | "warning" | "blocked"; text: string }> = [];
  let graph: Record<string, unknown> | undefined;
  try {
    const parsed: unknown = JSON.parse(
      await readFile(path.join(project.workspacePath, "graph.json"), "utf8"),
    );
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("graph.json must contain an object.");
    }
    graph = parsed as Record<string, unknown>;
    await writeFile(path.join(output, "graph.json"), `${JSON.stringify(graph, null, 2)}\n`);
    checks.push({ level: "pass", text: "互动剧情图已收集。" });
  } catch {
    checks.push({ level: "blocked", text: "未找到有效的 graph.json；剧情图和交互实现无法交付。" });
  }

  let tree: Awaited<ReturnType<typeof readPlayableStoryTree>>["tree"];
  try {
    tree = (await readPlayableStoryTree(project.workspacePath)).tree;
  } catch (cause) {
    checks.push({
      level: "blocked",
      text: `剧情树无法读取：${cause instanceof Error ? cause.message : String(cause)}`,
    });
  }
  if (tree) {
    const sections = playableStoryTreeSections(tree).filter((section) => !section.sourceRemoved);
    await writeFile(path.join(output, "story-tree.json"), `${JSON.stringify(tree, null, 2)}\n`);
    await writeFile(
      path.join(output, "screenplay.txt"),
      `${playableStoryTreeScreenplayText(tree)}\n`,
    );
    checks.push(
      sections.length
        ? { level: "pass", text: `已整理 ${sections.length} 个场景的剧本与剧情树。` }
        : { level: "blocked", text: "剧情树中没有可交付的场景。" },
    );
    const emptySections = sections.filter((section) => !section.scriptText.trim()).length;
    if (emptySections) {
      checks.push({ level: "warning", text: `${emptySections} 个场景没有剧本文字，请核对是否为有意留空。` });
    }
  } else {
    checks.push({ level: "blocked", text: "项目尚无已保存的剧情树和剧本。" });
  }

  if (graph) {
    const validation = await validatePlayableProject(project.workspacePath, "export");
    if (validation.ok) {
      checks.push({ level: "pass", text: "剧情图结构、场景代码和素材引用通过工具导出检查。" });
    } else {
      checks.push(...validation.issues.map((issue) => ({
        level: "blocked" as const,
        text: `${issue.path}: ${issue.message}`,
      })));
    }
    const nodes = Array.isArray(graph.nodes) ? graph.nodes as Array<Record<string, unknown>> : [];
    const assets = graph.assets && typeof graph.assets === "object"
      ? graph.assets as Record<string, { type?: string }>
      : {};
    const noVideoScenes = nodes.filter((node) =>
      !Array.isArray(node.assets) ||
      !node.assets.some((id) => assets[String(id)]?.type === "video"),
    ).length;
    if (noVideoScenes) {
      checks.push({
        level: "warning",
        text: `${noVideoScenes} 个场景未直接关联视频素材；请确认是否符合该作品的交付形式。`,
      });
    }
    const treeSections = tree ? playableStoryTreeSections(tree).filter((section) => !section.sourceRemoved) : [];
    if (treeSections.length && nodes.length) {
      const nodeIds = new Set(nodes.map((node) => node.id));
      const unlinked = treeSections.filter((section) => !section.canvasNodeId || !nodeIds.has(section.canvasNodeId)).length;
      if (unlinked) {
        checks.push({
          level: "warning",
          text: `${unlinked} 个剧情树场景未关联画布节点，请核对剧本与可玩剧情是否一致。`,
        });
      }
    }
  }

  try {
    await mkdir(path.join(output, "media"), { recursive: true });
    await writeProjectResources(path.join(output, "media"), project.workspacePath, library, "all-assets");
    checks.push({ level: "pass", text: "项目引用的素材及场景界面文件已整理到 media/。" });
  } catch (cause) {
    checks.push({
      level: "blocked",
      text: `素材包未能完整生成：${cause instanceof Error ? cause.message : String(cause)}`,
    });
  }

  checks.push({
    level: "warning",
    text: "番茄互动剧的官方交付格式、必填元数据、素材规格和投稿接口尚未确认；本包不是官方平台上传包。",
  });
  checks.push({
    level: "warning",
    text: "项目当前没有独立的作品简介、题材标签、版权/授权证明或联系人等发布资料字段；请按平台要求另行准备。",
  });
  const report = {
    version: 1,
    target: "番茄互动剧",
    packageKind: "handoff-preparation-only",
    project: { name: project.name },
    counts: {
      scenes: Array.isArray(graph?.nodes) ? graph.nodes.length : 0,
      assets: graph?.assets && typeof graph.assets === "object"
        ? Object.keys(graph.assets).length
        : 0,
      episodes: tree?.chapters.reduce((total, chapter) => total + chapter.episodes.length, 0) ?? 0,
    },
    interactions: {
      choices: tree
        ? playableStoryTreeSections(tree).flatMap((section) => section.beats).filter((beat) => beat.kind === "choice").length
        : 0,
      operations: tree
        ? playableStoryTreeSections(tree).flatMap((section) => section.beats).filter((beat) => beat.kind === "operation").length
        : 0,
    },
    checks,
  };
  await writeFile(path.join(output, "preflight-report.json"), `${JSON.stringify(report, null, 2)}\n`);
  await writeFile(
    path.join(output, "delivery-index.json"),
    `${JSON.stringify(buildDeliveryIndex(tree, graph), null, 2)}\n`,
  );
  await writeFile(
    path.join(output, "README.txt"),
    `${project.name}\n番茄互动剧交付准备包（非官方格式）\n\n` +
      "目录说明：screenplay.txt 为连续剧本；delivery-index.json 按集整理场景、互动出口及跳转目标；story-tree.json 为剧情树；graph.json 为互动场景图；media/ 为项目素材；preflight-report.json 为检查结果。\n\n" +
      "请先联系番茄互动剧平台或合作方确认官方交付规范，再按规范转换和提交。本准备包不代表平台审核通过或可以直接上传。\n",
  );
}

function buildDeliveryIndex(
  tree: Awaited<ReturnType<typeof readPlayableStoryTree>>["tree"],
  graph: Record<string, unknown> | undefined,
) {
  const nodes = Array.isArray(graph?.nodes)
    ? graph.nodes.filter(isRecord)
    : [];
  const assets = isRecord(graph?.assets) ? graph.assets : {};
  const edges = Array.isArray(graph?.edges)
    ? graph.edges.filter(isRecord)
    : [];
  const nodesById = new Map(nodes.map((node) => [String(node.id), node]));
  const linksBySource = new Map<string, string[]>();
  for (const edge of edges) {
    const source = isRecord(edge.source) ? edge.source : undefined;
    if (!source) continue;
    const key = `${String(source.nodeId)}\0${String(source.signal)}`;
    const targets = linksBySource.get(key) ?? [];
    targets.push(String(edge.targetNodeId));
    linksBySource.set(key, targets);
  }
  return {
    version: 1,
    episodes: tree?.chapters.flatMap((chapter) => chapter.episodes.map((episode) => ({
      number: episode.number,
      title: episode.title,
      scenes: episode.sections.filter((section) => !section.sourceRemoved).map((section) => {
        const node = section.canvasNodeId ? nodesById.get(section.canvasNodeId) : undefined;
        const signals = node && Array.isArray(node.signals)
          ? node.signals.filter(isRecord).map((signal) => ({
              label: String(signal.label ?? signal.id ?? ""),
              targets: linksBySource.get(`${String(node.id)}\0${String(signal.id)}`) ?? [],
            }))
          : [];
        const videoAssets = node && Array.isArray(node.assets)
          ? node.assets.filter((id) => {
              const asset = assets[String(id)];
              return isRecord(asset) && asset.type === "video";
            })
          : [];
        return {
          title: section.title,
          objective: section.objective,
          interactionTypes: [...new Set(section.beats
            .filter((beat) => beat.kind === "choice" || beat.kind === "operation")
            .map((beat) => beat.kind))],
          videoAssetIds: videoAssets,
          canvasNodeId: section.canvasNodeId,
          exits: signals,
        };
      }),
    }))) ?? [],
    scenesWithoutStoryTree: nodes
      .filter((node) => !tree || !playableStoryTreeSections(tree).some((section) => section.canvasNodeId === node.id))
      .map((node) => ({ id: node.id, title: node.title })),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
