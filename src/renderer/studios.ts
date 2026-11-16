import type { ProjectState, ProjectType } from "../shared/contracts.js";
import { t } from "./i18n.js";

export type GameStudioType = Extract<ProjectType, "interactive-story">;

export const GAME_STUDIOS = {
  "interactive-story": {
    page: "interactive-story",
    title: t("studio.story.title"),
    placeholder: t("studio.story.placeholder"),
    newLabel: t("studio.story.new"),
  },
} as const;

export function recentStudioProjects(
  projects: readonly ProjectState[],
  type: GameStudioType,
  limit = 4,
): ProjectState[] {
  return projects
    .filter((project) => project.type === type)
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
    .slice(0, limit);
}
