const viewportOf = (node: Element | null) => node?.closest("[data-slot=scroll-area-viewport]");

export const scrollPanelToTop = (node: Element | null) => {
  viewportOf(node)?.scrollTo({ top: 0 });
};

export const revealControl = (node: Element | null, id: string) => {
  const row = node?.querySelector(`[data-control="${CSS.escape(id)}"]`);
  if (row == null) scrollPanelToTop(node);
  else row.scrollIntoView({ block: "center" });
};
