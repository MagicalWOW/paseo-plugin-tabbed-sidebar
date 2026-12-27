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

export interface ProjectMenuLabels {
  newWorkspace: string;
  copyPath: string;
  archiveDone: string;
  archiveDoneWithCount: (count: number) => string;
  moveToTab: string;
  moveUp: string;
  moveDown: string;
}

const DEFAULT_PROJECT_MENU_LABELS: ProjectMenuLabels = {
  newWorkspace: "New workspace",
  copyPath: "Copy path",
  archiveDone: "Archive done workspaces",
  archiveDoneWithCount: (count) => `Archive done workspaces (${count})`,
  moveToTab: "Move to tab",
  moveUp: "Move up",
  moveDown: "Move down",
};

export interface MoveToTabDestination {
  tabId: string;
  label: string;
  checked: boolean;
  disabled: boolean;
}

export interface WorkspaceMenuLabels {
  copyPath: string;
  copyBranch: string;
  rename: string;
  pin: string;
  unpin: string;
  labels: string;
  moveUp: string;
  moveDown: string;
  archive: string;
  confirmArchive: string;
  confirmArchiveA11y: string;
  archiving: string;
}

const DEFAULT_WORKSPACE_MENU_LABELS: WorkspaceMenuLabels = {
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

export interface WorkspaceArchiveOutcome {
  error?: string | null;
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
    { kind: "item", id: "new-workspace", label: labels.newWorkspace, icon: "Plus" },
    { kind: "item", id: "copy-path", label: labels.copyPath, icon: "Copy" },
    {
      kind: "item",
      id: "archive-done",
      label:
        doneWorkspaceCount > 0 ? labels.archiveDoneWithCount(doneWorkspaceCount) : labels.archiveDone,
      icon: "Archive",
      disabled: doneWorkspaceCount <= 0,
    },
    { kind: "separator", id: "tab-actions" },
    {
      kind: "item",
      id: "move-to-tab",
      label: labels.moveToTab,
      icon: "FolderInput",
      trailingIcon: "ChevronRight",
    },
  ];
  if (projectIndex > 0 && projectIndex < projectCount) {
    entries.push({ kind: "item", id: "move-up", label: labels.moveUp, icon: "ArrowUp" });
  }
  if (projectIndex >= 0 && projectIndex < projectCount - 1) {
    entries.push({ kind: "item", id: "move-down", label: labels.moveDown, icon: "ArrowDown" });
  }
  return entries;
}

export function buildMoveToTabItems(input: {
  tabs: readonly WorkspaceTab[];
  currentTabId: string;
  unassignedLabel?: string;
}): MoveToTabDestination[] {
  const items = [
    ...input.tabs.map((tab) => ({ tabId: tab.id, label: tab.name })),
    { tabId: UNASSIGNED_TAB_ID, label: input.unassignedLabel ?? "Unassigned" },
  ];
  return items.map(({ tabId, label }) => {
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
  const entries: WorkspaceRootMenuEntry[] = [
    { kind: "item", id: "copy-path", label: labels.copyPath, icon: "Copy" },
  ];
  if (input.branch) {
    entries.push({ kind: "item", id: "copy-branch", label: labels.copyBranch, icon: "Copy" });
  }
  entries.push(
    { kind: "item", id: "rename", label: labels.rename, icon: "Pencil" },
    {
      kind: "item",
      id: "toggle-pin",
      label: input.isPinned ? labels.unpin : labels.pin,
      icon: input.isPinned ? "PinOff" : "Pin",
    },
    { kind: "item", id: "labels", label: labels.labels, icon: "Tag", trailingIcon: "ChevronRight" },
  );

  if (input.canMoveUp || input.canMoveDown) {
    entries.push({ kind: "separator", id: "reorder-section" });
    if (input.canMoveUp) {
      entries.push({ kind: "item", id: "move-up", label: labels.moveUp, icon: "ArrowUp" });
    }
    if (input.canMoveDown) {
      entries.push({ kind: "item", id: "move-down", label: labels.moveDown, icon: "ArrowDown" });
    }
  }

  entries.push(
    { kind: "separator", id: "archive-section" },
    input.confirmArchive
      ? {
          kind: "item",
          id: "confirm-archive",
          label: input.archiving ? labels.archiving : labels.confirmArchive,
          icon: "Archive",
          danger: true,
          dangerFilled: true,
          loading: Boolean(input.archiving),
          accessibilityLabel: labels.confirmArchiveA11y,
        }
      : { kind: "item", id: "archive", label: labels.archive, icon: "Archive" },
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
