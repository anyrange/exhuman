import { useAtomValue } from "@effect/atom-react";
import type { BodyControl, BodyParams } from "@exhuman/contracts";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { PinOff } from "lucide-react";
import { useMemo } from "react";
import { Digits, digitId, digitValues } from "~/components/digits/digits";
import { ShapePanel } from "~/components/digits/ShapePanel";
import { FOOT_SHAPES, HAND_SHAPES, shapeRow } from "~/components/digits/shapes";
import { call } from "~/components/inspector/calls";
import { ControlGroup } from "~/components/inspector/ControlGroup";
import { Hint } from "~/components/inspector/Feedback";
import {
  HeaderAction,
  ReadFailure,
  SectionControls,
  SectionFrame,
} from "~/components/inspector/SectionFrame";
import { SectionScopeContext, useSectionRead } from "~/components/inspector/scope";
import { joinTouched, useTouched, type Touched } from "~/components/inspector/touched";
import { outsideBySectionAtom } from "~/state/events";
import { BodyRow } from "./BodyRow";
import { DetailRegionPanel, MuscleDefinitionPanel } from "./DetailRegionPanel";
import {
  bodyNames,
  bodyValues,
  DETAIL_REGIONS,
  formatMeasure,
  groupControls,
  measureId,
  namesInPaths,
  stepFor,
} from "./params";

const SHAPES = [...HAND_SHAPES, ...FOOT_SHAPES];
const SHAPE_NAMES = new Map(
  SHAPES.map((control) => [
    digitId(shapeRow(control.key)),
    shapeRow(control.key) === control.key
      ? `${control.group} ${control.label.toLowerCase()}`
      : "Polish color",
  ]),
);

// The three channels of a polish color count as one control.
export const shapeValues = (digits: Digits) => {
  const values: Record<string, string> = {};
  for (const [id, value] of Object.entries(
    digitValues(
      digits,
      SHAPES.map((control) => control.key),
    ),
  )) {
    const row = shapeRow(id);
    values[row] = row === id ? String(value) : `${values[row] ?? ""} ${value}`;
  }
  return values;
};

function Diagnostics({ controls }: { readonly controls: ReadonlyArray<BodyControl> }) {
  return (
    <ControlGroup title="Diagnostics" meta="read only">
      <dl className="grid grid-cols-2 gap-x-4">
        {controls.map((control) => (
          <div key={control.key} className="flex min-h-6 items-center justify-between gap-2">
            <dt className="text-xs leading-tight text-muted-foreground">{control.label}</dt>
            <dd className="shrink-0 font-mono text-2xs">
              {formatMeasure(control.value, stepFor(control))}
              {control.unit !== "" ? (
                <span className="text-muted-foreground"> {control.unit}</span>
              ) : null}
            </dd>
          </div>
        ))}
      </dl>
    </ControlGroup>
  );
}

const decodeDigits = Schema.decodeUnknownOption(Digits);
const DIGITS = { path: "digits", depth: 3 };

function Extremities({ digits, touched }: { readonly digits: Digits; readonly touched: Touched }) {
  return (
    <>
      <ShapePanel
        title="Hands"
        command="hands.set"
        controls={HAND_SHAPES}
        digits={digits}
        touched={touched}
      />
      <ShapePanel
        title="Feet"
        command="feet.set"
        controls={FOOT_SHAPES}
        digits={digits}
        touched={touched}
      />
    </>
  );
}

function BodyContent({
  params,
  session,
}: {
  readonly params: BodyParams;
  readonly session: string;
}) {
  const outside = useAtomValue(outsideBySectionAtom(session)).body;
  const shapes = useSectionRead("state.get", DIGITS, session);
  const digits = useMemo(
    () => Option.getOrUndefined(decodeDigits(shapes.output?.value ?? undefined)),
    [shapes.output],
  );
  const measured = useTouched(
    useMemo(() => bodyValues(params), [params]),
    outside,
  );
  const shaped = useTouched(
    useMemo(() => (digits === undefined ? {} : shapeValues(digits)), [digits]),
    outside,
  );
  const names = bodyNames(params);
  const touched = joinTouched(measured, shaped);
  const editable = params.controls.filter((control) => !control.readOnly);
  const diagnostics = params.controls.filter((control) => control.readOnly);
  const { detail } = params;
  return (
    <SectionControls
      outside={outside}
      touched={touched}
      names={
        touched.latest.length > 0
          ? touched.latest.flatMap((key) => names.get(key) ?? SHAPE_NAMES.get(key) ?? [])
          : namesInPaths(params, outside?.changed ?? [])
      }
    >
      {groupControls(editable).map((group) => {
        const pinned = group.controls.filter((control) => control.pinned).length;
        return (
          <ControlGroup
            key={group.name}
            title={group.name}
            meta={pinned > 0 ? `${pinned} pinned` : undefined}
            touched={measured.at(...group.controls.map((control) => measureId(control.key)))}
          >
            {group.controls.map((control) => (
              <BodyRow
                key={control.key}
                control={control}
                touched={measured.at(measureId(control.key))}
              />
            ))}
          </ControlGroup>
        );
      })}
      {DETAIL_REGIONS.map(({ id, title }) => {
        const region = detail?.[id];
        return region === undefined ? null : (
          <DetailRegionPanel
            key={id}
            title={title}
            region={id}
            detail={region}
            touched={measured}
          />
        );
      })}
      {detail?.muscleDefinition !== undefined ? (
        <MuscleDefinitionPanel definition={detail.muscleDefinition} touched={measured} />
      ) : null}
      {digits !== undefined ? (
        <SectionScopeContext value={{ session, confirmed: shapes.confirmed }}>
          <Extremities digits={digits} touched={shaped} />
        </SectionScopeContext>
      ) : shapes.failure !== undefined ? (
        <ControlGroup title="Hands and feet">
          <ReadFailure error={shapes.failure} />
        </ControlGroup>
      ) : shapes.output !== undefined ? (
        <ControlGroup title="Hands and feet">
          <Hint>Their shape could not be read from the character’s state.</Hint>
        </ControlGroup>
      ) : null}
      {diagnostics.length > 0 ? <Diagnostics controls={diagnostics} /> : null}
    </SectionControls>
  );
}

export function BodySection({ session }: { readonly session: string }) {
  const read = useSectionRead("body.params", {}, session);
  const params = read.output;
  const measurements = params?.controls.filter((control) => !control.readOnly).length ?? 0;
  const pinned = params?.pinnedCount ?? 0;
  return (
    <SectionFrame
      sectionId="body"
      session={session}
      read={read}
      meta={params === undefined ? undefined : `${measurements} measurements, ${pinned} pinned`}
      actions={
        <HeaderAction
          icon={PinOff}
          label="Clear pins"
          call={pinned === 0 ? undefined : call("body.unpin-all", {})}
        />
      }
    >
      {params !== undefined ? <BodyContent params={params} session={session} /> : null}
    </SectionFrame>
  );
}
