import { useAtomValue } from "@effect/atom-react";
import type { LookParams } from "@exhuman/contracts";
import { AsyncResult } from "effect/reactivity";
import { ChevronRight } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ControlGroup } from "~/components/face/controls/ControlGroup";
import { ControlToolbar } from "~/components/face/controls/ControlToolbar";
import { OutsideBanner } from "~/components/face/controls/OutsideBanner";
import { revealControl, scrollPanelToTop } from "~/components/face/controls/panelScroll";
import { ParamsFailure } from "~/components/face/controls/ParamsFailure";
import { touchedBy, useTouched, type Values } from "~/components/face/controls/touched";
import { useAction } from "~/components/face/controls/useControl";
import { useSteps } from "~/components/face/controls/useSteps";
import { Button } from "~/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "~/components/ui/collapsible";
import { Tabs, TabsContent } from "~/components/ui/tabs";
import { useQuery } from "~/hooks/useCommand";
import { PlaceholderRows, SectionPanel } from "~/shell/SectionPanel";
import { outsideBySectionAtom } from "~/state/events";
import { lookBaselineAtom } from "./baseline";
import { EyePresets } from "./EyePresets";
import { LookRow } from "./LookRow";
import {
  currentEyePreset,
  currentFinish,
  EXTRA_LABELS,
  findLook,
  groupLook,
  isWorn,
  LOOK_TABS,
  lookControls,
  lookValues,
  revertLook,
  TONE_GROUP,
  wasEdited,
  type LookControl,
  type LookGroup,
  type LookTab,
} from "./model";
import { FinishPicker, SurfacePicker, ToneSwatches } from "./TonePicker";

interface RowsContext {
  readonly session: string;
  readonly tone: string;
  readonly baseline: Values | undefined;
  readonly touched: Readonly<Record<string, number>>;
}

function Rows({
  controls,
  context,
}: {
  readonly controls: ReadonlyArray<LookControl>;
  readonly context: RowsContext;
}) {
  return controls.map((control) => (
    <LookRow
      key={control.id}
      control={control}
      session={context.session}
      tone={context.tone}
      baselines={context.baseline}
      touchedSeq={context.touched[control.id]}
    />
  ));
}

function LookGroupPanel({
  group,
  context,
  searching,
}: {
  readonly group: LookGroup;
  readonly context: RowsContext;
  readonly searching: boolean;
}) {
  const { run, error } = useAction(`look:${group.id}:revert`, context.session);
  const revert = revertLook(group.controls, context.baseline);
  const edited = group.controls.filter((control) => wasEdited(control, context.baseline)).length;
  const main = group.controls.filter(
    (control) => control._tag === "Toggle" || control._tag === "Choice",
  );
  const rest = group.controls.filter(
    (control) => control._tag !== "Toggle" && control._tag !== "Choice",
  );
  const worn = isWorn(group);
  const changed = rest.some((control) => context.touched[control.id] !== undefined);
  const [open, setOpen] = useState<boolean | undefined>(undefined);
  return (
    <ControlGroup
      title={group.name}
      context={searching ? LOOK_TABS.find((entry) => entry.id === group.tab)?.label : undefined}
      meta={edited > 0 ? `${edited} edited` : undefined}
      reset={revert === undefined ? undefined : { label: "Put back", run: () => void run(revert) }}
      error={error}
    >
      {group.tab === "makeup" && !searching ? (
        <>
          <Rows controls={main} context={context} />
          <Collapsible
            open={open ?? (worn || changed)}
            onOpenChange={setOpen}
            className="group/settings"
          >
            <CollapsibleTrigger className="flex h-6 items-center gap-1 text-2xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50">
              <ChevronRight className="size-3 transition-transform group-data-[open]/settings:rotate-90" />
              {worn ? "Settings" : "Settings, not worn"}
            </CollapsibleTrigger>
            <CollapsibleContent>
              <Rows controls={rest} context={context} />
            </CollapsibleContent>
          </Collapsible>
        </>
      ) : (
        <Rows controls={group.controls} context={context} />
      )}
    </ControlGroup>
  );
}

