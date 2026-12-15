export interface PointerPosition {
  x: number;
  y: number;
}

/**
 * Whether a mouseenter represents the pointer actually moving, as opposed
 * to the panel scrolling underneath a stationary pointer (which also fires
 * mouseenter on the rows/cards passing under the cursor). Synthetic
 * movement values are zero for scroll-driven enters; real movement either
 * reports nonzero movement deltas or arrives at a new position.
 */
export function hasRealPointerMovement(
  clientX: number,
  clientY: number,
  movementX: number,
  movementY: number,
  last: PointerPosition | null,
): boolean {
  if (Math.abs(movementX) > 0 || Math.abs(movementY) > 0) return true;
  if (!last) return true;
  return Math.hypot(clientX - last.x, clientY - last.y) > 8;
}
