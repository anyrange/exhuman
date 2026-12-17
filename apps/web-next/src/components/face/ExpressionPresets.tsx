import { useCatalogNames } from "./controls/catalog";
import { humanize } from "./controls/numbers";
import { OptionGrid } from "./controls/OptionGrid";
import type { Pick } from "./controls/steps";
import { call, useAction } from "./controls/useControl";

export function ExpressionPresets({
  presets,
  current,
  session,
}: {
  readonly presets: ReadonlyArray<string>;
  readonly current: Pick | undefined;
  readonly session: string;
}) {
  const names = useCatalogNames("expressions", session);
  const { run, error } = useAction("face:expression-preset", session);
  return (
    <OptionGrid
      label="Expression preset"
      options={presets.map((id) => {
        const name = humanize(names.get(id) ?? id);
        return { id, name, label: name };
      })}
      selected={presets.find((id) => id === current?.id)}
      adjusted={current?.adjusted ?? false}
      error={error}
      onPick={(preset) => void run(call("face.expression", { preset }))}
    />
  );
}
