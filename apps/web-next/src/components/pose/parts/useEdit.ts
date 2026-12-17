import type { CommandInput, KnownCommandName } from "@exhuman/contracts";
import { useState } from "react";
import { failureOf, useCommand } from "~/hooks/useCommand";
import { problemOf, type Problem } from "./problem";
import { caughtUp, useSectionSync } from "./sync";

interface PendingEdit {
  readonly tag: string;
  readonly until: number | undefined;
}

export function useEdit(site: string) {
  const sync = useSectionSync();
  const { invoke } = useCommand(site);
  const [problem, setProblem] = useState<Problem | undefined>(undefined);
  const [pending, setPending] = useState<PendingEdit | undefined>(undefined);

  const run = async <N extends KnownCommandName>(name: N, input: CommandInput<N>, tag = "edit") => {
    setPending({ tag, until: undefined });
    setProblem(undefined);
    const exit = await invoke(name, input, { session: sync.session, quiet: true });
    const failure = failureOf(exit);
    if (failure !== undefined) {
      setProblem(problemOf(failure));
      setPending(undefined);
      return exit;
    }
    const revision = exit._tag === "Success" ? exit.value.change?.revision : undefined;
    setPending({ tag, until: revision ?? sync.revision });
    return exit;
  };

  return {
    run,
    problem,
    pending: pending !== undefined && !caughtUp(sync, pending.until) ? pending.tag : undefined,
  };
}
