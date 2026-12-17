import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { call, useSend } from "~/components/inspector/calls";
import { useCatalog } from "~/components/inspector/catalog";
import { linearToHex } from "~/components/inspector/color";
import { ColorRow } from "~/components/inspector/ColorRow";
import { ControlGroup } from "~/components/inspector/ControlGroup";
import { humanize } from "~/components/inspector/numbers";
import { SectionScopeContext, type SectionScope } from "~/components/inspector/scope";
import { SelectRow } from "~/components/inspector/SelectRow";
import type { Touched } from "~/components/inspector/touched";
import { useAction } from "~/components/inspector/useAction";
import { ValueRow } from "~/components/inspector/ValueRow";
import { HAIR_SWATCHES, LASH_DYE, lashDefault, lashLabel, type HairParams } from "./hair";

const LashState = Schema.Struct({
  creatorLashes: Schema.Struct({ DyeColor: Schema.Array(Schema.Finite) }),
});

const NO_DYE = "#ffffff";

export const lashDye = (look: unknown): string =>
  Option.match(Schema.decodeUnknownOption(LashState)(look), {
    onNone: () => NO_DYE,
    onSome: (state) => linearToHex(state.creatorLashes.DyeColor),
  });

// hair.params leaves the dye out, so it comes from a read of its own.
export interface Dye extends SectionScope {
  readonly color: string | undefined;
}

interface LashesProps {
  readonly params: HairParams;
  readonly touched: Touched;
}

function ShapeRow({ params, touched }: LashesProps) {
  const { shape, shapes } = params.lashes;
  const catalog = useCatalog("lashes");
  const action = useAction("lashes:shape");
  const names = new Map(catalog.rows.map((row) => [row.id, row.name]));
  return (
    <SelectRow
      id="lashes.shape"
      label="Shape"
      options={shapes.map((id) => ({ id, label: names.get(id) ?? humanize(id) }))}
      value={shape}
      disabled={action.pending !== undefined}
      problem={action.problem}
      touched={touched.at("lashes.shape")}
      onSelect={(next) => void action.run(call("lashes.set", { shape: next }), next)}
    />
  );
}

function DyeRow({
  color,
  touched,
}: {
  readonly color: string;
  readonly touched: number | undefined;
}) {
  const send = useSend(LASH_DYE);
  return (
    <ColorRow
      id={LASH_DYE}
      label="Dye"
      name="Lash dye"
      value={color}
      swatches={HAIR_SWATCHES}
      reset={{ color: NO_DYE, label: "Remove the dye" }}
      touched={touched}
      send={(next, coalesce) => send(call("lashes.set", { color: next }), coalesce)}
    />
  );
}

export function LashesPanel({ params, touched, dye }: LashesProps & { readonly dye: Dye }) {
  const send = useSend("lashes");
  const { shape, values, range } = params.lashes;
  return (
    <ControlGroup
      title="Lashes"
      meta={humanize(shape)}
      defaultOpen={false}
      touched={touched.under("lashes.")}
    >
      <ShapeRow params={params} touched={touched} />
      {dye.color !== undefined ? (
        <SectionScopeContext value={dye}>
          <DyeRow color={dye.color} touched={touched.at(LASH_DYE)} />
        </SectionScopeContext>
      ) : null}
      {Object.entries(values).map(([key, value]) => {
        const initial = lashDefault(key);
        return (
          <ValueRow
            key={key}
            id={`lashes.${key}`}
            label={lashLabel(key)}
            name={`Lash ${lashLabel(key).toLowerCase()}`}
            value={value}
            min={range[0]}
            max={range[1]}
            step={0.01}
            rest={initial === undefined ? undefined : { value: initial }}
            touched={touched.at(`lashes.${key}`)}
            send={(next, coalesce) =>
              send(call("lashes.set", { values: { [key]: next } }), coalesce)
            }
          />
        );
      })}
    </ControlGroup>
  );
}
