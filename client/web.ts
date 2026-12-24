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

interface WebDataTransfer {
  effectAllowed?: string;
  dropEffect?: string;
  setData(format: string, data: string): void;
  getData(format: string): string;
}

interface WebDragEvent {
  clientX: number;
  clientY: number;
  dataTransfer?: WebDataTransfer | null;
  preventDefault(): void;
  stopPropagation(): void;
}

interface WebContextMenuEvent {
  clientX: number;
  clientY: number;
  preventDefault(): void;
  stopPropagation(): void;
}

interface WebDomElement {
  draggable: boolean;
  getBoundingClientRect(): WebRect;
  addEventListener(type: string, listener: (event: WebDragEvent) => void): void;
  removeEventListener(type: string, listener: (event: WebDragEvent) => void): void;
}

interface WebContextElement {
  addEventListener(type: string, listener: (event: WebContextMenuEvent) => void): void;
  removeEventListener(type: string, listener: (event: WebContextMenuEvent) => void): void;
}

interface WebFocusableInput {
  value?: string;
  focus?(): void;
  select?(): void;
  setSelectionRange?(start: number, end: number): void;
}

const MIME_TYPE = "application/x-paseo-tabbed-drag";

let activeDrag: ActiveDragPayload | null = null;
let lastDragEndAt = 0;

function matchesPayload(
  a: ActiveDragPayload | null,
  b: ActiveDragPayload,
): boolean {
  return a !== null && a.kind === b.kind && a.key === b.key && a.scopeKey === b.scopeKey;
}

export function isWebDragActiveOrRecent(): boolean {
  return Platform.OS === "web" && (activeDrag !== null || Date.now() - lastDragEndAt < 180);
}

export function getWebElementRect(node: unknown): WebAnchorRect | null {
  if (Platform.OS !== "web" || !node || typeof node !== "object") return null;
  const candidate = node as { getBoundingClientRect?: () => WebRect };
  if (typeof candidate.getBoundingClientRect !== "function") return null;
  try {
    const rect = candidate.getBoundingClientRect();
    return {
      x: rect.left,
      y: rect.top,
      width: rect.width,
      height: rect.height,
    };
  } catch {
    return null;
  }
}

export function focusWebInputAndSelect(node: unknown): void {
  if (Platform.OS !== "web" || !node || typeof node !== "object") return;
  const input = node as WebFocusableInput;
  try {
    if (typeof input.focus === "function") {
      input.focus();
    }
    if (typeof input.select === "function") {
      input.select();
    } else if (typeof input.setSelectionRange === "function" && typeof input.value === "string") {
      input.setSelectionRange(0, input.value.length);
    }
  } catch {
    // Ignore focus/selection errors on detached inputs.
  }
}

function asWebDomElement(node: unknown): WebDomElement | null {
  if (!node || typeof node !== "object") return null;
  const candidate = node as Partial<WebDomElement>;
  if (
    typeof candidate.addEventListener === "function" &&
    typeof candidate.removeEventListener === "function" &&
    typeof candidate.getBoundingClientRect === "function"
  ) {
    return candidate as WebDomElement;
  }
  return null;
}

function asWebContextElement(node: unknown): WebContextElement | null {
  if (!node || typeof node !== "object") return null;
  const candidate = node as Partial<WebContextElement>;
  if (
    typeof candidate.addEventListener === "function" &&
    typeof candidate.removeEventListener === "function"
  ) {
    return candidate as WebContextElement;
  }
  return null;
}

