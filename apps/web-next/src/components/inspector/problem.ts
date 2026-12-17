import { failureOf, type RunExit } from "~/hooks/useCommand";
import { describeError, errorMessage, type ClientError } from "~/rpc/errors";

export interface Problem {
  readonly message: string;
  readonly unavailable: boolean;
}

export const wrongValue = (message: string): Problem => ({ message, unavailable: false });

export const problemOf = (error: ClientError): Problem => {
  const view = describeError(error);
  return {
    message: view.issues[0]?.message ?? errorMessage(error),
    unavailable: view.tag === "FeatureUnavailable",
  };
};

export const problemIn = (exit: RunExit<unknown>): Problem | undefined => {
  const failure = failureOf(exit);
  return failure === undefined ? undefined : problemOf(failure);
};
