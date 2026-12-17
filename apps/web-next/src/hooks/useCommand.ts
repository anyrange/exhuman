import { useAtomSet, useAtomValue } from "@effect/atom-react";
import type { CommandInput, CommandOutput, KnownCommandName } from "@exhuman/contracts";
import * as Cause from "effect/Cause";
import * as Exit from "effect/Exit";
import * as Option from "effect/Option";
import { AsyncResult } from "effect/reactivity";
import type { Invoked } from "~/rpc/commands";
import { describeError, errorMessage, type ClientError } from "~/rpc/errors";
import { commandQueryAtom, runCommandAtom, type QueryResult } from "~/state/commands";
import { pushToast, toastsAtom } from "~/state/toasts";

export interface RunOptions {
  readonly session?: string | undefined;
  readonly coalesce?: string | undefined;
  readonly includeImage?: boolean | undefined;
  readonly quiet?: boolean;
}

export type RunExit<A> = Exit.Exit<Invoked<A>, ClientError>;

export const failureOf = <A>(exit: RunExit<A>): ClientError | undefined =>
  Exit.isFailure(exit) ? Option.getOrUndefined(Cause.findErrorOption(exit.cause)) : undefined;

export function useCommand(site: string) {
  const atom = runCommandAtom(site);
  const result = useAtomValue(atom);
  const run = useAtomSet(atom, { mode: "promiseExit" });
  const setToasts = useAtomSet(toastsAtom);

  async function invokeUnknown(
    name: KnownCommandName,
    input: unknown,
    options: RunOptions = {},
  ): Promise<RunExit<unknown>> {
    const exit = await run({
      name,
      input,
      session: options.session,
      coalesce: options.coalesce,
      includeImage: options.includeImage,
    });
    const error = failureOf(exit);
    if (error !== undefined && options.quiet !== true) {
      setToasts((toasts) =>
        pushToast(toasts, {
          command: name,
          message: errorMessage(error),
          error: describeError(error),
        }),
      );
    }
    return exit;
  }

  function invoke<N extends KnownCommandName>(
    name: N,
    input: CommandInput<N>,
    options: RunOptions = {},
  ): Promise<RunExit<CommandOutput<N>>> {
    return invokeUnknown(name, input, options) as Promise<RunExit<CommandOutput<N>>>;
  }

  return { invoke, invokeUnknown, pending: AsyncResult.isWaiting(result), result };
}

export function useQuery<N extends KnownCommandName>(
  name: N,
  input: CommandInput<N>,
  session?: string,
): QueryResult<N> {
  return useAtomValue(commandQueryAtom(name, input, session));
}
