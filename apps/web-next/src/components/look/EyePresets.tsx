import type { EyeParams } from "@exhuman/contracts";
import { useCatalogNames } from "~/components/face/controls/catalog";
import { OptionGrid } from "~/components/face/controls/OptionGrid";
import type { Pick } from "~/components/face/controls/steps";
import { call, useAction } from "~/components/face/controls/useControl";

export function EyePresets({
  eyes,
  current,
  session,
}: {
  readonly eyes: EyeParams;
  readonly current: Pick | undefined;
  readonly session: string;
}) {
  const names = useCatalogNames("eyes", session);
  const { run, error } = useAction("look:eye-preset", session);
  const ids = Array.from({ length: eyes.presets }, (_, index) => index + 1);
  const numbered = ids.every((id) => /^(Preset )?\d+$/.test(names.get(id) ?? String(id)));
  const iris = eyes.fields.find((field) => field.type === "color");
  const creator = eyes.source === "creator";
  return (
    <div className="flex flex-col gap-1.5">
      <OptionGrid
        label="Eye preset"
        columns={numbered ? 6 : 3}
        options={ids.map((id) => ({
          id,
          name: names.get(id) ?? `Preset ${id}`,
          label: numbered ? <span className="font-mono">{id}</span> : names.get(id),
        }))}
        selected={ids.find((id) => id === current?.id)}
        error={error}
        onPick={(index) => void run(call("eyes.preset", { index }))}
      />
      {iris !== undefined ? (
        <OptionGrid
          label="Eye source"
          columns={1}
          options={[{ id: "studio", name: "Procedural eyes", label: "Procedural eyes" }]}
          selected={creator ? undefined : "studio"}
          onPick={() => void run(call("eyes.set", { values: { [iris.key]: iris.value } }))}
        />
      ) : null}
      <p className="text-2xs leading-snug text-muted-foreground">
        {creator
          ? "A preset is on. Changing a procedural control below replaces it."
          : "The procedural controls below are on. Picking a preset replaces them."}
      </p>
    </div>
  );
}
