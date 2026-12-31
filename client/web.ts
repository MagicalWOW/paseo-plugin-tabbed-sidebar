import { Platform } from "react-native";

export type DragKind = "project" | "tab" | "workspace";
export type DropEdge = "before" | "after";

export interface ActiveDragPayload {
  kind: DragKind;
  key: string;
  scopeKey?: string;
}

export interface WebAnchorRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface WebRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface WebDragEvent {
  clientX: number;
  clientY: number;
  dataTransfer?: {
    effectAllowed?: string;
    dropEffect?: string;
    setData(format: string, data: string): void;
    getData(format: string): string;
  } | null;
  preventDefault(): void;
  stopPropagation(): void;
}

interface WebDomElement {
  draggable: boolean;
  title?: string;
  getBoundingClientRect(): WebRect;
  addEventListener(type: string, listener: (event: never) => void): void;
  removeEventListener(type: string, listener: (event: never) => void): void;
}

const MIME_TYPE = "application/x-paseo-tabbed-drag";
const NOOP = () => {};

let activeDrag: ActiveDragPayload | null = null;
let lastDragEndAt = 0;

export function combineCleanups(...cleanups: readonly (() => void)[]): () => void {
  return () => {
    for (const cleanup of cleanups) cleanup();
  };
}

function listen<E>(
  el: WebDomElement,
  type: string,
  handler: (event: E) => void,
): () => void {
  const fn = handler as (event: never) => void;
  el.addEventListener(type, fn);
  return () => el.removeEventListener(type, fn);
}

function matchesPayload(a: ActiveDragPayload | null, b: ActiveDragPayload): boolean {
  return a !== null && a.kind === b.kind && a.key === b.key && a.scopeKey === b.scopeKey;
}

function asWebElement(node: unknown, requireRect = false): WebDomElement | null {
  if (Platform.OS !== "web" || !node || typeof node !== "object") return null;
  const el = node as Partial<WebDomElement>;
  if (typeof el.addEventListener !== "function" || typeof el.removeEventListener !== "function") {
    return null;
  }
  return requireRect && typeof el.getBoundingClientRect !== "function" ? null : (el as WebDomElement);
}

function computeDropEdge(
  el: WebDomElement,
  event: WebDragEvent,
  axis: "vertical" | "horizontal",
): DropEdge {
  const rect = el.getBoundingClientRect();
  return axis === "horizontal"
    ? event.clientX < rect.left + rect.width / 2 ? "before" : "after"
    : event.clientY < rect.top + rect.height / 2 ? "before" : "after";
}

function readDragPayload(event: WebDragEvent): ActiveDragPayload | null {
  if (activeDrag) return activeDrag;
  try {
    const raw = event.dataTransfer?.getData(MIME_TYPE);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ActiveDragPayload>;
    if (
      (parsed.kind === "project" || parsed.kind === "tab" || parsed.kind === "workspace") &&
      typeof parsed.key === "string"
    ) {
      return {
        kind: parsed.kind,
        key: parsed.key,
        ...(typeof parsed.scopeKey === "string" ? { scopeKey: parsed.scopeKey } : {}),
      };
    }
  } catch {
    return null;
  }
  return null;
}

function acceptDrag(event: WebDragEvent): void {
  event.preventDefault();
  event.stopPropagation();
  if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
}

function finishDrop(event: WebDragEvent): void {
  event.preventDefault();
  event.stopPropagation();
  activeDrag = null;
  lastDragEndAt = Date.now();
}

export function isWebDragActiveOrRecent(): boolean {
  return Platform.OS === "web" && (activeDrag !== null || Date.now() - lastDragEndAt < 180);
}

export function getWebElementRect(node: unknown): WebAnchorRect | null {
  if (Platform.OS !== "web" || !node || typeof node !== "object") return null;
  const candidate = node as { getBoundingClientRect?: () => WebRect };
  if (typeof candidate.getBoundingClientRect !== "function") return null;
  try {
    const { left: x, top: y, width, height } = candidate.getBoundingClientRect();
    return { x, y, width, height };
  } catch {
    return null;
  }
}

