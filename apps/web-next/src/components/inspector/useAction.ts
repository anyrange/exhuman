import { useAtomValue } from "@effect/atom-react";
import type { CommandOutput, KnownCommandName } from "@exhuman/contracts";
import { useState } from "react";
import type { RunExit } from "~/hooks/useCommand";
import { useSend, type Call, type CallOf } from "./calls";
import { problemIn, type Problem } from "./problem";
import { confirmedWhile, useSectionScope } from "./scope";
import { hasLanded } from "./useLiveEdit";

interface Running {
  readonly tag: string;
  readonly waitFor: number | undefined;
}

// `pending` names the choice that was sent until the section has read the answer back, so a
// choice can look sent without looking chosen.
export function useAction(site: string) {
  const scope = useSectionScope();
  const send = useSend(site);
  const [problem, setProblem] = useState<Problem | undefined>(undefined);
  const [running, setRunning] = useState<Running | undefined>(undefined);
  const waitFor = running?.waitFor;
  const confirmed = useAtomValue(confirmedWhile(waitFor !== undefined, scope));
  const landed = hasLanded(waitFor, confirmed);
  if (landed) setRunning(undefined);

  function run<N extends KnownCommandName>(
    target: CallOf<N>,
    tag?: string,
  ): Promise<RunExit<CommandOutput<N>>>;
  function run(target: Call, tag?: string): Promise<RunExit<unknown>>;
  async function run(target: Call, tag = ""): Promise<RunExit<unknown>> {
    setRunning({ tag, waitFor: undefined });
    setProblem(undefined);
    const exit = await send(target);
    const failed = problemIn(exit);
    setProblem(failed);
    setRunning(
      exit._tag === "Success" ? { tag, waitFor: exit.value.change?.revision ?? 0 } : undefined,
    );
    return exit;
  }

  return {
    run,
    problem,
    setProblem,
    pending: running === undefined || landed ? undefined : running.tag,
  };
}
