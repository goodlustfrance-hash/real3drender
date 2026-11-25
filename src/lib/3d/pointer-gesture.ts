/** Distinguish a deliberate click/tap from orbit, pan or pinch (including a drag returning home). */
export class ScenePointerGesture {
  private pointers = new Set<number>();
  private candidate: { id: number; x: number; y: number; moved: boolean } | null = null;
  down(event: Pick<PointerEvent, "pointerId" | "clientX" | "clientY" | "button">) {
    this.pointers.add(event.pointerId);
    if (this.pointers.size > 1) { if (this.candidate) this.candidate.moved = true; return; }
    this.candidate = event.button === 0 ? { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false } : null;
  }
  move(event: Pick<PointerEvent, "pointerId" | "clientX" | "clientY">) {
    const candidate = this.candidate;
    if (candidate?.id === event.pointerId && Math.hypot(event.clientX - candidate.x, event.clientY - candidate.y) > 6) candidate.moved = true;
  }
  up(event: Pick<PointerEvent, "pointerId" | "clientX" | "clientY">): boolean {
    this.move(event);
    this.pointers.delete(event.pointerId);
    const accepted = this.candidate?.id === event.pointerId && !this.candidate.moved && this.pointers.size === 0;
    if (this.candidate?.id === event.pointerId) this.candidate = null;
    return Boolean(accepted);
  }
  cancel(pointerId: number) { this.pointers.delete(pointerId); this.candidate = null; }
}
