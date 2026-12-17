import { describeError, errorMessage, type ClientError } from "~/rpc/errors";

export interface Problem {
  readonly message: string;
  readonly unavailable: boolean;
}

export const problemOf = (error: ClientError): Problem => {
  const view = describeError(error);
  return {
    message: view.issues[0]?.message ?? errorMessage(error),
    unavailable: view.tag === "FeatureUnavailable",
  };
};
