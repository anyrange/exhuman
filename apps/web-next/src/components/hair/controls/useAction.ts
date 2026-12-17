import type { CommandInput, CommandOutput, KnownCommandName } from "@exhuman/contracts";
import { useState } from "react";
import { failureOf, useCommand, type RunExit } from "~/hooks/useCommand";
import { failureText } from "./useConfirmedValue";

export function useAction(site: string, session: string) {
  const { invoke, pending } = useCommand(`${session}:${site}`);
  const [error, setError] = useState<string | undefined>(undefined);

  async function run<N extends KnownCommandName>(
    name: N,
    input: CommandInput<N>,
  ): Promise<RunExit<CommandOutput<N>>> {
    const exit = await invoke(name, input, { session, quiet: true });
    const failure = failureOf(exit);
    setError(failure === undefined ? undefined : failureText(failure));
    return exit;
  }

  return { run, pending, error };
}
