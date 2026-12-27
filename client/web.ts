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

export function combineCleanups(...cleanups: readonly (() => void)[]): () => void {
  return () => {
    for (const cleanup of cleanups) cleanup();
  };
}

let activeDrag: ActiveDragPayload | null = null;
let lastDragEndAt = 0;

function matchesPayload(a: ActiveDragPayload | null, b: ActiveDragPayload): boolean {
  return a !== null && a.kind === b.kind && a.key === b.key && a.scopeKey === b.scopeKey;
}

function asWebElement(node: unknown, requireRect = false): WebDomElement | null {
  if (Platform.OS !== "web" || !node || typeof node !== "object") return null;
  const el = node as Partial<WebDomElement>;
  if (typeof el.addEventListener !== "function" || typeof el.removeEventListener !== "function") {
    return null;
  }
  if (requireRect && typeof el.getBoundingClientRect !== "function") return null;
  return el as WebDomElement;
}

function isOutsideRect(rect: WebRect, event: WebDragEvent): boolean {
  return (
    event.clientX <= rect.left ||
    event.clientX >= rect.left + rect.width ||
    event.clientY <= rect.top ||
    event.clientY >= rect.top + rect.height
  );
}

function computeDropEdge(
  element: WebDomElement,
  event: WebDragEvent,
  axis: "vertical" | "horizontal",
): DropEdge {
  const rect = element.getBoundingClientRect();
  return axis === "horizontal"
    ? event.clientX < rect.left + rect.width / 2
      ? "before"
      : "after"
    : event.clientY < rect.top + rect.height / 2
      ? "before"
      : "after";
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

function acceptDragEvent(event: WebDragEvent): void {
  event.preventDefault();
  event.stopPropagation();
  if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
}

function completeDrop(event: WebDragEvent): void {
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

  const onDragStart = (event: WebDragEvent) => {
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
  };

  const onDragEnd = () => {
    dragging = false;
    if (matchesPayload(activeDrag, payload)) activeDrag = null;
    lastDragEndAt = Date.now();
    callbacks.onDragEnd?.();
  };

  element.draggable = true;
  element.addEventListener("dragstart", onDragStart);
  element.addEventListener("dragend", onDragEnd);

  return () => {
    element.removeEventListener("dragstart", onDragStart);
    element.removeEventListener("dragend", onDragEnd);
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

  const handleOver = (event: WebDragEvent) =>
    handlers.onDragOver(element, event, readDragPayload(event));
  const handleLeave = (event: WebDragEvent) => {
    if (isOutsideRect(element.getBoundingClientRect(), event)) handlers.onLeave();
  };
  const handleDrop = (event: WebDragEvent) =>
    handlers.onDrop(element, event, readDragPayload(event));

  element.addEventListener("dragover", handleOver);
  element.addEventListener("dragleave", handleLeave);
  element.addEventListener("drop", handleDrop);

  return () => {
    element.removeEventListener("dragover", handleOver);
    element.removeEventListener("dragleave", handleLeave);
    element.removeEventListener("drop", handleDrop);
    handlers.onLeave();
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
  let edge: DropEdge | null = null;
  const setEdge = (next: DropEdge | null) => {
    if (edge !== next) {
      edge = next;
      options.onEdgeChange(next);
    }
  };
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
        setEdge(null);
        return;
      }
      acceptDragEvent(event);
      setEdge(computeDropEdge(el, event, options.axis));
    },
    onLeave: () => setEdge(null),
    onDrop: (el, event, payload) => {
      const resolvedEdge = edge ?? computeDropEdge(el, event, options.axis);
      setEdge(null);
      if (!matches(payload)) return;
      completeDrop(event);
      options.onDrop(payload.key, resolvedEdge);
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
  let projectHover = false;
  let tabEdge: DropEdge | null = null;
  const setHover = (next: boolean) => {
    if (projectHover !== next) {
      projectHover = next;
      options.onProjectHoverChange(next);
    }
  };
  const setEdge = (next: DropEdge | null) => {
    if (tabEdge !== next) {
      tabEdge = next;
      options.onTabReorderEdgeChange(next);
    }
  };
  const canAcceptTab = (payload: ActiveDragPayload) =>
    payload.kind === "tab" && options.isCustom && payload.key !== options.tabId;

  return attachWebDropListeners(node, {
    onDragOver: (el, event, payload) => {
      if (!payload) return;
      if (payload.kind === "project") {
        acceptDragEvent(event);
        setEdge(null);
        setHover(true);
      } else if (canAcceptTab(payload)) {
        acceptDragEvent(event);
        setHover(false);
        setEdge(computeDropEdge(el, event, "horizontal"));
      }
    },
    onLeave: () => {
      setHover(false);
      setEdge(null);
    },
    onDrop: (el, event, payload) => {
      const resolvedEdge = tabEdge ?? computeDropEdge(el, event, "horizontal");
      setHover(false);
      setEdge(null);
      if (!payload) return;
      if (payload.kind === "project") {
        completeDrop(event);
        options.onDropProject(payload.key);
      } else if (canAcceptTab(payload)) {
        completeDrop(event);
        options.onDropTab(payload.key, resolvedEdge);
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

  const handler = (event: {
    clientX: number;
    clientY: number;
    preventDefault(): void;
    stopPropagation(): void;
  }) => {
    if (activeDrag !== null) return;
    event.preventDefault();
    event.stopPropagation();
    onContextMenu({ x: event.clientX, y: event.clientY, width: 0, height: 0 });
  };

  element.addEventListener("contextmenu", handler);
  return () => element.removeEventListener("contextmenu", handler);
}

export function attachWebHover(
  node: unknown,
  onHoverChange: (hovered: boolean) => void,
): () => void {
  const element = asWebElement(node);
  if (!element) return NOOP;

  const enter = () => onHoverChange(true);
  const leave = () => onHoverChange(false);
  element.addEventListener("mouseenter", enter);
  element.addEventListener("mouseleave", leave);
  return () => {
    element.removeEventListener("mouseenter", enter);
    element.removeEventListener("mouseleave", leave);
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
