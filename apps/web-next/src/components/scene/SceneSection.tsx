import type { CommandOutput, LightControl } from "@exhuman/contracts";
import { AsyncResult } from "effect/reactivity";
import { RotateCcw } from "lucide-react";
import { entriesOf, labelOf, useCatalog, type CatalogEntry } from "~/components/pose/parts/catalog";
import { ChoiceGrid } from "~/components/pose/parts/ChoiceGrid";
import { OutsideBanner, ProblemText, Touched } from "~/components/pose/parts/Feedback";
import { SectionFrame } from "~/components/pose/parts/SectionFrame";
import { SwitchRow } from "~/components/pose/parts/SwitchRow";
import { useSectionSync } from "~/components/pose/parts/sync";
import { useEdit } from "~/components/pose/parts/useEdit";
import { useOutside } from "~/components/pose/parts/useOutside";
import { ValueRow } from "~/components/pose/parts/ValueRow";
import { Button } from "~/components/ui/button";
import { useCommand, useQuery } from "~/hooks/useCommand";
import { PanelGroup } from "~/shell/SectionPanel";
import { BackdropPanel } from "./BackdropPanel";
import { FramingPanel } from "./FramingPanel";
import { LIGHT_GLYPHS } from "./LightGlyph";
import { changedLights, groupLights, initialLight, lightStep, moodGradient } from "./lights";

type SceneParams = CommandOutput<"scene.params">;

const moodSwatch = (mood: string) => (
  <span
    aria-hidden
    className="h-8 w-full rounded-sm border border-foreground/15 bg-muted"
    style={{ background: moodGradient(mood) }}
  />
);

export const sceneNames = (
  changed: ReadonlyArray<string>,
  controls: ReadonlyArray<LightControl>,
) => [
  ...new Set(
    changed.flatMap((path) => {
      const key = path.startsWith("look.") ? path.slice(5) : "";
      if (key === "light") return ["the mood"];
      if (key === "floor") return ["Ground shadow"];
      if (key === "backdrop") return ["the backdrop"];
      const control = controls.find((entry) => entry.key === key);
      return control === undefined ? [] : [control.label];
    }),
  ),
];

function MoodGroup({
  mood,
  moods,
  touchedSeq,
}: {
  readonly mood: string | null;
  readonly moods: ReadonlyArray<CatalogEntry>;
  readonly touchedSeq: number | undefined;
}) {
  const choose = useEdit("scene:mood");
  return (
    <PanelGroup title="Mood" meta="sets the lights and the gradient behind the character">
      <div className="relative" data-control="scene-mood">
        <Touched seq={touchedSeq} />
        <ChoiceGrid
          label="Light mood"
          columns={5}
          value={mood ?? undefined}
          pending={choose.pending}
          disabled={choose.problem?.unavailable === true}
          choices={moods.map((entry) => ({ id: entry.id, label: labelOf(entry) }))}
          picture={moodSwatch}
          onSelect={(next) => void choose.run("scene.light", { mood: next }, next)}
        />
      </div>
      <ProblemText problem={choose.problem} />
    </PanelGroup>
  );
}

function LightRow({
  control,
  touchedSeq,
}: {
  readonly control: LightControl;
  readonly touchedSeq: number | undefined;
}) {
  const { session } = useSectionSync();
  const { invoke } = useCommand(`scene:${control.key}`);
  const glyph = LIGHT_GLYPHS[control.key];
  return (
    <ValueRow
      id={`light-${control.key}`}
      label={control.label}
      value={control.value}
      min={control.min}
      max={control.max}
      step={lightStep(control)}
      unit={control.unit}
      defaultValue={initialLight(control)}
      touchedSeq={touchedSeq}
      {...(glyph !== undefined ? { adornment: glyph } : {})}
      send={(value, gesture) =>
        invoke(
          "scene.light",
          { values: { [control.key]: value } },
          {
            session,
            quiet: true,
            ...(gesture !== undefined ? { coalesce: `${control.key}.${gesture}` } : {}),
          },
        )
      }
    />
  );
}

function GroundShadow({
  floor,
  touchedSeq,
}: {
  readonly floor: boolean | null;
  readonly touchedSeq: number | undefined;
}) {
  const edit = useEdit("scene:floor");
  return (
    <SwitchRow
      id="scene-floor"
      label="Ground shadow"
      checked={floor !== false}
      disabled={edit.pending !== undefined}
      touchedSeq={touchedSeq}
      problem={edit.problem}
      onChange={(next) => void edit.run("scene.light", { floor: next })}
    />
  );
}

export function SceneSection({ session }: { readonly session: string }) {
  const params = useQuery("scene.params", {}, session);
  const moods = useCatalog("lights", session);
  const views = useCatalog("views", session);
  const crops = useCatalog("crops", session);
  const outside = useOutside(session, "scene");
  const reset = useCommand("scene:reset");
  const scene: SceneParams | undefined = AsyncResult.isSuccess(params)
    ? params.value.output
    : undefined;
  const changed = changedLights(scene?.controls ?? []);
  const mood = entriesOf(moods).find((entry) => entry.id === scene?.mood);

  return (
    <SectionFrame
      sectionId="scene"
      title="Scene"
      session={session}
      synced={!AsyncResult.isWaiting(params)}
      reads={[params, moods, views, crops]}
      meta={
        scene !== undefined
          ? `${mood !== undefined ? labelOf(mood) : (scene.mood ?? "No mood")}${changed.length > 0 ? `, ${changed.length} light${changed.length === 1 ? "" : "s"} adjusted` : ""}`
          : undefined
      }
      actions={
        <Button
          variant="ghost"
          size="sm"
          disabled={changed.length === 0 || reset.pending}
          onClick={() =>
            void reset.invoke(
              "scene.light",
              {
                values: Object.fromEntries(
                  changed.map((control) => [control.key, initialLight(control)]),
                ),
              },
              { session },
            )
          }
        >
          <RotateCcw data-icon="inline-start" />
          Reset lights
        </Button>
      }
    >
      {scene !== undefined ? (
        <>
          <OutsideBanner
            change={outside.change}
            names={sceneNames(outside.change?.changed ?? [], scene.controls)}
          />
          <MoodGroup
            mood={scene.mood}
            moods={entriesOf(moods)}
            touchedSeq={outside.touchedSeq("look.light")}
          />
          {groupLights(scene.controls).map((group) => (
            <PanelGroup key={group.name} title={group.name}>
              {group.controls.map((control) => (
                <LightRow
                  key={control.key}
                  control={control}
                  touchedSeq={outside.touchedSeq(`look.${control.key}`)}
                />
              ))}
              {group.name === "Key light" ? (
                <GroundShadow floor={scene.floor} touchedSeq={outside.touchedSeq("look.floor")} />
              ) : null}
            </PanelGroup>
          ))}
          <BackdropPanel
            mood={scene.mood}
            backdrop={scene.backdrop}
            touchedSeq={outside.touchedSeq("look.backdrop")}
          />
          <FramingPanel session={session} views={entriesOf(views)} crops={entriesOf(crops)} />
        </>
      ) : null}
    </SectionFrame>
  );
}
