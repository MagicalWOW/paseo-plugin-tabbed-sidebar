# Tabbed Workspaces

Your Paseo projects, sorted into tabs you name, across every host you connect.

[![Tabbed Workspaces in Paseo: Unassigned, Core, and Design tabs above a pinned section and the acme-web and acme-api projects, with branches, diff stats, and labels](assets/screenshot-en.png)](assets/demo.gif)

Sample projects only. [Watch the tab-switching demo](assets/demo.gif).

One long project list becomes a few short ones. Put client work on one tab and side projects on another, then switch instead of scrolling. Paseo's Default view stays as it is, one setting away.

## What makes it different

**Tabs span all your hosts.** A tab can hold projects from your laptop, your server, and any other connected host. You organize by what the work is, not by which machine it runs on.

**New projects stay visible.** Anything you have not assigned lands in Unassigned, so a new project never hides inside the wrong tab. Unassigned disappears once it is empty.

**Tabs show where work needs you.** A colored dot marks tabs with running, waiting, or failed workspaces, so you can see which area needs attention without opening each tab.

**Your order is kept.** Drag projects and workspaces into the order you want, on desktop or web. On mobile, move projects from the menu or with a long press. Tabs, order, and display preferences follow you across devices.

**Rows show what you choose.** Branch, diff stats, labels, status text, a pinned section, and tab activity dots can each be turned on or off. Open, rename, pin, label and archive workspaces right from the sidebar.


## Install

Needs Paseo 0.21.0 or newer on the app and the daemon.

```bash
paseo plugin add git:MagicalWOW/paseo-plugin-tabbed-sidebar
```

## Quick start

- Open **Settings > Sidebar > Sidebar view** and select **Tabbed workspaces**.
- Select **+** to create a tab and name it for an area of work.
- Drag a project onto the tab (or use **Move to tab** in its menu). New projects wait in Unassigned until you place them.

MIT. See [LICENSE](LICENSE).
