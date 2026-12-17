import { useAtomValue } from "@effect/atom-react";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "~/components/ui/tooltip";
import { cn } from "~/lib/utils";
import { SECTIONS } from "~/shell/sections";
import { lastOutsideChangeAtom } from "~/state/events";
import { sectionForPath, type SectionId } from "~/state/eventLog";

export function Rail({
  session,
  active,
}: {
  readonly session: string;
  readonly active: string | undefined;
}) {
  const outside = useAtomValue(lastOutsideChangeAtom(session));
  const [seen, setSeen] = useState<Partial<Record<SectionId, number>>>({});
  const touched = new Set(
    (outside?.changed ?? []).flatMap((path) => {
      const section = sectionForPath(path);
      return section === undefined ? [] : [section];
    }),
  );

  const markSeen = (section: SectionId) => {
    if (outside === undefined) return;
    setSeen((current) => {
      const next = { ...current, [section]: outside.seq };
      const leaving = SECTIONS.find((entry) => entry.id === active);
      return leaving === undefined ? next : { ...next, [leaving.id]: outside.seq };
    });
  };

  return (
    <nav
      aria-label="Sections"
      className="flex flex-col items-stretch gap-0.5 border-r bg-card px-1 py-1.5"
    >
      {SECTIONS.map((section) => {
        const Icon = section.icon;
        const isActive = section.id === active;
        const fresh =
          outside !== undefined &&
          touched.has(section.id) &&
          !isActive &&
          (seen[section.id] ?? -1) < outside.seq;
        const link =
          section.id === "body" ? (
            <Link to="/s/$session/body" params={{ session }} onClick={() => markSeen(section.id)} />
          ) : (
            <Link
              to="/s/$session/$section"
              params={{ session, section: section.id }}
              onClick={() => markSeen(section.id)}
            />
          );
        return (
          <Tooltip key={section.id}>
            <TooltipTrigger
              render={link}
              aria-current={isActive ? "page" : undefined}
              className={cn(
                "relative flex flex-col items-center gap-0.5 rounded-md px-0.5 pt-1.5 pb-1 text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40",
                isActive && "bg-accent text-foreground",
              )}
            >
              {isActive ? (
                <span
                  aria-hidden
                  className="absolute inset-y-1.5 -left-1 w-0.5 rounded-full bg-tape"
                />
              ) : null}
              <Icon className="size-4" strokeWidth={1.75} />
              <span className="max-w-full truncate text-[0.625rem] leading-tight">
                {section.id === "look" ? "Skin" : section.label}
              </span>
              {fresh ? (
                <span
                  aria-label="Changed elsewhere"
                  className="absolute top-1 right-1.5 size-1.5 rounded-full bg-source-mcp"
                />
              ) : null}
            </TooltipTrigger>
            <TooltipContent side="right">{section.label}</TooltipContent>
          </Tooltip>
        );
      })}
    </nav>
  );
}
