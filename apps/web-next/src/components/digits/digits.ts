import type { Side } from "@exhuman/contracts";
import * as Schema from "effect/Schema";
import type { Values } from "~/components/inspector/touched";

const DigitValues = Schema.Record(Schema.String, Schema.Finite);

// Shared values sit next to the two per-side records, which override them.
export const Digits = Schema.Record(Schema.String, Schema.Union([Schema.Finite, DigitValues]));
export type Digits = typeof Digits.Type;

export type DigitsCommand = "hands.set" | "feet.set";

export const digitId = (key: string) => `digits.${key}`;

export const digitValue = (digits: Digits, side: "left" | "right", key: string) => {
  const own = digits[side];
  const shared = digits[key];
  const ownValue = typeof own === "object" ? own[key] : undefined;
  return ownValue ?? (typeof shared === "number" ? shared : 0);
};

export const sidesOf = (side: Side): ReadonlyArray<"left" | "right"> =>
  side === "both" ? ["left", "right"] : [side];

export const setKeys = (digits: Digits, side: Side, keys: ReadonlyArray<string>) =>
  keys.filter((key) =>
    sidesOf(side).some((entry) => Math.abs(digitValue(digits, entry, key)) >= 0.005),
  );

export const digitValues = (digits: Digits, keys: ReadonlyArray<string>): Values =>
  Object.fromEntries(
    keys.map((key) => [
      digitId(key),
      `${digitValue(digits, "left", key)}|${digitValue(digits, "right", key)}`,
    ]),
  );
