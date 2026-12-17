import { useAtomValue } from "@effect/atom-react";
import type { FaceParams, Side } from "@exhuman/contracts";
import { AsyncResult } from "effect/reactivity";
import { RotateCcw, SlidersHorizontal } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Button } from "~/components/ui/button";
import { Tabs, TabsContent } from "~/components/ui/tabs";
import { Toggle } from "~/components/ui/toggle";
import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group";
import { useQuery } from "~/hooks/useCommand";
import { PlaceholderRows, SectionPanel } from "~/shell/SectionPanel";
import { outsideBySectionAtom } from "~/state/events";
import { ControlGroup } from "./controls/ControlGroup";
import { ControlToolbar } from "./controls/ControlToolbar";
import { OutsideBanner } from "./controls/OutsideBanner";
import { revealControl, scrollPanelToTop } from "./controls/panelScroll";
import { ParamsFailure } from "./controls/ParamsFailure";
import { touchedBy, useTouched } from "./controls/touched";
import { useAction } from "./controls/useControl";
import { useSteps } from "./controls/useSteps";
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

const SIDES: ReadonlyArray<{ readonly id: Side; readonly label: string; readonly name: string }> = [
  { id: "both", label: "L+R", name: "Edit both sides" },
  { id: "left", label: "L", name: "Edit the left side" },
  { id: "right", label: "R", name: "Edit the right side" },
];

