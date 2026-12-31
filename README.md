# Tabbed Workspaces

Sort Paseo projects from every connected host into tabs you name, so you switch contexts instead of scrolling one long list.

[![Tabbed Workspaces sidebar with colored tabs, pinned workspaces, and organized projects across hosts](https://raw.githubusercontent.com/PressWOW/paseo-plugin-tabbed-sidebar/main/assets/thumbnail.png)](https://github.com/PressWOW/paseo-plugin-tabbed-sidebar/blob/main/assets/demo.mp4)

[Watch the demo](https://github.com/PressWOW/paseo-plugin-tabbed-sidebar/blob/main/assets/demo.mp4) (20 seconds of tab switching, drag and drop, and a shortcut jump, with sample projects only).

## Install

Tabbed Workspaces requires Paseo 0.21.0 or later on both the app and the daemon.

Install from npm:

```bash
paseo plugin add npm:@presswow/paseo-tabbed-workspaces
```

Or install from Git:

```bash
paseo plugin add git:PressWOW/paseo-plugin-tabbed-sidebar
```

## Quick start

Enable the sidebar view and organize your first project:

1. Go to **Settings** > **Sidebar** > **Sidebar view** and select **Tabbed workspaces**.
2. Select **+** at the right edge of the tab bar to open **New tab**, enter a name, optionally choose a **Color** and an **Icon or emoji**, and select **Create tab**.
3. Drag a project onto the tab, or open its menu and select **Move to tab**. Projects you have not placed yet wait in **Unassigned**.

![Selecting Tabbed workspaces in Settings, Sidebar, Sidebar view](https://raw.githubusercontent.com/PressWOW/paseo-plugin-tabbed-sidebar/main/assets/setup.png)

## What makes it different

**Tabs span all your hosts.** One tab can hold projects from your laptop, your build server, and any other connected host, grouped by topic instead of machine. When two hosts share a project name, **Project host badges** keeps their rows distinct.

**New projects wait in Unassigned.** Any project you have not placed lands in **Unassigned**, so nothing slips into the wrong tab. Standalone workspaces appear under **No project** inside **Unassigned**, and **Group Unassigned by host** sorts that list by machine when you need it. Empty sections stay hidden until something arrives.

**Tabs flag active work.** With **Tab activity dots** on, a colored dot marks tabs that have running, needs-input, or failed workspaces. When **Follow active workspace** is on, the sidebar switches to the open workspace's tab automatically. When follow is off, select **Jump to active** to move the sidebar to the workspace you have open.

**Your order stays yours.** Drag projects and workspaces into place on desktop and web, and give each tab a **Color** and an **Icon or emoji** in **New tab** or the tab's Manage dialog. Turn on **Compact tabs** for icon-only tabs in a narrow sidebar. Tabs, project assignments, order, and display choices sync across devices, and the sidebar follows Paseo's language in English, Simplified Chinese, and German.

## Working from the sidebar

Use shortcuts, pointer actions, and menus to manage tabs and workspaces every day:

- Run **Next workspace tab**, **Previous workspace tab**, **Switch to workspace tab 1** through **Switch to workspace tab 9**, **Jump to next workspace needing attention**, **Create new workspace tab**, or **Toggle Tabbed workspaces sidebar** from the Command Center. To rebind a shortcut, open **Settings** > **Shortcuts**, find the action by name, and record your keys.
- On desktop and web, hold the pointer over a project header for **+** to add a workspace, and hold the pointer over a workspace row for **Archive**. On phones, open the project or workspace menu and select the same actions.
- In the project menu, select **Move to tab** to place a project, or select **Archive done workspaces** to archive finished workspaces in one step. The confirmation dialog lists the workspaces to archive and skips pinned, open, running, needs-input, waiting, failed, and attention workspaces.
- In **Custom (manual order)**, select **Move up** and **Move down** in the workspace menu to reorder without dragging on desktop or on your phone. Pinned rows show their project name so you can tell which project each workspace belongs to.

|  |  |
| --- | --- |
| ![Tabbed Workspaces in the full Paseo window with pinned workspaces and projects grouped by tab](https://raw.githubusercontent.com/PressWOW/paseo-plugin-tabbed-sidebar/main/assets/showcase-workspace.png)<br>Full workspace view, pinned work on top | ![Dragging a project onto a tab with Move to tab and Archive actions visible](https://raw.githubusercontent.com/PressWOW/paseo-plugin-tabbed-sidebar/main/assets/showcase-drag-menus.png)<br>Drag and drop, menus, and quick actions |
| ![Color and Icon or emoji choices with Compact tabs and Project host badges settings](https://raw.githubusercontent.com/PressWOW/paseo-plugin-tabbed-sidebar/main/assets/showcase-customize.png)<br>Color, icons, compact tabs, and host badges | ![Tabbed Workspaces on a phone with compact tabs and Move up and Move down actions](https://raw.githubusercontent.com/PressWOW/paseo-plugin-tabbed-sidebar/main/assets/showcase-mobile.png)<br>Same tabs on your phone, reorder from the menu |

## Settings

Open **Settings** > **Plugins** > **Tabbed Workspaces** > **General** to adjust the main options: **Follow active workspace**, **Compact tabs**, **Tab activity dots**, and **Project host badges**. For **Project host badges**, choose **Off**, **Automatic (multiple hosts)**, or **Always**. Read [OVERVIEW.md](https://github.com/PressWOW/paseo-plugin-tabbed-sidebar/blob/main/OVERVIEW.md) for the full list, including sort order, row density, and display toggles.

Tabbed Workspaces uses the MIT License; see [LICENSE](https://github.com/PressWOW/paseo-plugin-tabbed-sidebar/blob/main/LICENSE).
