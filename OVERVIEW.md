# Tabbed Sidebar

Tabbed Sidebar adds a sidebar view that organizes your projects across all connected Paseo hosts into custom tabs. Group projects by client, topic, or host, and switch between groups without scrolling one long list. Paseo's built-in Default view stays available and unchanged.

## How it works

Tabbed Sidebar requires Paseo 0.21.0 or later (see Setup and requirements). Installing the plugin leaves your current sidebar in place. To switch to the view, open **Settings** > **Sidebar** > **Sidebar view** and select **Tabbed sidebar**.

Projects not assigned to a tab appear in **Unassigned**. When you assign every project and have no workspaces without a project, the plugin hides **Unassigned** until you add a project or a workspace without a project. Select **+** at the right edge of the tab bar to create a tab, or add, reorder, and delete tabs under **Settings** > **Plugins** > **Tabbed Sidebar**. On desktop and web, drag a project header onto a tab to assign it, or open the project menu and select **Move to tab**. On phones, use the project menu button or long-press a project header to choose a tab.

To rename, reorder, or delete a custom tab, select the menu button on the active tab, right-click the tab on desktop and web, or long-press it on phones. Deleting a tab returns its projects to **Unassigned** and does not delete Paseo projects or workspaces. The **New tab** and **Manage "<name>"** dialogs include **Color** and **Icon or emoji** fields.

The **Follow active workspace** setting under **Settings** > **Plugins** > **Tabbed Sidebar** keeps the sidebar on the open workspace. When you open a workspace from outside the sidebar (such as Command Center, a notification, or a link), the sidebar switches to its tab and expands its project if collapsed. When **Follow active workspace** is off, the sidebar shows a **Jump to active** banner whenever the open workspace is on another tab or inside a collapsed project. Select the banner to move the sidebar there.

Command Center actions and keyboard shortcuts include **Next workspace tab**, **Previous workspace tab**, **Switch to workspace tab 1** through **Switch to workspace tab 9**, **Jump to next workspace needing attention**, **Create new workspace tab**, and **Toggle Tabbed sidebar**. You can rebind every shortcut in Paseo's Shortcuts settings.

Within a tab, you can open, rename, pin or unpin, label, reorder, and archive workspaces, and copy a workspace path (or its branch name when it has one). Archiving a workspace requires confirmation first. From a project menu, you can create a workspace, copy the project path, move the project to a tab, and move the project up or down. Workspaces without a project appear in a collapsible **No project** section inside **Unassigned**. This section appears only while those workspaces exist.

The project menu includes **Archive done workspaces** to clear finished work. The confirmation dialog counts and lists the workspaces to archive. The action excludes open or pinned workspaces and workspaces that are running, waiting, failed, or need input or attention. On desktop and web, pointing at a project header shows a **+** button to create a workspace, and pointing at a workspace row shows an **Archive** button that still requires confirmation. On phones, both actions stay in the menus.

## Setup and requirements

Tabbed Sidebar requires Paseo 0.21.0 or later for both the app and the daemon. It works on Paseo desktop, web, iOS, and Android clients.

Settings appear under **Settings** > **Plugins** > **Tabbed Sidebar** in four groups:

- **Navigation and tabs**: **Follow active workspace**, **Compact tabs**, and **Tab activity dots**.
- **Workspace display**: **Sort workspaces**, **Row density**, **Nest child workspaces**, **Pinned section**, **Status text**, **Git branch**, **Diff stats**, **Labels**, **Last activity time** (shown as relative timestamps), and **Show background workspaces**.
- **Multi-host**: **Project host badges** and **Group Unassigned by host**.
- **Tabs**: controls to add, reorder, or delete custom tabs.

For project-level settings outside this plugin, open **Settings** > **Projects** in Paseo.

The plugin needs no extra configuration and uses your existing Paseo host connections.

## Capabilities

**Compact tabs** switches tabs that have an icon or emoji to icon-only mode with accessible labels and tooltips so more tabs fit on narrow desktop sidebars and phones.

**Project host badges** keeps identically named projects on different machines distinct inside the same tab, with **Off**, **Automatic (multiple hosts)**, and **Always** options. **Group Unassigned by host** groups projects in **Unassigned** under host headers when you connect multiple hosts.

Rows in the **Pinned** section show the project each workspace belongs to, plus the host when host badges are on.

In **Custom (manual order)** sort mode, the workspace menu includes **Move up** and **Move down** actions so you can reorder workspaces on touch devices and phones without drag and drop.

Sidebar text follows Paseo Appearance text-size scaling, and **Row density** switches row spacing between **Compact** and **Comfortable**.

The sidebar and plugin settings follow the language selected in Paseo, with translations for English, Simplified Chinese, and German.

## Data access

The plugin reads project and workspace names, IDs, directories, git branch, diff stats, activity state, pins, and labels from your connected Paseo hosts to display them in the sidebar.

Paseo stores tabs, project assignments, project and workspace order, and display preferences on the host, so they match across every device you connect. Collapsed project sections and the last selected tab stay on each device.

The plugin needs no accounts or tokens, has no telemetry, and uses no third-party services. It communicates only with your configured Paseo hosts and does not download or install software when it runs.

## Limits

Tabs and cached sidebar browsing stay available when a remote host is offline. Actions for a specific host require that host to be online.

Drag and drop and pointer actions are available on desktop and web only. Phones use menus and long-press actions instead.

Updating the plugin without removing it keeps tabs, project assignments, order, and display preferences, because Paseo stores them in plugin settings. Removing the plugin deletes its saved settings.
