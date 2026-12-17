import type { DigitControl, DigitPresetValues, Side } from "@exhuman/contracts";
import { useState } from "react";
import { useCommand } from "~/hooks/useCommand";
import { humanize, labelOf, type CatalogEntry } from "./parts/catalog";
import { ChoiceGrid } from "./parts/ChoiceGrid";
import { ProblemText } from "./parts/Feedback";
import { FoldGroup } from "./parts/FoldGroup";
import { Segments } from "./parts/Segments";
import { useSectionSync } from "./parts/sync";
import { useEdit } from "./parts/useEdit";
import { formatNumber, ValueRow } from "./parts/ValueRow";
import { activePreset, digitValue, NEUTRAL, setCount, type Digits } from "./state";

type DigitsCommand = "hands.set" | "feet.set";

const SIDES = ["both", "left", "right"] as const;

const groupsOf = (controls: ReadonlyArray<DigitControl>) => [
  ...new Set(controls.map((control) => control.group)),
];

function DigitRow({
  command,
  control,
  digits,
  side,
  touchedSeq,
}: {
  readonly command: DigitsCommand;
  readonly control: DigitControl;
  readonly digits: Digits;
  readonly side: Side;
  readonly touchedSeq: number | undefined;
}) {
  const { session } = useSectionSync();
  const { invoke } = useCommand(`${command}:${control.key}`);
  const left = digitValue(digits, "left", control.key);
  const right = digitValue(digits, "right", control.key);
  const split = side === "both" && left !== right;
  return (
    <ValueRow
      id={`${command}-${control.key}`}
      label={control.label}
      name={`${control.group} ${control.label}`}
      value={side === "right" ? right : left}
      min={control.min}
      max={control.max}
      step={1}
      unit={control.unit}
      defaultValue={0}
      note={split ? `L ${formatNumber(left, 1)} R ${formatNumber(right, 1)}` : undefined}
      touchedSeq={touchedSeq}
      send={(value, gesture) =>
        invoke(
          command,
          { values: { [control.key]: value }, side },
          {
            session,
            quiet: true,
            ...(gesture !== undefined ? { coalesce: `${control.key}.${side}.${gesture}` } : {}),
          },
        )
      }
    />
  );
}

export function DigitsPanel({
  title,
  command,
  controls,
  presets,
  catalog,
  digits,
  defaultOpen,
  touchedSeq,
}: {
  readonly title: "Hands" | "Feet";
  readonly command: DigitsCommand;
  readonly controls: ReadonlyArray<DigitControl>;
  readonly presets: Readonly<Record<string, DigitPresetValues>>;
  readonly catalog: ReadonlyArray<CatalogEntry>;
  readonly digits: Digits;
  readonly defaultOpen: boolean;
  readonly touchedSeq: (...prefixes: ReadonlyArray<string>) => number | undefined;
}) {
  const [side, setSide] = useState<Side>("both");
  const preset = useEdit(`${command}:preset`);
  const active = activePreset(digits, side, controls, presets);
  const overall = activePreset(digits, "both", controls, presets);
  const set = setCount(digits, "both", controls);
  const neutral = Object.fromEntries(controls.map((control) => [control.key, 0]));
  const left = activePreset(digits, "left", controls, presets);
  const right = activePreset(digits, "right", controls, presets);
  const summary =
    overall !== undefined
      ? humanize(overall)
      : left !== undefined && right !== undefined
        ? `left ${left}, right ${right}`
        : `${set} control${set === 1 ? "" : "s"} set`;

  return (
    <FoldGroup title={title} meta={summary} defaultOpen={defaultOpen}>
      <div className="flex flex-col gap-2" data-digits={command}>
        <Segments
          label={`${title} side`}
          value={side}
          choices={SIDES.map((entry) => ({ id: entry, label: humanize(entry) }))}
          onSelect={(next) => {
            const picked = SIDES.find((entry) => entry === next);
            if (picked !== undefined) setSide(picked);
          }}
        />
        <ChoiceGrid
          label={`${title} preset`}
          columns={4}
          value={active}
          pending={preset.pending}
          disabled={preset.problem?.unavailable === true}
          choices={[
            { id: NEUTRAL, label: "Neutral" },
            ...catalog.map((entry) => ({ id: entry.id, label: labelOf(entry) })),
          ]}
          onSelect={(id) =>
            void preset.run(
              command,
              id === NEUTRAL ? { values: neutral, side } : { preset: id, side },
              id,
            )
          }
        />
        <ProblemText problem={preset.problem} />
        <div className="flex flex-col">
          {groupsOf(controls).map((group, index) => {
            const members = controls.filter((control) => control.group === group);
            const count = setCount(digits, side, members);
            return (
              <FoldGroup
                key={group}
                level="row"
                title={group}
                meta={count > 0 ? `${count} set` : undefined}
                defaultOpen={index === 0}
              >
                {members.map((control) => (
                  <DigitRow
                    key={`${control.key}:${side}`}
                    command={command}
                    control={control}
                    digits={digits}
                    side={side}
                    touchedSeq={touchedSeq(
                      `digits.${control.key}`,
                      `digits.left.${control.key}`,
                      `digits.right.${control.key}`,
                    )}
                  />
                ))}
              </FoldGroup>
            );
          })}
        </div>
      </div>
    </FoldGroup>
  );
}
