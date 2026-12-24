# Tabbed Workspaces

Tabbed Workspaces adds a sidebar view that organizes your projects across all connected Paseo hosts into custom tabs. Paseo's built-in Default view stays available and unchanged.

## How it works

Select **Tabbed workspaces** under **Settings > Sidebar > Sidebar view**. Projects that are not assigned to a tab appear in the **Unassigned** tab. When every project is assigned, the Unassigned tab hides until a new project is added.

Select **+** at the right edge of the tab bar to create a new tab. On desktop and web, drag a project header onto a tab to assign it, or open the project menu and choose **Move to tab**. On mobile, use the project menu button or long-press a project header to choose a tab.

Long-press a custom tab or use the tab menu to rename, reorder, or delete it. Deleting a tab returns its projects to Unassigned. It does not delete Paseo projects or workspaces.

Within a tab, you can open, rename, pin or unpin, and archive workspaces, change workspace labels, copy a workspace path or branch name when one is present, and reorder projects and workspaces. Workspace archiving asks for confirmation first. From the project menu, you can create a new workspace, copy the project path, move the project to a tab, and move it up or down.

## Setup

Tabbed Workspaces needs Paseo 0.21.0 or newer for both the app and the daemon. It works on the Paseo desktop, web, iOS, and Android clients.

Adjust display options under **Settings > Plugins > Tabbed Workspaces**. Options cover the git branch, diff stats, labels, status text, the pinned workspace section, workspace sort order, child workspace nesting, background workspace visibility, and tab activity dots. You can also create, reorder, and delete tabs there.

Tab organization, project grouping, drag and drop, and display preferences need no extra setup. They use the connections to your Paseo hosts that you already have. Tabs and cached sidebar browsing stay available when a remote host is offline. Actions that target a specific host need that host to be online.

## Capabilities and limits

The plugin reads project and workspace names, IDs, directories, git branch, diff stats, activity state, pins, and labels from your connected Paseo hosts so it can show them in the sidebar.

Tabs, project assignments, project and workspace order, and display preferences are stored in host-scoped Paseo plugin settings. Collapsed project sections and the last selected tab are stored per device.

For project-level settings, use **Settings > Projects** in Paseo.

The plugin needs no accounts or tokens. It has no telemetry and no third-party service integrations. It communicates only with your configured Paseo hosts. It does not download or install software when it runs.
