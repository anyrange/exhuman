import { SessionName, type CommandOutput, type Preset } from "@exhuman/contracts";
import * as Schema from "effect/Schema";

export type SessionRow = CommandOutput<"session.list">["sessions"][number];

// catalog.list needs a live session, so the presets a first session starts from are named here.
export const STARTS: ReadonlyArray<{
  readonly id: Preset;
  readonly name: string;
  readonly detail: string;
}> = [
  { id: "asian", name: "Petite", detail: "Starter body with its outfit" },
  { id: "neutral", name: "Neutral", detail: "Unchanged solver body" },
];

export const presetOf = (value: string): Preset =>
  STARTS.find((start) => start.id === value)?.id ?? "asian";

export const isSessionName = Schema.is(SessionName);

export const freeName = (taken: ReadonlyArray<string>) => {
  let index = 1;
  while (taken.includes(`character-${index}`)) index += 1;
  return `character-${index}`;
};

export const nameProblem = (name: string, taken: ReadonlyArray<string>) => {
  if (!isSessionName(name))
    return "Use letters, digits, dots, dashes and underscores, up to 64, starting with a letter or digit.";
  return taken.includes(name) ? `${name} already exists. Choose another name.` : undefined;
};

/** Where a project goes unless a person says otherwise: where it went last, or the home folder. */
export const projectPath = (
  session: string,
  savedPath: string | null | undefined,
  home: string | undefined,
) => savedPath ?? (home === undefined ? "" : `${home}/${session}.exhuman`);
