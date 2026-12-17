import { useCommand } from "~/hooks/useCommand";
import { PanelGroup } from "~/shell/SectionPanel";
import { ColorField } from "./controls/ColorField";
import type { Sync } from "./controls/useConfirmedValue";
import type { Touched } from "./controls/useTouched";
import { HAIR_SWATCHES, type HairParams } from "./hair";

export function ColorPanel({
  params,
  color,
  session,
  sync,
  touched,
}: {
  readonly params: HairParams;
  readonly color: string;
  readonly session: string;
  readonly sync: Sync;
  readonly touched: Touched;
}) {
  const { invoke } = useCommand("hair:color");
  return (
    <PanelGroup title="Color">
      <ColorField
        name="hair.color"
        label="Hair"
        value={color}
        swatches={HAIR_SWATCHES}
        sync={sync}
        touched={touched.at("color")}
        send={(next, coalesce) =>
          invoke("hair.color", { color: next }, { session, quiet: true, coalesce })
        }
      />
      {params.groom.length > 0 ? (
        <ColorField
          name="hair.rootColor"
          label="Roots"
          value={params.rootColor}
          unset="default"
          swatches={HAIR_SWATCHES}
          reset={{ color, label: "Match the hair color" }}
          sync={sync}
          touched={touched.at("rootColor")}
          send={(rootColor, coalesce) =>
            invoke("hair.color", { color, rootColor }, { session, quiet: true, coalesce })
          }
        />
      ) : null}
    </PanelGroup>
  );
}
