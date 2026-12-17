import { call } from "~/components/inspector/calls";
import { useCatalog } from "~/components/inspector/catalog";
import { CatalogNotice } from "~/components/inspector/CatalogNotice";
import { humanize } from "~/components/inspector/numbers";
import { OptionGrid } from "~/components/inspector/OptionGrid";
import type { Pick } from "~/components/inspector/steps";
import { useAction } from "~/components/inspector/useAction";

export function ExpressionPresets({
  presets,
  current,
}: {
  readonly presets: ReadonlyArray<string>;
  readonly current: Pick | undefined;
}) {
  const catalog = useCatalog("expressions");
  const names = new Map(catalog.rows.map((row) => [row.id, row.name]));
  const action = useAction("face.preset");
  return (
    <>
      <OptionGrid
        label="Expression preset"
        options={presets.map((id) => ({ id, label: humanize(names.get(id) ?? id) }))}
        value={presets.find((id) => id === current?.id)}
        adjusted={current?.adjusted ?? false}
        pending={action.pending}
        problem={action.problem}
        onSelect={(preset) => void action.run(call("face.expression", { preset }), preset)}
      />
      {catalog.failure !== undefined ? (
        <CatalogNotice catalog={catalog} what="preset names" />
      ) : null}
    </>
  );
}
