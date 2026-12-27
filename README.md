# Tabbed Workspaces

Sort Paseo projects from every connected host into tabs you name, so you switch contexts instead of scrolling one long list.

[![Tabbed Workspaces sidebar with colored tabs, pinned workspaces, and organized projects across hosts](assets/thumbnail.png)](assets/demo.mp4)

[Watch the demo](assets/demo.mp4) (20 seconds of tab switching, drag and drop, and a shortcut jump, with sample projects only).

## Install

Needs Paseo 0.21.0 or newer on the app and the daemon.

```bash
paseo plugin add npm:@magicalwow/paseo-tabbed-workspaces
```

Or from Git:

```bash
paseo plugin add git:MagicalWOW/paseo-plugin-tabbed-sidebar
```

## Quick start

- Open **Settings > Sidebar > Sidebar view** and select **Tabbed workspaces**.
- Select **+** at the right edge of the tab bar to open **New tab**, name it for an area of work, and pick a **Color** and an **Icon or emoji**.
- Drag a project onto the tab, or use **Move to tab** in its menu. New projects wait in **Unassigned** until you place them.

![Turning on Tabbed Workspaces in Settings, Sidebar, Sidebar view](assets/setup.png)

## What makes it different

**Tabs span all your hosts.** A tab can hold projects from your laptop, your build server, and any other connected host. You organize by what the work is, not by which machine it runs on. When the same project name appears on two hosts, **Project host badges** keeps the rows apart.

**New projects wait in Unassigned.** Anything you have not placed yet lands there, so nothing hides inside the wrong tab. Standalone workspaces appear in a **No project** section inside **Unassigned**, and **Group Unassigned by host** sorts that list by machine when you need it. Empty sections hide until something new arrives.

**Tabs show where you are needed.** With **Tab activity dots** on, a dot marks tabs with workspaces that are running, needs input, or failed. Turn on **Follow active workspace** and the sidebar switches to the open workspace's tab on its own. When follow is off, select **Jump to active** to bring the sidebar to the workspace you already have open.

**Your order stays yours.** Drag projects and workspaces into place on desktop and web. Give each tab a **Color** and an **Icon or emoji** in **New tab** or the tab's Manage dialog. Turn on **Compact tabs** for icon-only tabs in a narrow sidebar. Tabs, order, and display choices sync across devices, and the sidebar follows Paseo's language in English, Simplified Chinese, and German.

## Working from the sidebar

- Run **Next workspace tab**, **Previous workspace tab**, **Switch to workspace tab 1** through **Switch to workspace tab 9**, **Jump to next workspace needing attention**, **Create new workspace tab**, or **Toggle Tabbed workspaces sidebar** from the Command Center. To rebind a shortcut, open **Settings > Shortcuts**, find the action by name, and record your keys.
- On desktop and web, hover a project header for **+** to add a workspace, and hover a workspace row for **Archive**. On phones, open the project or workspace menu and pick the same actions there.
- In the project menu, use **Move to tab** to place a project, or **Archive done workspaces** to archive done workspaces in one step. The confirmation lists what will be archived. Running, needs-input, waiting, failed, and attention workspaces, plus pinned and currently open workspaces, are skipped.
- In **Custom (manual order)**, use **Move up** and **Move down** in the workspace menu to reorder without dragging, on desktop and on your phone. Pinned rows show their project name, so pinned work stays clear out of context.

|  |  |
| --- | --- |
| ![Tabbed Workspaces in the full Paseo window with pinned workspaces and projects grouped by tab](assets/showcase-workspace.png)<br>Full workspace view, pinned work on top | ![Dragging a project onto a tab with Move to tab and Archive actions visible](assets/showcase-drag-menus.png)<br>Drag and drop, menus, and quick actions |
| ![Color and Icon or emoji choices with Compact tabs and Project host badges settings](assets/showcase-customize.png)<br>Color, icons, compact tabs, and host badges | ![Tabbed Workspaces on a phone with compact tabs and Move up and Move down actions](assets/showcase-mobile.png)<br>Same tabs on your phone, reorder from the menu |

## Settings

Open **Settings > Plugins > Tabbed Workspaces > General** and set the few options that shape your first run: **Follow active workspace**, **Compact tabs**, **Tab activity dots**, and **Project host badges** (**Off**, **Automatic (multiple hosts)**, or **Always**). See [OVERVIEW.md](OVERVIEW.md) for the full list, including sort order, row density, and display toggles.

MIT. See [LICENSE](LICENSE).
