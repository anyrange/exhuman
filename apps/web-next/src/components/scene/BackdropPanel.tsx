import { call, useSend } from "~/components/inspector/calls";
import { ColorRow, type Swatch } from "~/components/inspector/ColorRow";
import { ControlGroup } from "~/components/inspector/ControlGroup";
import { OptionGrid } from "~/components/inspector/OptionGrid";
import { useAction } from "~/components/inspector/useAction";
import { moodGradient } from "./lights";

const GRADIENT = "none";

const SOLIDS = [
  { id: "#181818", label: "Black" },
  { id: "#4a4a4a", label: "Grey" },
  { id: "#c8c8c8", label: "Silver" },
  { id: "#ffffff", label: "White" },
];

const SWATCHES: ReadonlyArray<Swatch> = [
  ...SOLIDS.map(({ id, label }) => ({ color: id, name: label })),
  { color: "#e8ddd0", name: "Linen" },
  { color: "#b9c4c9", name: "Mist" },
  { color: "#2d3a4f", name: "Slate blue" },
  { color: "#3d4a3a", name: "Moss" },
];

export function BackdropPanel({
  id,
  mood,
  backdrop,
  touched,
}: {
  readonly id: string;
  readonly mood: string | null;
  readonly backdrop: string | null;
  readonly touched: number | undefined;
}) {
  const choose = useAction("scene:backdrop-choice");
  const send = useSend("scene:backdrop");
  return (
    <ControlGroup
      title="Backdrop"
      meta={backdrop === null ? "mood gradient" : "solid color"}
      touched={touched}
    >
      <OptionGrid
        id={id}
        label="Backdrop"
        columns={5}
        options={[{ id: GRADIENT, label: "Mood" }, ...SOLIDS].map((option) => ({
          ...option,
          picture: (
            <span
              className="size-full"
              style={{ background: option.id === GRADIENT ? moodGradient(mood) : option.id }}
            />
          ),
        }))}
        value={backdrop?.toLowerCase() ?? GRADIENT}
        pending={choose.pending}
        problem={choose.problem}
        touched={touched}
        onSelect={(color) => void choose.run(call("scene.backdrop", { color }), color)}
      />
      <ColorRow
        id="scene.backdrop-color"
        label="Custom color"
        name="Backdrop color"
        value={backdrop}
        unset="gradient"
        swatches={SWATCHES}
        disabled={choose.problem?.unavailable === true}
        send={(color, coalesce) => send(call("scene.backdrop", { color }), coalesce)}
      />
    </ControlGroup>
  );
}
