import { UNASSIGNED_TAB_ID, type WorkspaceTab } from "../shared/settings";

export type ProjectRootMenuAction =
  | "new-workspace"
  | "copy-path"
  | "archive-done"
  | "move-to-tab"
  | "move-up"
  | "move-down";

export type WorkspaceRootMenuAction =
  | "copy-path"
  | "copy-branch"
  | "rename"
  | "toggle-pin"
  | "labels"
  | "move-up"
  | "move-down"
  | "archive"
  | "confirm-archive";

export type MenuEntry<ActionId extends string> =
  | { kind: "separator"; id: string }
  | {
      kind: "item";
      id: ActionId;
      label: string;
      icon: string;
      trailingIcon?: string;
      disabled?: boolean;
      danger?: boolean;
      dangerFilled?: boolean;
      loading?: boolean;
      accessibilityLabel?: string;
    };

export type ProjectRootMenuEntry = MenuEntry<ProjectRootMenuAction>;
export type WorkspaceRootMenuEntry = MenuEntry<WorkspaceRootMenuAction>;

const DEFAULT_PROJECT_MENU_LABELS = {
  newWorkspace: "New workspace",
  copyPath: "Copy path",
  archiveDone: "Archive done workspaces",
  archiveDoneWithCount: (count: number) => `Archive done workspaces (${count})`,
  moveToTab: "Move to tab",
  moveUp: "Move up",
  moveDown: "Move down",
};
export type ProjectMenuLabels = typeof DEFAULT_PROJECT_MENU_LABELS;

export interface MoveToTabDestination {
  tabId: string;
  label: string;
  checked: boolean;
  disabled: boolean;
}

const DEFAULT_WORKSPACE_MENU_LABELS = {
  copyPath: "Copy path",
  copyBranch: "Copy branch name",
  rename: "Rename",
  pin: "Pin",
  unpin: "Unpin",
  labels: "Labels",
  moveUp: "Move up",
  moveDown: "Move down",
  archive: "Archive",
  confirmArchive: "Are you sure?",
  confirmArchiveA11y: "Confirm archive workspace",
  archiving: "Archiving…",
};
export type WorkspaceMenuLabels = typeof DEFAULT_WORKSPACE_MENU_LABELS;

export interface WorkspaceArchiveOutcome {
  error?: string | null;
}

function menuItem<ActionId extends string>(
  id: ActionId,
  label: string,
  icon: string,
  extra?: Partial<Omit<Extract<MenuEntry<ActionId>, { kind: "item" }>, "kind" | "id" | "label" | "icon">>,
): MenuEntry<ActionId> {
  return { kind: "item", id, label, icon, ...extra };
}

export function buildProjectRootMenuItems(input: {
  projectIndex: number;
  projectCount: number;
  doneWorkspaceCount?: number;
  labels?: Partial<ProjectMenuLabels>;
}): ProjectRootMenuEntry[] {
  const { projectIndex, projectCount, doneWorkspaceCount = 0 } = input;
  const labels = { ...DEFAULT_PROJECT_MENU_LABELS, ...input.labels };
  const entries: ProjectRootMenuEntry[] = [
    menuItem("new-workspace", labels.newWorkspace, "Plus"),
    menuItem("copy-path", labels.copyPath, "Copy"),
    menuItem(
      "archive-done",
      doneWorkspaceCount > 0 ? labels.archiveDoneWithCount(doneWorkspaceCount) : labels.archiveDone,
      "Archive",
      { disabled: doneWorkspaceCount <= 0 },
    ),
    { kind: "separator", id: "tab-actions" },
    menuItem("move-to-tab", labels.moveToTab, "FolderInput", { trailingIcon: "ChevronRight" }),
  ];
  if (projectIndex > 0 && projectIndex < projectCount) {
    entries.push(menuItem("move-up", labels.moveUp, "ArrowUp"));
  }
  if (projectIndex >= 0 && projectIndex < projectCount - 1) {
    entries.push(menuItem("move-down", labels.moveDown, "ArrowDown"));
  }
  return entries;
}

export function buildMoveToTabItems(input: {
  tabs: readonly WorkspaceTab[];
  currentTabId: string;
  unassignedLabel?: string;
}): MoveToTabDestination[] {
  return [
    ...input.tabs.map((tab) => ({ tabId: tab.id, label: tab.name })),
    { tabId: UNASSIGNED_TAB_ID, label: input.unassignedLabel ?? "Unassigned" },
  ].map(({ tabId, label }) => {
    const isCurrent = input.currentTabId === tabId;
    return { tabId, label, checked: isCurrent, disabled: isCurrent };
  });
}

export function buildWorkspaceRootMenuItems(input: {
  branch: string | null | undefined;
  isPinned: boolean;
  confirmArchive: boolean;
  archiving?: boolean;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
  labels?: Partial<WorkspaceMenuLabels>;
}): WorkspaceRootMenuEntry[] {
  const labels = { ...DEFAULT_WORKSPACE_MENU_LABELS, ...input.labels };
  const entries: WorkspaceRootMenuEntry[] = [menuItem("copy-path", labels.copyPath, "Copy")];
  if (input.branch) entries.push(menuItem("copy-branch", labels.copyBranch, "Copy"));
  entries.push(
    menuItem("rename", labels.rename, "Pencil"),
    menuItem("toggle-pin", input.isPinned ? labels.unpin : labels.pin, input.isPinned ? "PinOff" : "Pin"),
    menuItem("labels", labels.labels, "Tag", { trailingIcon: "ChevronRight" }),
  );

  if (input.canMoveUp || input.canMoveDown) {
    entries.push({ kind: "separator", id: "reorder-section" });
    if (input.canMoveUp) entries.push(menuItem("move-up", labels.moveUp, "ArrowUp"));
    if (input.canMoveDown) entries.push(menuItem("move-down", labels.moveDown, "ArrowDown"));
  }

  entries.push(
    { kind: "separator", id: "archive-section" },
    input.confirmArchive
      ? menuItem("confirm-archive", input.archiving ? labels.archiving : labels.confirmArchive, "Archive", {
          danger: true,
          dangerFilled: true,
          loading: Boolean(input.archiving),
          accessibilityLabel: labels.confirmArchiveA11y,
        })
      : menuItem("archive", labels.archive, "Archive"),
  );
  return entries;
}

export function mergeWorkspaceLabels(
  assignedLabels: readonly string[],
  hostGroupKeys: readonly string[],
): string[] {
  const set = new Set<string>(assignedLabels);
  for (const key of hostGroupKeys) if (key) set.add(key);
  return Array.from(set).sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
}

export async function archiveWorkspace(
  archive: () => Promise<WorkspaceArchiveOutcome | undefined>,
): Promise<void> {
  const result = await archive();
  if (result?.error) throw new Error(result.error);
}
