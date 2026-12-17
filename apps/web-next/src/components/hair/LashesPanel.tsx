import { AsyncResult } from "effect/reactivity";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { useCommand, useQuery } from "~/hooks/useCommand";
import { useCatalog } from "./controls/catalog";
import { linearToHex } from "./controls/color";
import { ColorField } from "./controls/ColorField";
import { FoldGroup } from "./controls/FoldGroup";
import { ControlError, TouchMark } from "./controls/TouchMark";
import { useAction } from "./controls/useAction";
import type { Sync } from "./controls/useConfirmedValue";
import type { Touched } from "./controls/useTouched";
import { ValueRow } from "./controls/ValueRow";
import { HAIR_SWATCHES, humanize, lashDefault, lashLabel, type HairParams } from "./hair";

const LashState = Schema.Struct({
  creatorLashes: Schema.Struct({ DyeColor: Schema.Array(Schema.Finite) }),
});

const NO_DYE = "#ffffff";

export const lashDye = (look: unknown): string =>
  Option.match(Schema.decodeUnknownOption(LashState)(look), {
    onNone: () => NO_DYE,
    onSome: (state) => linearToHex(state.creatorLashes.DyeColor),
  });

interface LashesProps {
  readonly params: HairParams;
  readonly session: string;
  readonly sync: Sync;
  readonly touched: Touched;
}

function ShapeSelect({ params, session, touched }: LashesProps) {
  const { shape, shapes } = params.lashes;
  const catalog = useCatalog(session, "lashes");
  const action = useAction("lashes:shape", session);
  const names = new Map(catalog.rows.map((row) => [row.id, row.name]));
  const items = shapes.map((value) => ({ value, label: names.get(value) ?? humanize(value) }));
  return (
    <div className="relative -mx-1.5 rounded-md px-1.5 py-1.5" data-control="lashes.shape">
      <TouchMark tick={touched.at("lashes.shape")} />
      <div className="relative flex items-center justify-between gap-2 text-xs">
        <span id="lash-shape">Shape</span>
        <Select
          items={items}
          value={shape}
          disabled={action.pending}
          onValueChange={(next) => {
            if (next !== null && next !== shape) void action.run("lashes.set", { shape: next });
          }}
        >
          <SelectTrigger
            size="sm"
            aria-labelledby="lash-shape"
            aria-invalid={action.error !== undefined || undefined}
            className="w-40"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {items.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </div>
      <ControlError message={action.error} />
    </div>
  );
}

function LashControls(props: LashesProps) {
  const { params, session, sync, touched } = props;
  const { invoke } = useCommand("lashes");
  const look = useQuery("state.get", { path: "look", depth: 3 }, session);
  const { values, range } = params.lashes;
  return (
    <>
      <ShapeSelect {...props} />
      {AsyncResult.isSuccess(look) ? (
        <ColorField
          name="lashes.dye"
          label="Dye"
          value={lashDye(look.value.output.value)}
          swatches={HAIR_SWATCHES}
          reset={{ color: NO_DYE, label: "Remove the dye" }}
          sync={{ ...sync, synced: !AsyncResult.isWaiting(look) }}
          touched={undefined}
          send={(color, coalesce) =>
            invoke("lashes.set", { color }, { session, quiet: true, coalesce })
          }
        />
      ) : null}
      {Object.entries(values).map(([key, value]) => {
        const initial = lashDefault(key);
        return (
          <ValueRow
            key={key}
            name={`lashes.${key}`}
            label={lashLabel(key)}
            value={value}
            min={range[0]}
            max={range[1]}
            step={0.01}
            emphasised={initial !== undefined && initial !== value}
            reset={
              initial === undefined ? undefined : { value: initial, label: `Default (${initial})` }
            }
            sync={sync}
            touched={touched.at(`lashes.${key}`)}
            send={(next, coalesce) =>
              invoke("lashes.set", { values: { [key]: next } }, { session, quiet: true, coalesce })
            }
          />
        );
      })}
    </>
  );
}

export function LashesPanel(props: LashesProps) {
  return (
    <FoldGroup title="Lashes" meta={humanize(props.params.lashes.shape)}>
      <LashControls {...props} />
    </FoldGroup>
  );
}
