import type { CommandInput, KnownCommandName } from "@exhuman/contracts";
import { useCommand } from "~/hooks/useCommand";
import { useSectionScope } from "./scope";

export interface CallOf<N extends KnownCommandName> {
  readonly name: N;
  readonly input: CommandInput<N>;
}

export type Call = { [N in KnownCommandName]: CallOf<N> }[KnownCommandName];

export const call = <N extends KnownCommandName>(name: N, input: CommandInput<N>): CallOf<N> => ({
  name,
  input,
});

// One command with several parts is one undo step; several commands in a row are not.
export const asOneStep = (calls: ReadonlyArray<Call>): Call | undefined => {
  const [first, ...rest] = calls;
  if (first === undefined || rest.length === 0) return first;
  return call("run", {
    commands: calls.map(({ name, input }) => ({
      command: name,
      input: input as Readonly<Record<string, unknown>>,
    })),
  });
};

const COALESCE_LIMIT = 64;

export const coalesceKey = (name: string, gesture: string) =>
  `${name.slice(0, COALESCE_LIMIT - gesture.length - 1)}.${gesture}`;

export function useSend(site: string) {
  const { session } = useSectionScope();
  const { invokeUnknown } = useCommand(`${session}:${site}`);
  return ({ name, input }: Call, coalesce?: string) =>
    invokeUnknown(name, input, { session, coalesce, quiet: true });
}
