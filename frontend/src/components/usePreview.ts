import { useLayoutEffect } from "react";

// Prefer a nearby free space in the diagram, keeping the nodes clickable.
export function usePreview(
  selected: number | undefined,
  service: number,
  hidden: boolean,
) {
  useLayoutEffect(() => {
    const board = document.querySelector<HTMLElement>(".board");
    const card = board?.querySelector<HTMLElement>(".preview");
    const target = board?.querySelector(".chosen");
    if (!board || !card || !target || hidden) return;
    function place() {
      if (!board || !card || !target || !card.offsetWidth) return;
      const area = board.getBoundingClientRect(),
        t = target.getBoundingClientRect();
      const obstacles = Array.from(
        board.querySelectorAll(".node,.node span,.node sup,.hub"),
      )
        .map((el) => el.getBoundingClientRect())
        .filter((r) => r.width);
      const cx = t.x + t.width / 2,
        cy = t.y + t.height / 2;
      const w = card.offsetWidth,
        h = card.offsetHeight;
      let best = Infinity;
      for (let x = area.left; x + w <= area.right; x += 6) {
        for (let y = area.top; y + h <= area.bottom; y += 6) {
          const distance = Math.hypot(cx - x - w / 2, cy - y - h / 2);
          if (distance >= best) continue;
          const penalty = obstacles.some(
            (r) =>
              x < r.right + 12 &&
              x + w > r.left - 12 &&
              y < r.bottom + 12 &&
              y + h > r.top - 12,
          )
            ? 1000
            : 0;
          if (distance + penalty < best) {
            best = distance + penalty;
            card.style.left = x - area.left + "px";
            card.style.top = y - area.top + "px";
          }
        }
      }
      card.style.visibility = best < 1000 ? "visible" : "hidden";
    }
    place();
    const observer = new ResizeObserver(place);
    observer.observe(board);
    observer.observe(card);
    return () => observer.disconnect();
  }, [selected, service, hidden]);
}
