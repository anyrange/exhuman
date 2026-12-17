import { OptionGrid } from "~/components/face/controls/OptionGrid";
import type { Pick } from "~/components/face/controls/steps";
import { call, useAction } from "~/components/face/controls/useControl";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { cn } from "~/lib/utils";
import type { SkinParams } from "@exhuman/contracts";

export function ToneSwatches({
  skin,
  session,
}: {
  readonly skin: SkinParams;
  readonly session: string;
}) {
  const { run, error } = useAction("look:tone-swatch", session);
  return (
    <div className="flex flex-col gap-1">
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
              onClick={() => void run(call("skin.set", { tone: index }))}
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
      {error !== undefined ? (
        <p role="alert" className="text-2xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function FinishPicker({
  finishes,
  current,
  session,
}: {
  readonly finishes: ReadonlyArray<string>;
  readonly current: Pick | undefined;
  readonly session: string;
}) {
  const { run, error } = useAction("look:finish", session);
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs">Finish</span>
      <OptionGrid
        label="Finish"
        columns={4}
        options={finishes.map((id) => ({ id, name: id, label: id }))}
        selected={finishes.find((id) => id === current?.id)}
        adjusted={current?.adjusted ?? false}
        error={error}
        onPick={(finish) => void run(call("skin.set", { finish }))}
      />
    </div>
  );
}

export function SurfacePicker({
  skin,
  session,
}: {
  readonly skin: SkinParams;
  readonly session: string;
}) {
  const { run, error } = useAction("look:surface", session);
  return (
    <div className="flex flex-col gap-1" data-control="skin:library">
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] items-center gap-2">
        <label htmlFor="look-surface" className="text-xs">
          Surface
        </label>
        <Select
          items={skin.libraries}
          value={skin.library}
          onValueChange={(library) => {
            if (library !== null && library !== skin.library) {
              void run(call("skin.set", { library }));
            }
          }}
        >
          <SelectTrigger
            id="look-surface"
            aria-invalid={error !== undefined || undefined}
            className="w-full"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(skin.libraries).map(([id, label]) => (
              <SelectItem key={id} value={id}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {error !== undefined ? (
        <p role="alert" className="text-2xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
