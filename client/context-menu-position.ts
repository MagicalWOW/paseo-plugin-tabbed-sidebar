export interface AnchorRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MenuAnchor {
  rect: AnchorRect;
  align: "start" | "end";
  offset: number;
}

export function computeContextMenuPosition(input: {
  anchor: MenuAnchor;
  contentSize: { width: number; height: number };
  windowSize: { width: number; height: number };
}): { left: number; top: number; placement: "top" | "bottom" } {
  const EDGE_PADDING = 8;
  const { anchor, contentSize, windowSize } = input;
  const spaceTop = anchor.rect.y;
  const spaceBottom = windowSize.height - (anchor.rect.y + anchor.rect.height);

  const placement: "top" | "bottom" =
    spaceBottom < contentSize.height + anchor.offset + EDGE_PADDING && spaceTop > spaceBottom
      ? "top"
      : "bottom";

  const rawLeft =
    anchor.align === "end"
      ? anchor.rect.x + anchor.rect.width - contentSize.width
      : anchor.rect.x;
  const maxLeft = Math.max(EDGE_PADDING, windowSize.width - contentSize.width - EDGE_PADDING);
  const left = Math.max(EDGE_PADDING, Math.min(maxLeft, rawLeft));

  const rawTop =
    placement === "bottom"
      ? anchor.rect.y + anchor.rect.height + anchor.offset
      : anchor.rect.y - contentSize.height - anchor.offset;
  const maxTop = Math.max(EDGE_PADDING, windowSize.height - contentSize.height - EDGE_PADDING);
  const top = Math.max(EDGE_PADDING, Math.min(maxTop, rawTop));

  return { left, top, placement };
}
