import { ChevronRight, Eye, EyeOff, X } from "lucide-react";
import { Button } from "~/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "~/components/ui/collapsible";
import { Tooltip, TooltipContent, TooltipTrigger } from "~/components/ui/tooltip";
import { ControlError, TouchMark } from "~/components/hair/controls/TouchMark";
import { useAction } from "~/components/hair/controls/useAction";
import { humanize } from "~/components/hair/hair";
import { cn } from "~/lib/utils";
import { regionColor, type Garment } from "./clothing";
import { GarmentEditor, type GarmentEditorProps } from "./GarmentEditor";
import { GarmentPicture } from "./GarmentPicture";

export const wornRowId = (id: string) => `worn-${id}`;

export function WornGarmentRow({
  garment,
  shown,
  open,
  onOpenChange,
  touchedTick,
  ...editor
}: GarmentEditorProps & {
  readonly garment: Garment;
  readonly shown: boolean;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly touchedTick: number | undefined;
}) {
  const { item, session } = editor;
  const action = useAction(`worn:${item.id}`, session);
  const dimmed = !item.visible || !shown;
  const colors = [...new Set(item.regions.flatMap((region) => regionColor(item, region) ?? []))];
  const detail = [
    item.visible ? undefined : "Hidden",
    item.fabric === null ? undefined : humanize(item.fabric),
    item.fit ?? undefined,
  ].filter((part) => part !== undefined);
  return (
    <Collapsible
      open={open}
      onOpenChange={onOpenChange}
      id={wornRowId(item.id)}
      data-garment={item.preset ?? item.type}
      data-visible={item.visible}
      render={<li className="relative scroll-mt-2 border-b border-border/60 last:border-b-0" />}
    >
      <div className="relative -mx-1.5 flex items-center gap-1 rounded-md px-1.5 py-1">
        <TouchMark tick={touchedTick} />
        <CollapsibleTrigger
          aria-label={`${open ? "Close" : "Adjust"} ${item.name}`}
          className="relative flex min-w-0 flex-1 items-center gap-2 rounded-md py-0.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
        >
          <span
            className={cn(
              "grid size-9 shrink-0 place-items-center overflow-hidden rounded-sm bg-muted/60 p-0.5 ring-1 ring-border ring-inset",
              dimmed && "opacity-45",
            )}
          >
            <GarmentPicture garment={garment} color={item.color ?? undefined} />
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className={cn("truncate text-xs font-medium", dimmed && "text-muted-foreground")}>
              {item.name}
            </span>
            <span className="flex items-center gap-1.5 text-2xs text-muted-foreground">
              <span className="truncate">{detail.join(" · ")}</span>
              <span className="flex shrink-0 gap-0.5" aria-hidden>
                {colors.slice(0, 5).map((color) => (
                  <span
                    key={color}
                    className="size-2 rounded-full ring-1 ring-foreground/20 ring-inset"
                    style={{ backgroundColor: color }}
                  />
                ))}
              </span>
            </span>
          </span>
          <ChevronRight
            className={cn(
              "size-3.5 shrink-0 text-muted-foreground transition-transform",
              open && "rotate-90",
            )}
          />
        </CollapsibleTrigger>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={item.visible ? `Hide ${item.name}` : `Show ${item.name}`}
                disabled={action.pending}
                onClick={() =>
                  void action.run("clothing.visible", { garment: item.id, visible: !item.visible })
                }
              />
            }
          >
            {item.visible ? <Eye /> : <EyeOff />}
          </TooltipTrigger>
          <TooltipContent>{item.visible ? "Hide, keep in the outfit" : "Show"}</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Remove ${item.name}`}
                disabled={action.pending}
                onClick={() => void action.run("clothing.remove", { garment: item.id })}
              />
            }
          >
            <X />
          </TooltipTrigger>
          <TooltipContent>Take off</TooltipContent>
        </Tooltip>
      </div>
      <ControlError message={action.error} />
      <CollapsibleContent className="pb-2">
        <GarmentEditor {...editor} />
      </CollapsibleContent>
    </Collapsible>
  );
}
