import type { PluginTheme } from "@getpaseo/plugin";
import type { TabColorKey, TabbedWorkspacesSettings } from "../shared/settings";

export const TAB_COLOR_HEX: Readonly<Record<TabColorKey, string>> = {
  blue: "#3b82f6",
  teal: "#14b8a6",
  green: "#22c55e",
  amber: "#eab308",
  orange: "#f97316",
  red: "#ef4444",
  pink: "#ec4899",
  purple: "#a855f7",
};

export function resolveTabColorHex(color: TabColorKey | undefined): string | null {
  return color ? (TAB_COLOR_HEX[color] ?? null) : null;
}

export function withHexAlpha(hex: string, alphaHex: string): string {
  return /^#[0-9a-fA-F]{6}$/.test(hex) ? `${hex}${alphaHex}` : hex;
}

export interface SidebarTypography {
  readonly xs: number;
  readonly xsLineHeight: number;
  readonly sm: number;
  readonly smLineHeight: number;
  readonly tab: number;
  readonly tabLineHeight: number;
  readonly base: number;
  readonly baseLineHeight: number;
  readonly lg: number;
  readonly lgLineHeight: number;
}

export interface SidebarDensityMetrics {
  readonly rowMinHeight: number;
  readonly rowPaddingVertical: number;
  readonly projectPaddingVertical: number;
  readonly projectBlockPaddingBottom: number;
  readonly bodyGap: number;
  readonly headerMinHeight: number;
  readonly menuButtonWidth: number;
  readonly menuButtonHeight: number;
  readonly iconSize: number;
  readonly smallIconSize: number;
  readonly projectIconSize: number;
  readonly tabHeight: number;
}

export function computeSidebarTypography(theme: PluginTheme): SidebarTypography {
  const base = theme.fontSize?.base ?? 14;
  const sm = theme.fontSize?.sm ?? Math.max(11, Math.round(base * 0.86));
  const xs = Math.max(10, sm - 1);
  const tab = Math.max(11, Math.round((base + sm) / 2));
  const lg = theme.fontSize?.lg ?? Math.round(base * 1.14);

  return {
    xs,
    xsLineHeight: Math.round(xs * 1.3),
    sm,
    smLineHeight: Math.round(sm * 1.35),
    tab,
    tabLineHeight: Math.round(tab * 1.38),
    base,
    baseLineHeight: Math.round(base * 1.43),
    lg,
    lgLineHeight: Math.round(lg * 1.35),
  };
}

export function computeSidebarDensityMetrics({
  layoutCompact,
  density,
  typography,
}: {
  layoutCompact: boolean;
  density: TabbedWorkspacesSettings["density"];
  typography: SidebarTypography;
}): SidebarDensityMetrics {
  const isDense = density === "compact";
  const rowPaddingVertical = isDense ? (layoutCompact ? 5 : 4) : 8;
  const baseRowMinHeight = layoutCompact ? (isDense ? 36 : 44) : isDense ? 28 : 36;
  const rowMinHeight = Math.max(baseRowMinHeight, typography.baseLineHeight + rowPaddingVertical * 2);

  return {
    rowMinHeight,
    rowPaddingVertical,
    projectPaddingVertical: rowPaddingVertical,
    projectBlockPaddingBottom: isDense ? 6 : 12,
    bodyGap: isDense ? 1 : 2,
    headerMinHeight: rowMinHeight,
    menuButtonWidth: layoutCompact ? 28 : 22,
    menuButtonHeight: layoutCompact ? 28 : Math.max(20, typography.baseLineHeight),
    iconSize: Math.max(13, Math.min(18, Math.round(typography.base))),
    smallIconSize: Math.max(11, Math.min(16, Math.round(typography.sm))),
    projectIconSize: Math.max(
      layoutCompact ? 18 : 15,
      Math.round(typography.base * (layoutCompact ? 1.3 : 1.14)),
    ),
    tabHeight: Math.max(
      layoutCompact ? 34 : 28,
      typography.tabLineHeight + (layoutCompact ? 14 : 10),
    ),
  };
}