function readDragPayload(event: WebDragEvent): ActiveDragPayload | null {
  if (activeDrag) return activeDrag;
  if (!event.dataTransfer) return null;
  try {
    const raw = event.dataTransfer.getData(MIME_TYPE);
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

export function attachWebDraggable(
  node: unknown,
  payload: ActiveDragPayload,
  callbacks: {
    onDragStart?: (payload: ActiveDragPayload) => void;
    onDragEnd?: () => void;
  },
): () => void {
  if (Platform.OS !== "web") {
    return () => {};
  }

  const element = asWebDomElement(node);
  if (!element) {
    return () => {};
  }

  let draggingThisElement = false;

  const handleDragStart = (event: WebDragEvent) => {
    event.stopPropagation();
    draggingThisElement = true;
    activeDrag = payload;
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = "move";
      try {
        event.dataTransfer.setData(MIME_TYPE, JSON.stringify(payload));
        event.dataTransfer.setData("text/plain", payload.key);
      } catch {
        // Module-level fallback covers restricted dataTransfer environments.
      }
    }
    callbacks.onDragStart?.(payload);
  };

  const handleDragEnd = () => {
    draggingThisElement = false;
    if (matchesPayload(activeDrag, payload)) {
      activeDrag = null;
    }
    lastDragEndAt = Date.now();
    callbacks.onDragEnd?.();
  };

  element.draggable = true;
  element.addEventListener("dragstart", handleDragStart);
  element.addEventListener("dragend", handleDragEnd);

  return () => {
    element.removeEventListener("dragstart", handleDragStart);
    element.removeEventListener("dragend", handleDragEnd);
    element.draggable = false;
    if (draggingThisElement || matchesPayload(activeDrag, payload)) {
      const wasDragging = draggingThisElement;
      draggingThisElement = false;
      if (matchesPayload(activeDrag, payload)) {
        activeDrag = null;
      }
      lastDragEndAt = 0;
      if (wasDragging) {
        callbacks.onDragEnd?.();
      }
    }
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
  if (Platform.OS !== "web") {
    return () => {};
  }

  const element = asWebDomElement(node);
  if (!element) {
    return () => {};
  }

  let currentEdge: DropEdge | null = null;

  const setEdge = (edge: DropEdge | null) => {
    if (currentEdge !== edge) {
      currentEdge = edge;
      options.onEdgeChange(edge);
    }
  };

  const matches = (payload: ActiveDragPayload | null): payload is ActiveDragPayload => {
    if (!payload) return false;
    if (payload.kind !== options.acceptKind) return false;
    if (payload.key === options.selfKey) return false;
    if (options.scopeKey && payload.scopeKey !== options.scopeKey) return false;
    return true;
  };

  const computeEdge = (event: WebDragEvent): DropEdge => {
    const rect = element.getBoundingClientRect();
    if (options.axis === "horizontal") {
      return event.clientX < rect.left + rect.width / 2 ? "before" : "after";
    }
    return event.clientY < rect.top + rect.height / 2 ? "before" : "after";
  };

  const handleDragOver = (event: WebDragEvent) => {
    const payload = readDragPayload(event);
    if (!matches(payload)) {
      setEdge(null);
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = "move";
    }
    setEdge(computeEdge(event));
  };

  const handleDragLeave = (event: WebDragEvent) => {
    const rect = element.getBoundingClientRect();
    const outside =
      event.clientX <= rect.left ||
      event.clientX >= rect.left + rect.width ||
      event.clientY <= rect.top ||
      event.clientY >= rect.top + rect.height;
    if (outside) {
      setEdge(null);
    }
  };

  const handleDrop = (event: WebDragEvent) => {
    const payload = readDragPayload(event);
    const edge = currentEdge ?? computeEdge(event);
    setEdge(null);
    if (!matches(payload)) return;
    event.preventDefault();
    event.stopPropagation();
    activeDrag = null;
    lastDragEndAt = Date.now();
    options.onDrop(payload.key, edge);
  };

  element.addEventListener("dragover", handleDragOver);
  element.addEventListener("dragleave", handleDragLeave);
  element.addEventListener("drop", handleDrop);

  return () => {
    element.removeEventListener("dragover", handleDragOver);
    element.removeEventListener("dragleave", handleDragLeave);
    element.removeEventListener("drop", handleDrop);
    setEdge(null);
  };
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
  if (Platform.OS !== "web") {
    return () => {};
  }

  const element = asWebDomElement(node);
  if (!element) {
    return () => {};
  }

  let projectHover = false;
  let tabEdge: DropEdge | null = null;

  const setProjectHover = (next: boolean) => {
    if (projectHover !== next) {
      projectHover = next;
      options.onProjectHoverChange(next);
    }
  };

  const setTabEdge = (next: DropEdge | null) => {
    if (tabEdge !== next) {
      tabEdge = next;
      options.onTabReorderEdgeChange(next);
    }
  };

  const computeEdge = (event: WebDragEvent): DropEdge => {
    const rect = element.getBoundingClientRect();
    return event.clientX < rect.left + rect.width / 2 ? "before" : "after";
  };

  const handleDragOver = (event: WebDragEvent) => {
    const payload = readDragPayload(event);
    if (!payload) return;

    if (payload.kind === "project") {
      event.preventDefault();
      event.stopPropagation();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
      setTabEdge(null);
      setProjectHover(true);
      return;
    }

    if (payload.kind === "tab" && options.isCustom && payload.key !== options.tabId) {
      event.preventDefault();
      event.stopPropagation();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
      setProjectHover(false);
      setTabEdge(computeEdge(event));
    }
  };

  const handleDragLeave = (event: WebDragEvent) => {
    const rect = element.getBoundingClientRect();
    const outside =
      event.clientX <= rect.left ||
      event.clientX >= rect.left + rect.width ||
      event.clientY <= rect.top ||
      event.clientY >= rect.top + rect.height;
    if (outside) {
      setProjectHover(false);
      setTabEdge(null);
    }
  };

  const handleDrop = (event: WebDragEvent) => {
    const payload = readDragPayload(event);
    const resolvedTabEdge = tabEdge ?? computeEdge(event);
    setProjectHover(false);
    setTabEdge(null);
    if (!payload) return;

    if (payload.kind === "project") {
      event.preventDefault();
      event.stopPropagation();
      activeDrag = null;
      lastDragEndAt = Date.now();
      options.onDropProject(payload.key);
      return;
    }

    if (payload.kind === "tab" && options.isCustom && payload.key !== options.tabId) {
      event.preventDefault();
      event.stopPropagation();
      activeDrag = null;
      lastDragEndAt = Date.now();
      options.onDropTab(payload.key, resolvedTabEdge);
    }
  };

  element.addEventListener("dragover", handleDragOver);
  element.addEventListener("dragleave", handleDragLeave);
  element.addEventListener("drop", handleDrop);

  return () => {
    element.removeEventListener("dragover", handleDragOver);
    element.removeEventListener("dragleave", handleDragLeave);
    element.removeEventListener("drop", handleDrop);
    setProjectHover(false);
    setTabEdge(null);
  };
}

export function attachWebContextMenu(
  node: unknown,
  onContextMenu: (anchor: WebAnchorRect) => void,
): () => void {
  if (Platform.OS !== "web") {
    return () => {};
  }

  const element = asWebContextElement(node);
  if (!element) {
    return () => {};
  }

  const handleContextMenu = (event: WebContextMenuEvent) => {
    if (activeDrag !== null) return;
    event.preventDefault();
    event.stopPropagation();
    onContextMenu({ x: event.clientX, y: event.clientY, width: 0, height: 0 });
  };

  element.addEventListener("contextmenu", handleContextMenu);
  return () => {
    element.removeEventListener("contextmenu", handleContextMenu);
  };
}
