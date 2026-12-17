import { ChevronRight, Eye, EyeOff, X } from "lucide-react";
import { call } from "~/components/inspector/calls";
import { ProblemText, TouchFlash } from "~/components/inspector/Feedback";
import { humanize } from "~/components/inspector/numbers";
import { useAction } from "~/components/inspector/useAction";
import { Button } from "~/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "~/components/ui/collapsible";
import { Tooltip, TooltipContent, TooltipTrigger } from "~/components/ui/tooltip";
import { cn } from "~/lib/utils";
import { regionColor, type Garment } from "./clothing";
import { GarmentEditor, type GarmentEditorProps } from "./GarmentEditor";
import { GarmentPicture } from "./GarmentPicture";

export const wornControl = (id: string) => `worn.${id}`;

export function WornGarmentRow({
  garment,
  shown,
  open,
  onOpenChange,
  ...editor
}: GarmentEditorProps & {
  readonly garment: Garment;
  readonly shown: boolean;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}) {
  const { item, touched } = editor;
  const action = useAction(`worn:${item.id}`);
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
      data-control={wornControl(item.id)}
      data-garment={item.preset ?? item.type}
      data-visible={item.visible}
      render={<li className="relative border-b border-border/60 last:border-b-0" />}
    >
      <div className="relative -mx-1.5 flex items-center gap-1 rounded-md px-1.5 py-1">
        <TouchFlash seq={touched.under(`${item.id}/`)} />
        <CollapsibleTrigger
          aria-label={`${open ? "Close" : "Adjust"} ${item.name}`}
          className="relative flex min-w-0 flex-1 items-center gap-2 rounded-md py-0.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
        >
          <ChevronRight
            className={cn(
              "size-2.5 shrink-0 text-muted-foreground transition-transform",
              open && "rotate-90",
            )}
          />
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
              <span className="truncate">{detail.join(", ")}</span>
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
        </CollapsibleTrigger>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={item.visible ? `Hide ${item.name}` : `Show ${item.name}`}
                disabled={action.pending !== undefined}
                onClick={() =>
                  void action.run(
                    call("clothing.visible", { garment: item.id, visible: !item.visible }),
                  )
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
                disabled={action.pending !== undefined}
                onClick={() => void action.run(call("clothing.remove", { garment: item.id }))}
              />
            }
          >
            <X />
          </TooltipTrigger>
          <TooltipContent>Take off</TooltipContent>
        </Tooltip>
      </div>
      <ProblemText problem={action.problem} />
      <CollapsibleContent className="pb-1.5">
        <GarmentEditor {...editor} />
      </CollapsibleContent>
    </Collapsible>
  );
}
