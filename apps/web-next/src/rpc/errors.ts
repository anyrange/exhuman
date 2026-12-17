import type { CommandError, InputIssue, NotFound, SessionNotFound } from "@exhuman/contracts";
import type { RpcClientError } from "effect/rpc/RpcClientError";
import * as Schema from "effect/Schema";

export class UnexpectedOutput extends Schema.TaggedError<UnexpectedOutput>()("UnexpectedOutput", {
  command: Schema.String,
  detail: Schema.String,
}) {
  override get message() {
    return `The daemon's result for ${this.command} does not match its contract.`;
  }
}

export type ClientError =
  | CommandError
  | SessionNotFound
  | NotFound
  | RpcClientError
  | UnexpectedOutput;

export interface ErrorView {
  readonly tag: string;
  readonly title: string;
  readonly hint: string | undefined;
  readonly issues: ReadonlyArray<InputIssue>;
}

const TITLES: Record<string, string> = {
  InvalidInput: "Invalid input",
  UnknownCommand: "Unknown command",
  SessionNotFound: "Session not available",
  SessionExists: "Session already exists",
  SessionBusy: "Session busy",
  EngineCrashed: "Editor page crashed",
  EngineFailure: "Editor error",
  FeatureUnavailable: "Not available headlessly",
  NotFound: "Not found",
  SetupRequired: "Assets not installed",
  TermsRequired: "Terms not accepted",
  InternalError: "Daemon error",
  RpcClientError: "Connection problem",
  UnexpectedOutput: "Contract mismatch",
};

export const describeError = (error: ClientError | Error): ErrorView => {
  const tag = "_tag" in error && typeof error._tag === "string" ? error._tag : "Error";
  return {
    tag,
    title: TITLES[tag] ?? "Error",
    hint: "hint" in error && typeof error.hint === "string" ? error.hint : undefined,
    issues: "issues" in error && Array.isArray(error.issues) ? error.issues : [],
  };
};

export const errorMessage = (error: ClientError | Error) =>
  "_tag" in error && error._tag === "RpcClientError"
    ? "The daemon connection dropped. Reconnecting…"
    : error.message;