export function focusWebInputAndSelect(node: unknown): void {
  if (Platform.OS !== "web" || !node || typeof node !== "object") return;
  const input = node as {
    value?: string;
    focus?(): void;
    select?(): void;
    setSelectionRange?(start: number, end: number): void;
  };
  try {
    input.focus?.();
    if (typeof input.select === "function") input.select();
    else if (typeof input.setSelectionRange === "function" && typeof input.value === "string") {
      input.setSelectionRange(0, input.value.length);
    }
  } catch {
    // Ignore focus/selection errors on detached inputs.
  }
}

export function attachWebDraggable(
  node: unknown,
  payload: ActiveDragPayload,
  callbacks: { onDragStart?: (payload: ActiveDragPayload) => void; onDragEnd?: () => void },
): () => void {
  const element = asWebElement(node, true);
  if (!element) return NOOP;

  let dragging = false;
  element.draggable = true;

  const offStart = listen<WebDragEvent>(element, "dragstart", (event) => {
    event.stopPropagation();
    dragging = true;
    activeDrag = payload;
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = "move";
      try {
        event.dataTransfer.setData(MIME_TYPE, JSON.stringify(payload));
        event.dataTransfer.setData("text/plain", payload.key);
      } catch {
        // Module-level activeDrag covers restricted dataTransfer environments.
      }
    }
    callbacks.onDragStart?.(payload);
  });

  const offEnd = listen<WebDragEvent>(element, "dragend", () => {
    dragging = false;
    if (matchesPayload(activeDrag, payload)) activeDrag = null;
    lastDragEndAt = Date.now();
    callbacks.onDragEnd?.();
  });

  return () => {
    offStart();
    offEnd();
    element.draggable = false;
    if (dragging || matchesPayload(activeDrag, payload)) {
      const wasDragging = dragging;
      dragging = false;
      if (matchesPayload(activeDrag, payload)) activeDrag = null;
      lastDragEndAt = 0;
      if (wasDragging) callbacks.onDragEnd?.();
    }
  };
}

function attachWebDropListeners(
  node: unknown,
  handlers: {
    onDragOver: (element: WebDomElement, event: WebDragEvent, payload: ActiveDragPayload | null) => void;
    onLeave: () => void;
    onDrop: (element: WebDomElement, event: WebDragEvent, payload: ActiveDragPayload | null) => void;
  },
): () => void {
  const element = asWebElement(node, true);
  if (!element) return NOOP;

  const offOver = listen<WebDragEvent>(element, "dragover", (e) =>
    handlers.onDragOver(element, e, readDragPayload(e)),
  );
  const offLeave = listen<WebDragEvent>(element, "dragleave", (e) => {
    const r = element.getBoundingClientRect();
    if (e.clientX <= r.left || e.clientX >= r.left + r.width || e.clientY <= r.top || e.clientY >= r.top + r.height) {
      handlers.onLeave();
    }
  });
  const offDrop = listen<WebDragEvent>(element, "drop", (e) =>
    handlers.onDrop(element, e, readDragPayload(e)),
  );

  return () => {
    offOver();
    offLeave();
    offDrop();
    handlers.onLeave();
  };
}

function trackedSetter<T>(initial: T, notify: (next: T) => void) {
  let current = initial;
  return {
    get: () => current,
    set: (next: T) => {
      if (current !== next) {
        current = next;
        notify(next);
      }
    },
  };
}

