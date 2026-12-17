import { useAtomValue } from "@effect/atom-react";
import type { LightControl } from "@exhuman/contracts";
import { RotateCcw } from "lucide-react";
import { useMemo } from "react";
import { call, useSend } from "~/components/inspector/calls";
import { labelOf, useCatalog } from "~/components/inspector/catalog";
import { CatalogNotice } from "~/components/inspector/CatalogNotice";
import { ControlGroup } from "~/components/inspector/ControlGroup";
import { OptionGrid } from "~/components/inspector/OptionGrid";
import { HeaderAction, SectionControls, SectionFrame } from "~/components/inspector/SectionFrame";
import { useSectionRead } from "~/components/inspector/scope";
import { SwitchRow } from "~/components/inspector/SwitchRow";
import { useTouched } from "~/components/inspector/touched";
import { useAction } from "~/components/inspector/useAction";
import { ValueRow } from "~/components/inspector/ValueRow";
import { outsideBySectionAtom } from "~/state/events";
import { BackdropPanel } from "./BackdropPanel";
import { FramingPanel } from "./FramingPanel";
import { LIGHT_GLYPHS } from "./LightGlyph";
import {
  changedLights,
  groupLights,
  initialLight,
  lightStep,
  moodGradient,
  sceneNames,
  sceneValues,
  type SceneParams,
} from "./lights";

const MOOD = "look.light";
const FLOOR = "look.floor";
const BACKDROP = "look.backdrop";

function MoodGroup({
  mood,
  touched,
}: {
  readonly mood: string | null;
  readonly touched: number | undefined;
}) {
  const moods = useCatalog("lights");
  const choose = useAction("scene:mood");
  return (
    <ControlGroup title="Mood" meta="sets the lights and the gradient" touched={touched}>
      <CatalogNotice catalog={moods} what="moods" />
      <OptionGrid
        id={MOOD}
        label="Light mood"
        columns={5}
        options={moods.rows.map((row) => ({
          id: row.id,
          label: labelOf(row),
          picture: <span className="size-full" style={{ background: moodGradient(row.id) }} />,
        }))}
        value={mood ?? undefined}
        pending={choose.pending}
        problem={choose.problem}
        touched={touched}
        onSelect={(next) => void choose.run(call("scene.light", { mood: next }), next)}
      />
    </ControlGroup>
  );
}

function LightRow({
  control,
  touched,
}: {
  readonly control: LightControl;
  readonly touched: number | undefined;
}) {
  const id = `look.${control.key}`;
  const send = useSend(id);
  return (
    <ValueRow
      id={id}
      label={control.label}
      value={control.value}
      min={control.min}
      max={control.max}
      step={lightStep(control)}
      unit={control.unit}
      rest={{ value: initialLight(control) }}
      touched={touched}
      adornment={LIGHT_GLYPHS[control.key]}
      send={(value, coalesce) =>
        send(call("scene.light", { values: { [control.key]: value } }), coalesce)
      }
    />
  );
}

function GroundShadow({
  floor,
  touched,
}: {
  readonly floor: boolean | null;
  readonly touched: number | undefined;
}) {
  const action = useAction(FLOOR);
  return (
    <SwitchRow
      id={FLOOR}
      label="Ground shadow"
      checked={floor !== false}
      disabled={action.pending !== undefined}
      touched={touched}
      problem={action.problem}
      onChange={(next) => void action.run(call("scene.light", { floor: next }))}
    />
  );
}

function SceneContent({
  scene,
  session,
}: {
  readonly scene: SceneParams;
  readonly session: string;
}) {
  const outside = useAtomValue(outsideBySectionAtom(session)).scene;
  const touched = useTouched(
    useMemo(() => sceneValues(scene), [scene]),
    outside,
  );
  return (
    <SectionControls
      outside={outside}
      touched={touched}
      names={sceneNames(
        touched.latest.length > 0 ? touched.latest : (outside?.changed ?? []),
        scene.controls,
      )}
    >
      <MoodGroup mood={scene.mood} touched={touched.at(MOOD)} />
      {groupLights(scene.controls).map((group) => (
        <ControlGroup
          key={group.name}
          title={group.name}
          touched={touched.at(
            ...group.controls.map((control) => `look.${control.key}`),
            ...(group.name === "Key light" ? [FLOOR] : []),
          )}
        >
          {group.controls.map((control) => (
            <LightRow
              key={control.key}
              control={control}
              touched={touched.at(`look.${control.key}`)}
            />
          ))}
          {group.name === "Key light" ? (
            <GroundShadow floor={scene.floor} touched={touched.at(FLOOR)} />
          ) : null}
        </ControlGroup>
      ))}
      <BackdropPanel
        id={BACKDROP}
        mood={scene.mood}
        backdrop={scene.backdrop}
        touched={touched.at(BACKDROP)}
      />
      <FramingPanel session={session} />
    </SectionControls>
  );
}

function SceneMeta({ scene }: { readonly scene: SceneParams }) {
  const moods = useCatalog("lights");
  const mood = moods.rows.find((row) => row.id === scene.mood);
  const changed = changedLights(scene.controls).length;
  return (
    <>
      {mood !== undefined ? labelOf(mood) : (scene.mood ?? "No mood")}
      {changed > 0 ? `, ${changed} light${changed === 1 ? "" : "s"} adjusted` : ""}
    </>
  );
}

export function SceneSection({ session }: { readonly session: string }) {
  const read = useSectionRead("scene.params", {}, session);
  const scene = read.output;
  const changed = changedLights(scene?.controls ?? []);
  return (
    <SectionFrame
      sectionId="scene"
      session={session}
      read={read}
      meta={scene === undefined ? undefined : <SceneMeta scene={scene} />}
      actions={
        <HeaderAction
          icon={RotateCcw}
          label="Reset lights"
          call={
            changed.length === 0
              ? undefined
              : call("scene.light", {
                  values: Object.fromEntries(
                    changed.map((control) => [control.key, initialLight(control)]),
                  ),
                })
          }
        />
      }
    >
      {scene !== undefined ? <SceneContent scene={scene} session={session} /> : null}
    </SectionFrame>
  );
}
