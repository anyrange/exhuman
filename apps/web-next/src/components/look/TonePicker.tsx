import type { SkinParams } from "@exhuman/contracts";
import { call } from "~/components/inspector/calls";
import { ProblemText } from "~/components/inspector/Feedback";
import { OptionGrid } from "~/components/inspector/OptionGrid";
import { SelectRow } from "~/components/inspector/SelectRow";
import type { Pick } from "~/components/inspector/steps";
import { useAction } from "~/components/inspector/useAction";
import { cn } from "~/lib/utils";

export function ToneSwatches({ skin }: { readonly skin: SkinParams }) {
  const action = useAction("skin:tone-swatch");
  return (
    <div className="flex flex-col gap-1 py-0.5">
      <div
        role="group"
        aria-label="Skin tone"
        className="grid h-7 gap-px"
        style={{ gridTemplateColumns: `repeat(${skin.tones.length}, minmax(0, 1fr))` }}
      >
        {skin.tones.map((hex, index) => {
          const active = hex.toLowerCase() === skin.tone.toLowerCase();
          return (
            <button
              key={hex}
              type="button"
              aria-label={`Tone ${index + 1}, ${hex}`}
              title={`Tone ${index + 1}, ${hex}`}
              aria-pressed={active}
              disabled={action.problem?.unavailable === true}
              onClick={() => void action.run(call("skin.set", { tone: index }), hex)}
              className={cn(
                "relative outline-none first:rounded-l-sm last:rounded-r-sm hover:z-10 hover:scale-y-115 focus-visible:z-20 focus-visible:ring-2 focus-visible:ring-ring",
                active &&
                  "z-10 scale-y-115 rounded-[2px] shadow-[inset_0_0_0_1.5px_var(--card),0_0_0_2px_var(--foreground)]",
              )}
              style={{ backgroundColor: hex }}
            />
          );
        })}
      </div>
      <ProblemText problem={action.problem} />
    </div>
  );
}

export function FinishPicker({
  finishes,
  current,
}: {
  readonly finishes: ReadonlyArray<string>;
  readonly current: Pick | undefined;
}) {
  const action = useAction("skin:finish");
  return (
    <div className="flex flex-col gap-1 py-1">
      <span className="text-xs">Finish</span>
      <OptionGrid
        label="Finish"
        options={finishes.map((id) => ({ id, label: id }))}
        value={finishes.find((id) => id === current?.id)}
        adjusted={current?.adjusted ?? false}
        pending={action.pending}
        problem={action.problem}
        onSelect={(finish) => void action.run(call("skin.set", { finish }), finish)}
      />
    </div>
  );
}

export function SurfacePicker({
  skin,
  touched,
}: {
  readonly skin: SkinParams;
  readonly touched: number | undefined;
}) {
  const action = useAction("skin:library");
  return (
    <SelectRow
      id="skin:library"
      label="Surface"
      options={Object.entries(skin.libraries).map(([id, label]) => ({ id, label }))}
      value={skin.library}
      disabled={action.pending !== undefined}
      problem={action.problem}
      touched={touched}
      onSelect={(library) => void action.run(call("skin.set", { library }), library)}
    />
  );
}
