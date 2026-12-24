import type { PluginWorkspaceSnapshot } from "@getpaseo/plugin";
import type { TabbedWorkspacesSettings } from "../shared/settings";

export type SortableWorkspace = Pick<
  PluginWorkspaceSnapshot,
  "pinnedAt" | "lastPromptAt" | "createdAt" | "title" | "name"
>;

export function compareWorkspaces(
  a: SortableWorkspace,
  b: SortableWorkspace,
  sortBy: TabbedWorkspacesSettings["sortWorkspacesBy"],
): number {
  const aPinned = a.pinnedAt ? 1 : 0;
  const bPinned = b.pinnedAt ? 1 : 0;
  if (aPinned !== bPinned) return bPinned - aPinned;

  if (sortBy === "recent" || sortBy === "custom") {
    const aTime = a.lastPromptAt ?? a.createdAt ?? "";
    const bTime = b.lastPromptAt ?? b.createdAt ?? "";
    if (aTime !== bTime) {
      return bTime.localeCompare(aTime);
    }
  }

  const aName = (a.title?.trim() || a.name).toLowerCase();
  const bName = (b.title?.trim() || b.name).toLowerCase();
  return aName.localeCompare(bName);
}
