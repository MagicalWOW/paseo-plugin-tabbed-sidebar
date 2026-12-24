import { UNASSIGNED_TAB_ID, type WorkspaceTab } from "../shared/settings";

export type ProjectRootMenuAction =
  | "new-workspace"
  | "copy-path"
  | "move-to-tab"
  | "move-up"
  | "move-down";

export type ProjectRootMenuEntry =
  | { kind: "separator"; id: string }
  | {
      kind: "item";
      id: ProjectRootMenuAction;
      label: string;
      icon: string;
      trailingIcon?: string;
    };

export interface MoveToTabDestination {
  tabId: string;
  label: string;
  checked: boolean;
  disabled: boolean;
}

export type WorkspaceRootMenuAction =
  | "copy-path"
  | "copy-branch"
  | "rename"
  | "toggle-pin"
  | "labels"
  | "archive"
  | "confirm-archive";

export type WorkspaceRootMenuEntry =
  | { kind: "separator"; id: string }
  | {
      kind: "item";
      id: WorkspaceRootMenuAction;
      label: string;
      icon: string;
      trailingIcon?: string;
      danger?: boolean;
      dangerFilled?: boolean;
      loading?: boolean;
      accessibilityLabel?: string;
    };

export interface WorkspaceArchiveOutcome {
  error?: string | null;
}

export function buildProjectRootMenuItems(input: {
  projectIndex: number;
  projectCount: number;
}): ProjectRootMenuEntry[] {
  const { projectIndex, projectCount } = input;
  const canMoveUp = projectIndex > 0 && projectIndex < projectCount;
  const canMoveDown = projectIndex >= 0 && projectIndex < projectCount - 1;

  const entries: ProjectRootMenuEntry[] = [
    { kind: "item", id: "new-workspace", label: "New workspace", icon: "Plus" },
    { kind: "item", id: "copy-path", label: "Copy path", icon: "Copy" },
    { kind: "separator", id: "tab-actions" },
    {
      kind: "item",
      id: "move-to-tab",
      label: "Move to tab",
      icon: "FolderInput",
      trailingIcon: "ChevronRight",
    },
  ];

  if (canMoveUp) {
    entries.push({ kind: "item", id: "move-up", label: "Move up", icon: "ArrowUp" });
  }
  if (canMoveDown) {
    entries.push({ kind: "item", id: "move-down", label: "Move down", icon: "ArrowDown" });
  }

  return entries;
}

export function buildMoveToTabItems(input: {
  tabs: readonly WorkspaceTab[];
  currentTabId: string;
}): MoveToTabDestination[] {
  const destinations: MoveToTabDestination[] = input.tabs.map((tab) => {
    const isCurrent = input.currentTabId === tab.id;
    return {
      tabId: tab.id,
      label: tab.name,
      checked: isCurrent,
      disabled: isCurrent,
    };
  });

  const isUnassignedCurrent = input.currentTabId === UNASSIGNED_TAB_ID;
  destinations.push({
    tabId: UNASSIGNED_TAB_ID,
    label: "Unassigned",
    checked: isUnassignedCurrent,
    disabled: isUnassignedCurrent,
  });

  return destinations;
}

export function buildWorkspaceRootMenuItems(input: {
  branch: string | null | undefined;
  isPinned: boolean;
  confirmArchive: boolean;
  archiving?: boolean;
}): WorkspaceRootMenuEntry[] {
  const entries: WorkspaceRootMenuEntry[] = [
    { kind: "item", id: "copy-path", label: "Copy path", icon: "Copy" },
  ];

  if (input.branch) {
    entries.push({ kind: "item", id: "copy-branch", label: "Copy branch name", icon: "Copy" });
  }

  entries.push(
    { kind: "item", id: "rename", label: "Rename", icon: "Pencil" },
    {
      kind: "item",
      id: "toggle-pin",
      label: input.isPinned ? "Unpin" : "Pin",
      icon: input.isPinned ? "PinOff" : "Pin",
    },
    {
      kind: "item",
      id: "labels",
      label: "Labels",
      icon: "Tag",
      trailingIcon: "ChevronRight",
    },
    { kind: "separator", id: "archive-section" },
    input.confirmArchive
      ? {
          kind: "item",
          id: "confirm-archive",
          label: input.archiving ? "Archiving…" : "Are you sure?",
          icon: "Archive",
          danger: true,
          dangerFilled: true,
          loading: Boolean(input.archiving),
          accessibilityLabel: "Confirm archive workspace",
        }
      : {
          kind: "item",
          id: "archive",
          label: "Archive",
          icon: "Archive",
        },
  );

  return entries;
}

export function mergeWorkspaceLabels(
  assignedLabels: readonly string[],
  hostGroupKeys: readonly string[],
): string[] {
  const set = new Set<string>(assignedLabels);
  for (const key of hostGroupKeys) {
    if (key) set.add(key);
  }
  return Array.from(set).sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
}

export async function archiveWorkspace(
  archive: () => Promise<WorkspaceArchiveOutcome | undefined>,
): Promise<void> {
  const result = await archive();
  if (result?.error) {
    throw new Error(result.error);
  }
}