function LookContent({
  params,
  controls,
  session,
}: {
  readonly params: LookParams;
  readonly controls: ReadonlyArray<LookControl>;
  readonly session: string;
}) {
  const outside = useAtomValue(outsideBySectionAtom(session)).look;
  const baseline = useAtomValue(lookBaselineAtom(session));
  const steps = useSteps(session);
  const values = useMemo(() => lookValues(params), [params]);
  const touched = useTouched(values, outside);
  const [tab, setTab] = useState<LookTab>("skin");
  const [region, setRegion] = useState<string | undefined>(undefined);
  const [query, setQuery] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const top = () => scrollPanelToTop(root.current);

  const context: RowsContext = { session, tone: params.skin?.tone ?? "#000000", baseline, touched };
  const searching = query.trim() !== "";
  const tabGroups = groupLook(controls.filter((control) => control.tab === tab));
  const groups = searching
    ? findLook(controls, query)
    : tabGroups.filter((group) => region === undefined || group.name === region);
  const touchedIds = Object.keys(touched);
  const latest = touchedBy(touched, outside);
  const [firstTouched] = latest;
  const labelOf = (id: string) => {
    const control = controls.find((entry) => entry.id === id);
    if (control === undefined) return EXTRA_LABELS[id] ?? id;
    return control.tab === "makeup" ? `${control.group} ${control.label}` : control.label;
  };

  const show = (id: string) => {
    const next = LOOK_TABS.find((entry) => id.startsWith(`${entry.id}:`))?.id ?? "skin";
    flushSync(() => {
      setTab(next);
      setRegion(undefined);
      setQuery("");
    });
    revealControl(root.current, id);
  };

  return (
    <Tabs
      ref={root}
      data-horizontal
      value={tab}
      onValueChange={(next) => {
        const picked = LOOK_TABS.find((entry) => entry.id === next)?.id;
        if (picked === undefined) return;
        setTab(picked);
        setRegion(undefined);
        setQuery("");
        top();
      }}
      className="flex flex-col gap-0"
    >
      <ControlToolbar
        tabs={LOOK_TABS.map((entry) => ({
          ...entry,
          touched: entry.id !== tab && touchedIds.some((id) => id.startsWith(`${entry.id}:`)),
        }))}
        query={query}
        onQuery={(next) => {
          setQuery(next);
          top();
        }}
        searchLabel="Find a skin, eye or makeup control"
        groups={
          tab === "skin"
            ? tabGroups.map((group) => ({
                name: group.name,
                marked: group.controls.some((control) => wasEdited(control, baseline)),
              }))
            : []
        }
        group={region}
        onGroup={(next) => {
          setRegion(next);
          top();
        }}
        banner={
          outside !== undefined ? (
            <OutsideBanner
              change={outside}
              names={latest.map(labelOf)}
              onShow={firstTouched === undefined ? undefined : () => show(firstTouched)}
            />
          ) : null
        }
      />
      <TabsContent value={tab}>
        {!searching && tab === "eyes" && params.eyes !== undefined ? (
          <ControlGroup title="Presets">
            <EyePresets
              eyes={params.eyes}
              current={currentEyePreset(params.eyes, steps)}
              session={session}
            />
          </ControlGroup>
        ) : null}
        {groups.map((group) =>
          !searching && group.name === TONE_GROUP && params.skin !== undefined ? (
            <ControlGroup key={group.id} title={group.name}>
              <div className="flex flex-col gap-2 pt-0.5">
                <ToneSwatches skin={params.skin} session={session} />
                <Rows controls={group.controls} context={context} />
                <FinishPicker
                  finishes={params.skin.finishes}
                  current={currentFinish(steps)}
                  session={session}
                />
                <SurfacePicker skin={params.skin} session={session} />
              </div>
            </ControlGroup>
          ) : (
            <LookGroupPanel key={group.id} group={group} context={context} searching={searching} />
          ),
        )}
        {groups.length === 0 ? (
          <div className="flex flex-col items-start gap-2 p-3 text-xs text-muted-foreground">
            {`Nothing matches “${query.trim()}”.`}
            <Button variant="outline" size="sm" onClick={() => setQuery("")}>
              Show all controls
            </Button>
          </div>
        ) : null}
      </TabsContent>
    </Tabs>
  );
}

export function LookSection({ session }: { readonly session: string }) {
  const result = useQuery("look.params", {}, session);
  const params = AsyncResult.isSuccess(result) ? result.value.output : undefined;
  const controls = useMemo(
    () => (params === undefined ? undefined : lookControls(params)),
    [params],
  );
  if (AsyncResult.isFailure(result)) {
    return (
      <ParamsFailure cause={result.cause} sectionId="look" title="Skin & eyes" session={session} />
    );
  }
  return (
    <SectionPanel
      title="Skin & eyes"
      meta={controls === undefined ? undefined : `${controls.length} controls`}
    >
      {params === undefined || controls === undefined ? (
        <PlaceholderRows count={10} />
      ) : (
        <LookContent params={params} controls={controls} session={session} />
      )}
    </SectionPanel>
  );
}