function SidePicker({
  side,
  onSide,
}: {
  readonly side: Side;
  readonly onSide: (side: Side) => void;
}) {
  return (
    <ToggleGroup
      spacing={0}
      variant="outline"
      aria-label="Side"
      value={[side]}
      onValueChange={(next) => {
        const picked = SIDES.find((entry) => entry.id === next[0]);
        if (picked !== undefined) onSide(picked.id);
      }}
    >
      {SIDES.map((entry) => (
        <ToggleGroupItem key={entry.id} value={entry.id} aria-label={entry.name} title={entry.name}>
          {entry.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

function FaceGroupPanel({
  group,
  session,
  side,
  touched,
  searching,
}: {
  readonly group: FaceGroup;
  readonly session: string;
  readonly side: Side;
  readonly touched: Readonly<Record<string, number>>;
  readonly searching: boolean;
}) {
  const { run, error } = useAction(`face:${group.id}:reset`, session);
  const set = group.controls.filter(isSet);
  const reset = resetFace(set);
  return (
    <ControlGroup
      title={group.name}
      context={searching ? FACE_KINDS.find((entry) => entry.id === group.kind)?.label : undefined}
      meta={set.length > 0 ? `${set.length} of ${group.controls.length} set` : undefined}
      reset={reset === undefined ? undefined : { label: "Reset", run: () => void run(reset) }}
      error={error}
    >
      {group.controls.map((control) => (
        <FaceRow
          key={control.id}
          control={control}
          session={session}
          side={side}
          touchedSeq={touched[control.id]}
        />
      ))}
    </ControlGroup>
  );
}

const marksFor = (controls: ReadonlyArray<FaceControl>, view: FaceView) =>
  groupFace(controls.filter((control) => control.kind === view.kind)).map((group) => ({
    name: group.name,
    marked: group.controls.some(isSet),
  }));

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
  const [view, setView] = useState<FaceView>({
    kind: "shape",
    group: undefined,
    query: "",
    onlySet: false,
  });
  const [side, setSide] = useState<Side>("both");
  const root = useRef<HTMLDivElement>(null);
  const look = (next: Partial<FaceView>) => {
    setView({ ...view, ...next });
    scrollPanelToTop(root.current);
  };
  const reveal = (control: FaceControl) => {
    flushSync(() => setView({ kind: control.kind, group: undefined, query: "", onlySet: false }));
    revealControl(root.current, control.id);
  };

  const searching = view.query.trim() !== "";
  const groups = visibleGroups(controls, view);
  const touchedControls = controls.filter((control) => touched[control.id] !== undefined);
  const latestIds = touchedBy(touched, outside);
  const latest = touchedControls.filter((control) => latestIds.includes(control.id));
  const [firstTouched] = latest;
  const showPresets =
    expression !== undefined &&
    view.kind === "expression" &&
    view.group === undefined &&
    !searching &&
    !view.onlySet;

  return (
    <Tabs
      ref={root}
      data-horizontal
      value={view.kind}
      onValueChange={(next) => {
        const kind = FACE_KINDS.find((entry) => entry.id === next)?.id;
        if (kind !== undefined) look({ kind, group: undefined, query: "" });
      }}
      className="flex flex-col gap-0"
    >
      <ControlToolbar
        tabs={FACE_KINDS.map((kind) => ({
          ...kind,
          count: controls.filter((control) => control.kind === kind.id).length,
          touched:
            kind.id !== view.kind && touchedControls.some((control) => control.kind === kind.id),
        }))}
        query={view.query}
        onQuery={(query) => look({ query })}
        searchLabel="Find a face control"
        trailing={
          <>
            <Toggle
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
              <SidePicker side={side} onSide={setSide} />
            ) : null}
          </>
        }
        groups={marksFor(controls, view)}
        group={view.group}
        onGroup={(group) => look({ group })}
        banner={
          outside !== undefined ? (
            <OutsideBanner
              change={outside}
              names={latest.map((control) => control.label)}
              onShow={firstTouched === undefined ? undefined : () => reveal(firstTouched)}
            />
          ) : null
        }
      />
      <TabsContent value={view.kind}>
        {showPresets ? (
          <>
            <ControlGroup title="Preset">
              <ExpressionPresets
                presets={expression.presets}
                current={currentExpression(controls, steps)}
                session={session}
              />
            </ControlGroup>
            <ControlGroup title="Gaze">
              <GazePad gaze={expression.gaze} session={session} />
            </ControlGroup>
          </>
        ) : null}
        {groups.map((group) => (
          <FaceGroupPanel
            key={group.id}
            group={group}
            session={session}
            side={side}
            touched={touched}
            searching={searching}
          />
        ))}
        {groups.length === 0 ? (
          <div className="flex flex-col items-start gap-2 p-3 text-xs text-muted-foreground">
            {searching
              ? `No face control matches “${view.query.trim()}”.`
              : "Nothing is set here yet."}
            <Button
              variant="outline"
              size="sm"
              onClick={() => look({ query: "", onlySet: false, group: undefined })}
            >
              Show all controls
            </Button>
          </div>
        ) : null}
      </TabsContent>
    </Tabs>
  );
}

function ResetFace({
  controls,
  session,
}: {
  readonly controls: ReadonlyArray<FaceControl>;
  readonly session: string;
}) {
  const { run, error, pending } = useAction("face:reset", session);
  const reset = resetFace(controls);
  return (
    <>
      {error !== undefined ? (
        <span role="alert" className="text-2xs text-destructive">
          {error}
        </span>
      ) : null}
      <Button
        variant="ghost"
        size="sm"
        disabled={reset === undefined || pending}
        onClick={() => {
          if (reset !== undefined) void run(reset);
        }}
      >
        <RotateCcw data-icon="inline-start" />
        Reset face
      </Button>
    </>
  );
}

export function FaceSection({ session }: { readonly session: string }) {
  const result = useQuery("face.params", {}, session);
  const params = AsyncResult.isSuccess(result) ? result.value.output : undefined;
  const controls = useMemo(
    () => (params === undefined ? undefined : faceControls(params)),
    [params],
  );

  if (AsyncResult.isFailure(result)) {
    return <ParamsFailure cause={result.cause} sectionId="face" title="Face" session={session} />;
  }
  return (
    <SectionPanel
      title="Face"
      meta={
        controls === undefined
          ? undefined
          : `${controls.length} controls, ${controls.filter(isSet).length} set`
      }
      actions={controls === undefined ? null : <ResetFace controls={controls} session={session} />}
    >
      {controls === undefined ? (
        <PlaceholderRows count={10} />
      ) : (
        <FaceContent controls={controls} expression={params?.expression} session={session} />
      )}
    </SectionPanel>
  );
}
