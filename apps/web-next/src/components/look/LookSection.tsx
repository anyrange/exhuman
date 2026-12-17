import { useAtomValue } from "@effect/atom-react";
import type { LookParams } from "@exhuman/contracts";
import { useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ControlGroup, GroupReset } from "~/components/inspector/ControlGroup";
import { scrollPanelToTop } from "~/components/inspector/panelScroll";
import { SectionControls, SectionFrame } from "~/components/inspector/SectionFrame";
import { useSectionRead } from "~/components/inspector/scope";
import {
  FilterChips,
  NoMatches,
  SearchField,
  Toolbar,
  ToolbarTabs,
} from "~/components/inspector/Toolbar";
import { useTouched, type Touched, type Values } from "~/components/inspector/touched";
import { useAction } from "~/components/inspector/useAction";
import { useSteps } from "~/components/inspector/useSteps";
import { Tabs, TabsContent } from "~/components/ui/tabs";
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
  readonly tone: string;
  readonly baseline: Values | undefined;
  readonly touched: Touched;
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
      tone={context.tone}
      baselines={context.baseline}
      touched={context.touched.at(control.id)}
    />
  ));
}

const touchedIn = (controls: ReadonlyArray<LookControl>, { touched }: RowsContext) =>
  touched.at(...controls.map((control) => control.id));

function MakeupRows({
  group,
  context,
}: {
  readonly group: LookGroup;
  readonly context: RowsContext;
}) {
  const leads = (control: LookControl) => control._tag === "Toggle" || control._tag === "Choice";
  const rest = group.controls.filter((control) => !leads(control));
  const worn = isWorn(group);
  return (
    <>
      <Rows controls={group.controls.filter(leads)} context={context} />
      <ControlGroup
        key={worn ? "worn" : "off"}
        level="row"
        context={group.name}
        title="Settings"
        meta={worn ? undefined : "not worn"}
        defaultOpen={worn}
        touched={touchedIn(rest, context)}
      >
        <Rows controls={rest} context={context} />
      </ControlGroup>
    </>
  );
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
  const action = useAction(`look:${group.id}:revert`);
  const revert = revertLook(group.controls, context.baseline);
  const edited = group.controls.filter((control) => wasEdited(control, context.baseline)).length;
  return (
    <ControlGroup
      title={group.name}
      context={searching ? LOOK_TABS.find((entry) => entry.id === group.tab)?.label : undefined}
      meta={edited > 0 ? `${edited} edited` : undefined}
      touched={touchedIn(group.controls, context)}
      problem={action.problem}
      action={
        revert === undefined ? undefined : (
          <GroupReset
            label="Put back"
            disabled={action.pending !== undefined}
            onReset={() => void action.run(revert)}
          />
        )
      }
    >
      {group.tab === "makeup" && !searching ? (
        <MakeupRows group={group} context={context} />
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

  const context: RowsContext = { tone: params.skin?.tone ?? "#000000", baseline, touched };
  const searching = query.trim() !== "";
  const tabGroups = groupLook(controls.filter((control) => control.tab === tab));
  const groups = searching
    ? findLook(controls, query)
    : tabGroups.filter((group) => region === undefined || group.name === region);
  const nameOf = (id: string) => {
    const control = controls.find((entry) => entry.id === id);
    if (control === undefined) return EXTRA_LABELS[id] ?? id;
    return control.tab === "makeup"
      ? `${control.group} ${control.label.toLowerCase()}`
      : control.label;
  };
  const open = (next: LookTab) => {
    setTab(next);
    setRegion(undefined);
    setQuery("");
  };

  return (
    <SectionControls
      root={root}
      outside={outside}
      touched={touched}
      names={touched.latest.map(nameOf)}
      onReveal={(reveal, id) => {
        const next = LOOK_TABS.find((entry) => id.startsWith(`${entry.id}:`))?.id ?? "skin";
        flushSync(() => open(next));
        reveal();
      }}
    >
      <Tabs
        value={tab}
        onValueChange={(next) => {
          const picked = LOOK_TABS.find((entry) => entry.id === next)?.id;
          if (picked === undefined) return;
          open(picked);
          scrollPanelToTop(root.current);
        }}
        className="flex flex-col gap-0"
      >
        <Toolbar>
          <ToolbarTabs
            tabs={LOOK_TABS.map((entry) => ({
              ...entry,
              count: controls.filter((control) => control.tab === entry.id).length,
              touched: entry.id !== tab && touched.any.some((id) => id.startsWith(`${entry.id}:`)),
            }))}
          />
          <SearchField
            label="Find a skin, eye or makeup control"
            value={query}
            onSearch={(next) => {
              setQuery(next);
              scrollPanelToTop(root.current);
            }}
          />
          {searching || tabGroups.length < 2 ? null : (
            <FilterChips
              label="Group"
              filters={tabGroups.map((group) => ({
                name: group.name,
                marked: group.controls.some((control) => wasEdited(control, baseline)),
              }))}
              value={region}
              onFilter={(next) => {
                setRegion(next);
                scrollPanelToTop(root.current);
              }}
            />
          )}
        </Toolbar>
        <TabsContent value={tab}>
          {!searching && tab === "eyes" && params.eyes !== undefined ? (
            <ControlGroup title="Presets" touched={touched.at("eyes:source")}>
              <EyePresets
                eyes={params.eyes}
                current={currentEyePreset(params.eyes, steps)}
                touched={touched.at("eyes:source")}
              />
            </ControlGroup>
          ) : null}
          {groups.map((group) =>
            !searching && group.name === TONE_GROUP && params.skin !== undefined ? (
              <ControlGroup
                key={group.id}
                title={group.name}
                touched={touched.at("skin:tone", "skin:library")}
              >
                <ToneSwatches skin={params.skin} />
                <Rows controls={group.controls} context={context} />
                <FinishPicker finishes={params.skin.finishes} current={currentFinish(steps)} />
                <SurfacePicker skin={params.skin} touched={touched.at("skin:library")} />
              </ControlGroup>
            ) : (
              <LookGroupPanel
                key={group.id}
                group={group}
                context={context}
                searching={searching}
              />
            ),
          )}
          {groups.length === 0 ? (
            <NoMatches onClear={() => setQuery("")}>
              {`Nothing matches “${query.trim()}”.`}
            </NoMatches>
          ) : null}
        </TabsContent>
      </Tabs>
    </SectionControls>
  );
}

export function LookSection({ session }: { readonly session: string }) {
  const read = useSectionRead("look.params", {}, session);
  const params = read.output;
  const controls = useMemo(() => (params === undefined ? [] : lookControls(params)), [params]);
  const baseline = useAtomValue(lookBaselineAtom(session));
  const edited = controls.filter((control) => wasEdited(control, baseline)).length;
  return (
    <SectionFrame
      sectionId="look"
      session={session}
      read={read}
      meta={params === undefined ? undefined : `${controls.length} controls, ${edited} edited`}
    >
      {params !== undefined ? (
        <LookContent params={params} controls={controls} session={session} />
      ) : null}
    </SectionFrame>
  );
}
