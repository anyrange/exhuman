import { AsyncResult } from "effect/reactivity";
import { useQuery } from "~/hooks/useCommand";
import type { HistoryStep } from "./steps";

const NO_STEPS: ReadonlyArray<HistoryStep> = [];

// The same limit as the History tab, so both share one request.
export const useSteps = (session: string): ReadonlyArray<HistoryStep> => {
  const history = useQuery("history", { limit: 60 }, session);
  return AsyncResult.isSuccess(history) ? history.value.output.undo : NO_STEPS;
};
