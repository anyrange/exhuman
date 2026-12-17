import { flushSync } from "react-dom";

const viewportOf = (node: Element | null) => node?.closest("[data-slot=scroll-area-viewport]");

export const scrollPanelToTop = (node: Element | null) => {
  viewportOf(node)?.scrollTo({ top: 0 });
};

const rowIn = (node: Element | null, id: string) =>
  node?.querySelector(`[data-control="${CSS.escape(id)}"]`) ?? null;

export const revealControl = (node: Element | null, id: string) => {
  if (rowIn(node, id) === null) {
    const folded = node?.querySelectorAll<HTMLElement>("[data-touched-fold][aria-expanded=false]");
    flushSync(() => folded?.forEach((trigger) => trigger.click()));
  }
  const row = rowIn(node, id);
  if (row === null) scrollPanelToTop(node);
  else row.scrollIntoView({ block: "center" });
};
