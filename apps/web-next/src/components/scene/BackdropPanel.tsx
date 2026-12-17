import { useEffect, useRef, useState } from "react";
import { ChoiceGrid } from "~/components/pose/parts/ChoiceGrid";
import { ProblemText, Touched } from "~/components/pose/parts/Feedback";
import { useSectionSync } from "~/components/pose/parts/sync";
import { useEdit } from "~/components/pose/parts/useEdit";
import { useLiveValue } from "~/components/pose/parts/useLiveValue";
import { useCommand } from "~/hooks/useCommand";
import { PanelGroup } from "~/shell/SectionPanel";
import { moodGradient } from "./lights";

const GRADIENT = "none";

const SOLIDS = [
  { id: "#181818", label: "Black" },
  { id: "#4a4a4a", label: "Grey" },
  { id: "#c8c8c8", label: "Silver" },
  { id: "#ffffff", label: "White" },
];

const backdropSwatch = (mood: string | null) => (id: string) => (
  <span
    aria-hidden
    className="h-6 w-full rounded-sm border border-foreground/15"
    style={{ background: id === GRADIENT ? moodGradient(mood) : id }}
  />
);

function ColorWell({
  value,
  onChange,
  onCommit,
  disabled,
}: {
  readonly value: string;
  readonly onChange: (color: string) => void;
  readonly onCommit: (color: string) => void;
  readonly disabled: boolean;
}) {
  const ref = useRef<HTMLInputElement>(null);
  // React's onChange is the native "input" event. Only the native "change"
  // event says that the person is done with the picker.
  useEffect(() => {
    const input = ref.current;
    if (input === null) return;
    const commit = () => onCommit(input.value);
    input.addEventListener("change", commit);
    return () => input.removeEventListener("change", commit);
  }, [onCommit]);
  return (
    <input
      ref={ref}
      id="scene-backdrop-color"
      type="color"
      aria-label="Pick a backdrop color"
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
      className="h-6 w-10 shrink-0 cursor-pointer rounded-sm border bg-background p-0.5 outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50 [&::-webkit-color-swatch]:rounded-[2px] [&::-webkit-color-swatch]:border-0 [&::-webkit-color-swatch-wrapper]:p-0"
    />
  );
}

export function BackdropPanel({
  mood,
  backdrop,
  touchedSeq,
}: {
  readonly mood: string | null;
  readonly backdrop: string | null;
  readonly touchedSeq: number | undefined;
}) {
  const { session } = useSectionSync();
  const { invoke } = useCommand("scene:backdrop");
  const choose = useEdit("scene:backdrop-choice");
  const [draft, setDraft] = useState<string | undefined>(undefined);
  const live = useLiveValue(backdrop ?? GRADIENT, (color, gesture) =>
    invoke(
      "scene.backdrop",
      { color },
      {
        session,
        quiet: true,
        ...(gesture !== undefined ? { coalesce: `backdrop.${gesture}` } : {}),
      },
    ),
  );
  const solid = live.shown === GRADIENT ? undefined : live.shown;
  const off = choose.problem?.unavailable === true || live.problem?.unavailable === true;
  const confirmed = backdrop?.toLowerCase() ?? GRADIENT;
  const problem = live.problem ?? choose.problem;

  // The daemon judges the color, so the rule and its wording stay in one place.
  const submitDraft = () => {
    if (draft === undefined) return;
    const color = draft.trim();
    if (color === "" || color === backdrop) {
      setDraft(undefined);
      return;
    }
    live.submit(color);
  };

  return (
    <PanelGroup title="Backdrop" meta={backdrop === null ? "mood gradient" : "solid color"}>
      <div className="relative flex flex-col gap-2" data-control="scene-backdrop">
        <Touched seq={touchedSeq} />
        <ChoiceGrid
          label="Backdrop"
          columns={5}
          value={confirmed}
          pending={choose.pending}
          disabled={off}
          choices={[{ id: GRADIENT, label: "Mood" }, ...SOLIDS]}
          picture={backdropSwatch(mood)}
          onSelect={(color) => {
            setDraft(undefined);
            live.setProblem(undefined);
            void choose.run("scene.backdrop", { color }, color);
          }}
        />
        <div className="relative flex items-center gap-1.5">
          <label htmlFor="scene-backdrop-hex" className="flex-1 text-xs">
            Custom color
          </label>
          <ColorWell
            value={solid ?? "#808080"}
            disabled={off}
            onChange={(color) => {
              setDraft(undefined);
              live.change(color);
            }}
            onCommit={live.commit}
          />
          <input
            id="scene-backdrop-hex"
            value={draft !== undefined ? draft : (solid ?? "")}
            placeholder="#RRGGBB"
            spellCheck={false}
            disabled={off}
            aria-label="Backdrop color value"
            aria-invalid={(live.problem !== undefined && !live.problem.unavailable) || undefined}
            onChange={(event) => {
              setDraft(event.target.value);
              live.setProblem(undefined);
            }}
            onBlur={submitDraft}
            onKeyDown={(event) => {
              if (event.key === "Enter") submitDraft();
              if (event.key === "Escape") {
                setDraft(undefined);
                live.setProblem(undefined);
              }
            }}
            className="h-6 w-20 rounded-sm border bg-background px-1.5 font-mono text-2xs outline-none placeholder:text-muted-foreground/60 focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-50 aria-invalid:border-destructive"
          />
        </div>
        <ProblemText problem={problem} />
      </div>
    </PanelGroup>
  );
}
