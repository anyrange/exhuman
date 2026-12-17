import {
  commandsByName,
  InvalidInput,
  InvokeRequest,
  invokeRequest,
  type AnyCommand,
  type CommandInput,
  type CommandOf,
  type CommandOutput,
  type InvokeResult,
  type KnownCommandName,
} from "@exhuman/contracts";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { ExhClient } from "./ExhClient";
import { UnexpectedOutput } from "./errors";

export const commandOf = <N extends KnownCommandName>(name: N): CommandOf<N> => {
  const command = commandsByName.get(name);
  if (command === undefined) throw new globalThis.Error(`Unknown command ${name}`);
  return command as CommandOf<N>;
};

export interface InvokeOptions {
  readonly session?: string | undefined;
  readonly client: string;
  readonly coalesce?: string | undefined;
  readonly includeImage?: boolean | undefined;
}

export interface Invoked<A> extends Omit<InvokeResult, "output"> {
  readonly output: A;
}

const requestFor = (command: string, input: unknown, options: InvokeOptions) =>
  Schema.decodeUnknownEffect(InvokeRequest)({
    command,
    input,
    client: options.client,
    ...(options.session !== undefined ? { session: options.session } : {}),
    ...(options.coalesce !== undefined ? { coalesce: options.coalesce } : {}),
    ...(options.includeImage !== undefined ? { includeImage: options.includeImage } : {}),
  }).pipe(
    Effect.mapError(
      (error) =>
        new InvalidInput({
          reason: `The request for ${command} is malformed: ${error.message}`,
          command,
        }),
    ),
  );

export const invokeAny = Effect.fn("ExhClient.invoke")(function* (
  command: AnyCommand,
  input: unknown,
  options: InvokeOptions,
) {
  const client = yield* ExhClient;
  const request = yield* requestFor(command.name, input, options);
  const result = yield* client["Command.Invoke"](request);
  const output = yield* Schema.decodeUnknownEffect(command.output)(result.output).pipe(
    Effect.mapError(
      (error) => new UnexpectedOutput({ command: command.name, detail: error.message }),
    ),
  );
  return { ...result, output } satisfies Invoked<unknown>;
});

export const invoke = <N extends KnownCommandName>(
  name: N,
  input: CommandInput<N>,
  options: InvokeOptions,
) =>
  invokeAny(commandOf(name), invokeRequest(name, input).input, options).pipe(
    Effect.map((result) => result as Invoked<CommandOutput<N>>),
  );
