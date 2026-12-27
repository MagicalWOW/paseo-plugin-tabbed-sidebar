import type { PluginWorkspaceSnapshot } from "@getpaseo/plugin";
import type { TabbedWorkspacesSettings } from "../shared/settings";

export type SortableWorkspace = Pick<
  PluginWorkspaceSnapshot,
  "pinnedAt" | "lastPromptAt" | "createdAt" | "title" | "name"
>;

const NAME_COLLATOR = new Intl.Collator();

export function compareWorkspaces(
  a: SortableWorkspace,
  b: SortableWorkspace,
  sortBy: TabbedWorkspacesSettings["sortWorkspacesBy"],
): number {
  const pinnedDiff = (b.pinnedAt ? 1 : 0) - (a.pinnedAt ? 1 : 0);
  if (pinnedDiff !== 0) return pinnedDiff;

  if (sortBy !== "name") {
    const aTime = a.lastPromptAt ?? a.createdAt ?? "";
    const bTime = b.lastPromptAt ?? b.createdAt ?? "";
    if (aTime !== bTime) return aTime < bTime ? 1 : -1;
  }

  const aName = (a.title?.trim() || a.name).toLowerCase();
  const bName = (b.title?.trim() || b.name).toLowerCase();
  return NAME_COLLATOR.compare(aName, bName);
}
