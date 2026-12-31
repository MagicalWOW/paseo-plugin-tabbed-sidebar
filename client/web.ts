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
const dragEndListeners = new Set<() => void>();

function notifyDragEnded(): void {
  for (const listener of dragEndListeners) {
    try {
      listener();
    } catch {
      // Ignore cleanup errors from detached targets.
    }
  }
}

export function combineCleanups(...cleanups: readonly (() => void)[]): () => void {
  return () => {
    for (const cleanup of cleanups) cleanup();
  };
}

function listen<E>(el: WebDomElement, type: string, handler: (event: E) => void): () => void {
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

function computeDropEdge(el: WebDomElement, event: WebDragEvent, axis: "vertical" | "horizontal"): DropEdge {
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
    const p = JSON.parse(raw) as Partial<ActiveDragPayload>;
    if ((p.kind === "project" || p.kind === "tab" || p.kind === "workspace") && typeof p.key === "string") {
      return typeof p.scopeKey === "string" ? { kind: p.kind, key: p.key, scopeKey: p.scopeKey } : { kind: p.kind, key: p.key };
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
  notifyDragEnded();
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

  const endDrag = (alwaysNotifyEnd: boolean) => {
    const wasDragging = dragging;
    dragging = false;
    const ownedActive = matchesPayload(activeDrag, payload);
    if (ownedActive) activeDrag = null;
    if (alwaysNotifyEnd || wasDragging) lastDragEndAt = Date.now();
    if (alwaysNotifyEnd || ownedActive) notifyDragEnded();
    if (alwaysNotifyEnd || wasDragging) callbacks.onDragEnd?.();
  };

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

  const offEnd = listen<WebDragEvent>(element, "dragend", () => endDrag(true));

  return () => {
    offStart();
    offEnd();
    element.draggable = false;
    endDrag(false);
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

  const offOver = listen<WebDragEvent>(element, "dragover", (e) => handlers.onDragOver(element, e, readDragPayload(e)));
  const offLeave = listen<WebDragEvent>(element, "dragleave", (e) => {
    const r = element.getBoundingClientRect();
    if (e.clientX <= r.left || e.clientX >= r.left + r.width || e.clientY <= r.top || e.clientY >= r.top + r.height) {
      handlers.onLeave();
    }
  });
  const offDrop = listen<WebDragEvent>(element, "drop", (e) => handlers.onDrop(element, e, readDragPayload(e)));
  dragEndListeners.add(handlers.onLeave);

  return () => {
    offOver();
    offLeave();
    offDrop();
    dragEndListeners.delete(handlers.onLeave);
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
  const matches = (p: ActiveDragPayload | null): p is ActiveDragPayload =>
    Boolean(p && p.kind === options.acceptKind && p.key !== options.selfKey && (!options.scopeKey || p.scopeKey === options.scopeKey));

  return attachWebDropListeners(node, {
    onDragOver: (el, event, payload) => {
      if (!matches(payload)) return edge.set(null);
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
  const canAcceptTab = (p: ActiveDragPayload) => p.kind === "tab" && options.isCustom && p.key !== options.tabId;
  const reset = () => {
    projectHover.set(false);
    tabEdge.set(null);
  };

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
    onLeave: reset,
    onDrop: (el, event, payload) => {
      const resolved = tabEdge.get() ?? computeDropEdge(el, event, "horizontal");
      reset();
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

export function attachWebHover(node: unknown, onHoverChange: (hovered: boolean) => void): () => void {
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

export function attachWebEscapeKey(onEscape: () => void): () => void {
  const target = asWebElement(globalThis);
  if (!target) return NOOP;
  return listen<{ key?: string; preventDefault(): void; stopPropagation(): void }>(target, "keydown", (event) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    onEscape();
  });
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
