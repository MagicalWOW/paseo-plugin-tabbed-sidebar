# Tabbed Workspaces

Tabbed Workspaces adds a sidebar view that organizes your projects across all connected Paseo hosts into custom tabs. Group projects by client, topic, or host, and switch between groups without scrolling one long list. Paseo's built-in Default view stays available and unchanged.

## How it works

Turn on the view: the plugin needs Paseo 0.21.0 or newer (see Setup and requirements). Installing it leaves the current sidebar in place. Go to **Settings > Sidebar > Sidebar view** and select **"Tabbed workspaces"**.

Projects that are not assigned to a tab appear in the **"Unassigned"** tab. When every project is assigned, the Unassigned tab hides until a new project is added. Select **+** at the right edge of the tab bar to create a new tab. Tabs can also be created, reordered, and deleted under **Settings > Plugins > Tabbed Workspaces**. On desktop and web, drag a project header onto a tab to assign it, or open the project menu and choose **"Move to tab"**. On mobile, use the project menu button or long-press a project header to choose a tab.

Long-press a custom tab or use the tab menu to rename, reorder, or delete it. Deleting a tab returns its projects to Unassigned. It does not delete Paseo projects or workspaces. The **"New tab"** and **"Manage ..."** dialogs offer **"Color"** and **"Icon or emoji"** fields, so a tab can carry a color and an icon or emoji.

The **"Follow active workspace"** setting (under **Settings > Plugins > Tabbed Workspaces**) keeps the sidebar on the open workspace: when a workspace opens from outside the sidebar (Command Center, a notification, or a link), the sidebar switches to its tab and expands its project if collapsed. With follow turned off, the sidebar shows a **"Jump to active"** banner when the open workspace is on another tab or inside a collapsed project; selecting it takes the sidebar there.

Keyboard shortcuts cover **"Next workspace tab"** and **"Previous workspace tab"**, **"Switch to workspace tab 1"** through **"Switch to workspace tab 9"**, **"Jump to next workspace needing attention"**, **"Create new workspace tab"**, and **"Toggle Tabbed workspaces sidebar"**. Each of these is also a Command Center action, and shortcuts can be rebound in Paseo Shortcuts settings.

Within a tab, each workspace can be opened, renamed, pinned or unpinned, and archived, with changeable labels and a copyable path (and branch name when it has one). Projects and workspaces can be reordered within the tab. Workspace archiving asks for confirmation first. From the project menu, you can create a new workspace, copy the project path, move the project to a tab, and move it up or down. Standalone workspaces that belong to no project appear in a conditional collapsible **"No project"** section inside the Unassigned tab, shown only while such workspaces exist.

The project menu includes **"Archive done workspaces"** for clearing out finished work. The confirmation step counts and lists what will be archived, and leaves out workspaces that are running, need input, are waiting, failed, or need attention, and workspaces that are pinned or currently open. On desktop and web, hovering a project header shows a quick **+** new-workspace action, and hovering a workspace row shows a quick **"Archive"** action that still asks for confirmation. On phones, these actions stay in the menus.

## Setup and requirements

Tabbed Workspaces needs Paseo 0.21.0 or newer for both the app and the daemon. It works on the Paseo desktop, web, iOS, and Android clients.

Display options live under **Settings > Plugins > Tabbed Workspaces** and fall into three groups: row content (what each row shows: git branch, diff stats, labels, status text, **"Last activity time"** as relative times, plus pinned-section, sort, nesting, and visibility options), tab appearance (**"Color"**, **"Icon or emoji"**, **"Compact tabs"**, activity dots, **"Project host badges"**), and behavior (**"Follow active workspace"**, **"Group Unassigned by host"**, **"Row density"**).

Tab organization, project grouping, drag and drop, and display preferences need no extra setup. They use the connections to your Paseo hosts that you already have.

## Capabilities

**"Compact tabs"** switches the tab bar to an icon-only mode with accessible labels and tooltips, which fits more tabs on narrow desktop sidebars and phones.

The **"Project host badges"** setting keeps identically named projects on different machines distinct inside the same tab, with **"Off"**, **"Automatic (multiple hosts)"**, and **"Always"** options. **"Group Unassigned by host"** groups the projects in the Unassigned tab by host.

Rows in the pinned section name the project each workspace belongs to, plus the host when host badges are on. In Custom sort mode, the workspace menu includes **"Move up"** and **"Move down"** actions, so touch and mobile users can reorder workspaces without drag and drop. Sidebar text follows Paseo Appearance text-size scaling, and **"Row density"** switches row sizing between **"Compact"** and **"Comfortable"**.

The sidebar and plugin settings follow the language selected in Paseo, with translations for English, Simplified Chinese, and German.

## Data access

The plugin reads project and workspace names, IDs, directories, git branch, diff stats, activity state, pins, and labels from your connected Paseo hosts so it can show them in the sidebar.

Tabs, project assignments, project and workspace order, and display preferences are stored with the host, so they are the same on every device you connect with. Collapsed project sections and the last selected tab stay on each device.

For project-level settings, use **Settings > Projects** in Paseo.

The plugin needs no accounts or tokens. It has no telemetry and no third-party service integrations. It communicates only with your configured Paseo hosts. It does not download or install software when it runs.

## Limits

Tabs and cached sidebar browsing stay available when a remote host is offline. Actions that target a specific host need that host to be online.

Hover quick actions are available on desktop and web only.

Updating without removing the plugin keeps tabs, project assignments, order, and display preferences, because they are stored in Paseo plugin settings. Removing the plugin deletes its saved settings.
