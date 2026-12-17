import { useAtomValue } from "@effect/atom-react";
import type { FaceParams, Side } from "@exhuman/contracts";
import { RotateCcw, SlidersHorizontal } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ControlGroup, GroupReset } from "~/components/inspector/ControlGroup";
import { scrollPanelToTop } from "~/components/inspector/panelScroll";
import { HeaderAction, SectionControls, SectionFrame } from "~/components/inspector/SectionFrame";
import { useSectionRead } from "~/components/inspector/scope";
import { SidePicker } from "~/components/inspector/Segments";
import {
  FilterChips,
  NoMatches,
  SearchField,
  Toolbar,
  ToolbarTabs,
} from "~/components/inspector/Toolbar";
import { useTouched, type Touched } from "~/components/inspector/touched";
import { useAction } from "~/components/inspector/useAction";
import { useSteps } from "~/components/inspector/useSteps";
import { Tabs, TabsContent } from "~/components/ui/tabs";
import { Toggle } from "~/components/ui/toggle";
import { outsideBySectionAtom } from "~/state/events";
import { ExpressionPresets } from "./ExpressionPresets";
import { FaceRow } from "./FaceRow";
import { GazePad } from "./GazePad";
import {
  currentExpression,
  FACE_KINDS,
  faceControls,
  faceValues,
  groupFace,
  isSet,
  resetFace,
  visibleGroups,
  type FaceControl,
  type FaceGroup,
  type FaceView,
} from "./model";

function FaceGroupPanel({
  group,
  side,
  touched,
  searching,
}: {
  readonly group: FaceGroup;
  readonly side: Side;
  readonly touched: Touched;
  readonly searching: boolean;
}) {
  const action = useAction(`face:${group.id}:reset`);
  const set = group.controls.filter(isSet);
  const reset = resetFace(set);
  return (
    <ControlGroup
      title={group.name}
      context={searching ? FACE_KINDS.find((entry) => entry.id === group.kind)?.label : undefined}
      meta={set.length > 0 ? `${set.length} of ${group.controls.length} set` : undefined}
      touched={touched.at(...group.controls.map((control) => control.id))}
      problem={action.problem}
      action={
        reset === undefined ? undefined : (
          <GroupReset
            disabled={action.pending !== undefined}
            onReset={() => void action.run(reset)}
          />
        )
      }
    >
      {group.controls.map((control) => (
        <FaceRow key={control.id} control={control} side={side} touched={touched.at(control.id)} />
      ))}
    </ControlGroup>
  );
}

const marksFor = (controls: ReadonlyArray<FaceControl>, view: FaceView) =>
  groupFace(controls.filter((control) => control.kind === view.kind)).map((group) => ({
    name: group.name,
    marked: group.controls.some(isSet),
  }));

const EVERYTHING = { group: undefined, query: "", onlySet: false } as const;

function FaceContent({
  controls,
  expression,
  session,
}: {
  readonly controls: ReadonlyArray<FaceControl>;
  readonly expression: FaceParams["expression"];
  readonly session: string;
}) {
  const outside = useAtomValue(outsideBySectionAtom(session)).face;
  const steps = useSteps(session);
  const values = useMemo(() => faceValues(controls), [controls]);
  const touched = useTouched(values, outside);
  const [view, setView] = useState<FaceView>({ kind: "shape", ...EVERYTHING });
  const [side, setSide] = useState<Side>("both");
  const root = useRef<HTMLDivElement>(null);
  const look = (next: Partial<FaceView>) => {
    setView({ ...view, ...next });
    scrollPanelToTop(root.current);
  };

  const searching = view.query.trim() !== "";
  const groups = visibleGroups(controls, view);
  const named = new Map(controls.map((control) => [control.id, control]));
  const filters = marksFor(controls, view);
  const showPresets =
    expression !== undefined &&
    view.kind === "expression" &&
    view.group === undefined &&
    !searching &&
    !view.onlySet;

  return (
    <SectionControls
      root={root}
      outside={outside}
      touched={touched}
      names={touched.latest.flatMap((id) => named.get(id)?.label ?? [])}
      onReveal={(reveal, id) => {
        const kind = named.get(id)?.kind;
        if (kind === undefined) return;
        flushSync(() => setView({ kind, ...EVERYTHING }));
        reveal();
      }}
    >
      <Tabs
        value={view.kind}
        onValueChange={(next) => {
          const kind = FACE_KINDS.find((entry) => entry.id === next)?.id;
          if (kind !== undefined) look({ kind, group: undefined, query: "" });
        }}
        className="flex flex-col gap-0"
      >
        <Toolbar>
          <ToolbarTabs
            tabs={FACE_KINDS.map((kind) => ({
              ...kind,
              count: controls.filter((control) => control.kind === kind.id).length,
              touched:
                kind.id !== view.kind && touched.any.some((id) => named.get(id)?.kind === kind.id),
            }))}
          />
          <div className="flex items-center gap-1.5">
            <SearchField
              label="Find a face control"
              value={view.query}
              onSearch={(query) => look({ query })}
            />
            <Toggle
              size="sm"
              variant="outline"
              pressed={view.onlySet}
              onPressedChange={(onlySet) => look({ onlySet })}
              aria-label="Show only controls that are set"
              title="Show only controls that are set"
            >
              <SlidersHorizontal />
              Set
            </Toggle>
            {view.kind === "anatomy" || searching ? (
              <SidePicker label="Anatomy side" side={side} onSide={setSide} />
            ) : null}
          </div>
          {searching || filters.length < 2 ? null : (
            <FilterChips
              label="Region"
              filters={filters}
              value={view.group}
              onFilter={(group) => look({ group })}
            />
          )}
        </Toolbar>
        <TabsContent value={view.kind}>
          {showPresets ? (
            <>
              <ControlGroup title="Preset">
                <ExpressionPresets
                  presets={expression.presets}
                  current={currentExpression(controls, steps)}
                />
              </ControlGroup>
              <ControlGroup title="Gaze">
                <GazePad gaze={expression.gaze} />
              </ControlGroup>
            </>
          ) : null}
          {groups.map((group) => (
            <FaceGroupPanel
              key={group.id}
              group={group}
              side={side}
              touched={touched}
              searching={searching}
            />
          ))}
          {groups.length === 0 ? (
            <NoMatches onClear={() => look(EVERYTHING)}>
              {searching
                ? `No face control matches “${view.query.trim()}”.`
                : "Nothing is set here yet."}
            </NoMatches>
          ) : null}
        </TabsContent>
      </Tabs>
    </SectionControls>
  );
}

export function FaceSection({ session }: { readonly session: string }) {
  const read = useSectionRead("face.params", {}, session);
  const params = read.output;
  const controls = useMemo(() => (params === undefined ? [] : faceControls(params)), [params]);
  return (
    <SectionFrame
      sectionId="face"
      session={session}
      read={read}
      meta={
        params === undefined
          ? undefined
          : `${controls.length} controls, ${controls.filter(isSet).length} set`
      }
      actions={<HeaderAction icon={RotateCcw} label="Reset face" call={resetFace(controls)} />}
    >
      {params !== undefined ? (
        <FaceContent controls={controls} expression={params.expression} session={session} />
      ) : null}
    </SectionFrame>
  );
}