export function attachWebReorderDropTarget(
  node: unknown,
  options: {
    acceptKind: DragKind;
    selfKey: string;
    scopeKey?: string;
    axis: "vertical" | "horizontal";
    onEdgeChange: (edge: DropEdge | null) => void;
    onDrop: (draggedKey: string, edge: DropEdge) => void;
  },
): () => void {
  const edge = trackedSetter<DropEdge | null>(null, options.onEdgeChange);
  const matches = (payload: ActiveDragPayload | null): payload is ActiveDragPayload =>
    Boolean(
      payload &&
        payload.kind === options.acceptKind &&
        payload.key !== options.selfKey &&
        (!options.scopeKey || payload.scopeKey === options.scopeKey),
    );

  return attachWebDropListeners(node, {
    onDragOver: (el, event, payload) => {
      if (!matches(payload)) {
        edge.set(null);
        return;
      }
      acceptDrag(event);
      edge.set(computeDropEdge(el, event, options.axis));
    },
    onLeave: () => edge.set(null),
    onDrop: (el, event, payload) => {
      const resolved = edge.get() ?? computeDropEdge(el, event, options.axis);
      edge.set(null);
      if (!matches(payload)) return;
      finishDrop(event);
      options.onDrop(payload.key, resolved);
    },
  });
}

export function attachWebTabDropTarget(
  node: unknown,
  options: {
    tabId: string;
    isCustom: boolean;
    onProjectHoverChange: (hovered: boolean) => void;
    onTabReorderEdgeChange: (edge: DropEdge | null) => void;
    onDropProject: (projectKey: string) => void;
    onDropTab: (draggedTabId: string, edge: DropEdge) => void;
  },
): () => void {
  const projectHover = trackedSetter<boolean>(false, options.onProjectHoverChange);
  const tabEdge = trackedSetter<DropEdge | null>(null, options.onTabReorderEdgeChange);
  const canAcceptTab = (payload: ActiveDragPayload) =>
    payload.kind === "tab" && options.isCustom && payload.key !== options.tabId;

  return attachWebDropListeners(node, {
    onDragOver: (el, event, payload) => {
      if (!payload) return;
      if (payload.kind === "project") {
        acceptDrag(event);
        tabEdge.set(null);
        projectHover.set(true);
      } else if (canAcceptTab(payload)) {
        acceptDrag(event);
        projectHover.set(false);
        tabEdge.set(computeDropEdge(el, event, "horizontal"));
      }
    },
    onLeave: () => {
      projectHover.set(false);
      tabEdge.set(null);
    },
    onDrop: (el, event, payload) => {
      const resolved = tabEdge.get() ?? computeDropEdge(el, event, "horizontal");
      projectHover.set(false);
      tabEdge.set(null);
      if (!payload) return;
      if (payload.kind === "project") {
        finishDrop(event);
        options.onDropProject(payload.key);
      } else if (canAcceptTab(payload)) {
        finishDrop(event);
        options.onDropTab(payload.key, resolved);
      }
    },
  });
}

export function attachWebContextMenu(
  node: unknown,
  onContextMenu: (anchor: WebAnchorRect) => void,
): () => void {
  const element = asWebElement(node);
  if (!element) return NOOP;

  return listen<{ clientX: number; clientY: number; preventDefault(): void; stopPropagation(): void }>(
    element,
    "contextmenu",
    (event) => {
      if (activeDrag !== null) return;
      event.preventDefault();
      event.stopPropagation();
      onContextMenu({ x: event.clientX, y: event.clientY, width: 0, height: 0 });
    },
  );
}

export function attachWebHover(
  node: unknown,
  onHoverChange: (hovered: boolean) => void,
): () => void {
  const element = asWebElement(node);
  if (!element) return NOOP;

  const offEnter = listen(element, "mouseenter", () => onHoverChange(true));
  const offLeave = listen(element, "mouseleave", () => onHoverChange(false));
  return () => {
    offEnter();
    offLeave();
    onHoverChange(false);
  };
}

export function attachWebTooltip(node: unknown, tooltip: string | null | undefined): () => void {
  if (Platform.OS !== "web" || !node || typeof node !== "object") return NOOP;
  const element = node as { title?: string };
  const previous = element.title;
  if (tooltip) element.title = tooltip;
  else if ("title" in element) element.title = "";
  return () => {
    if ("title" in element) element.title = previous ?? "";
  };
}
