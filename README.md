# Tabbed Sidebar

Sort Paseo projects from every connected host into tabs you name, so you switch contexts instead of scrolling one long list.

[![Tabbed Sidebar showing colored tabs with activity dots, host badges, and projects organized across hosts](https://raw.githubusercontent.com/PressWOW/paseo-plugin-tabbed-sidebar/main/assets/thumbnail.png)](https://github.com/PressWOW/paseo-plugin-tabbed-sidebar/blob/main/assets/demo.mp4)

[Watch the demo video](https://github.com/PressWOW/paseo-plugin-tabbed-sidebar/blob/main/assets/demo.mp4) (20 seconds showing tab switching, drag and drop, and a shortcut jump, with sample projects only).

## Install

Tabbed Sidebar requires Paseo 0.21.0 or later on both the app and the daemon.

Install from npm:

```bash
paseo plugin add npm:@presswow/paseo-tabbed-sidebar
```

Or install from Git:

```bash
paseo plugin add git:PressWOW/paseo-plugin-tabbed-sidebar
```

## Quick start

Enable the sidebar view and organize your first project:

1. Open **Settings** > **Sidebar** > **Sidebar view** and select **Tabbed sidebar**.
2. At the right edge of the tab bar, select **+** to open **New tab**. Enter a name, optionally select a **Color** and an **Icon or emoji**, and select **Create tab**.
3. Drag a project onto the tab, or open the project menu and select **Move to tab**. Projects you have not placed yet stay in **Unassigned**.

![Selecting Tabbed sidebar in Settings, Sidebar, Sidebar view](https://raw.githubusercontent.com/PressWOW/paseo-plugin-tabbed-sidebar/main/assets/setup.png)

## What makes it different

**Tabs span all your hosts.** One tab can hold projects from your laptop, your build server, and any other connected host, grouped by topic instead of machine. When two hosts share a project name, **Project host badges** labels each project with its host.

**Unassigned projects stay separate.** Any project you have not placed appears in **Unassigned**, so new projects do not mix into your custom tabs. Standalone workspaces appear under **No project** inside **Unassigned**, and **Group Unassigned by host** groups that list under host headers when you connect multiple hosts. Empty sections stay hidden until they have items.

**Tabs flag active work.** With **Tab activity dots** on, a colored dot marks tabs that have running, needs-input, or failed workspaces. When **Follow active workspace** is on, the sidebar switches to the active workspace's tab automatically. When it is off, select **Jump to active** to move the sidebar to the open workspace.

**Your order stays yours.** Drag projects and workspaces into place on desktop and web, and give each tab a **Color** and an **Icon or emoji** in **New tab** or the tab's Manage dialog. Select **Compact tabs** in settings for icon-only tabs in a narrow sidebar. Tabs, project assignments, order, and display choices sync across devices, and the sidebar uses the language selected in Paseo for English, Simplified Chinese, and German.

## Working from the sidebar

Use shortcuts, pointer actions, and menus to manage tabs and workspaces every day:

- From the Command Center, run **Next workspace tab**, **Previous workspace tab**, **Switch to workspace tab 1** through **Switch to workspace tab 9**, **Jump to next workspace needing attention**, **Create new workspace tab**, or **Toggle Tabbed sidebar**. To rebind a shortcut, open **Settings** > **Shortcuts**, find the action by name, and record your keys.
- On desktop and web, hold the pointer over a project header for **+** to add a workspace, and hold the pointer over a workspace row for **Archive**. On phones, open the project or workspace menu for **New workspace** and **Archive**.
- In the project menu, select **Move to tab** to place a project, or select **Archive done workspaces** to archive finished workspaces in one step. The confirmation dialog lists the workspaces to archive and skips pinned, open, running, needs-input, waiting, failed, and attention workspaces.
- In **Custom (manual order)**, open the workspace menu and select **Move up** or **Move down** to reorder without dragging on desktop or on your phone. Pinned rows show their project name so you can tell which project each workspace belongs to.

|  |  |
| --- | --- |
| ![Tabbed Sidebar in the full Paseo window with pinned workspaces and projects grouped by tab](https://raw.githubusercontent.com/PressWOW/paseo-plugin-tabbed-sidebar/main/assets/showcase-workspace.png)<br>Full workspace view, pinned work on top | ![Dragging a project onto a tab with Move to tab and Archive actions visible](https://raw.githubusercontent.com/PressWOW/paseo-plugin-tabbed-sidebar/main/assets/showcase-drag-menus.png)<br>Drag and drop, menus, and quick actions |
| ![Color and Icon or emoji choices with Compact tabs and Project host badges settings](https://raw.githubusercontent.com/PressWOW/paseo-plugin-tabbed-sidebar/main/assets/showcase-customize.png)<br>Color, icons, compact tabs, and host badges | ![Tabbed Sidebar on a phone with compact tabs and Move up and Move down actions](https://raw.githubusercontent.com/PressWOW/paseo-plugin-tabbed-sidebar/main/assets/showcase-mobile.png)<br>Same tabs on your phone, reorder from the menu |

## Settings

Open **Settings** > **Plugins** > **Tabbed Sidebar** > **General** to adjust the main options: **Follow active workspace**, **Compact tabs**, **Tab activity dots**, and **Project host badges**. For **Project host badges**, select **Off**, **Automatic (multiple hosts)**, or **Always**. For the complete list of settings, data access details, and limits, see [OVERVIEW.md](https://github.com/PressWOW/paseo-plugin-tabbed-sidebar/blob/main/OVERVIEW.md).

Tabbed Sidebar uses the MIT License; see [LICENSE](https://github.com/PressWOW/paseo-plugin-tabbed-sidebar/blob/main/LICENSE).
