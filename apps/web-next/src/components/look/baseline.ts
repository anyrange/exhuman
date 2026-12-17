import { AsyncResult, Atom } from "effect/reactivity";
import * as Option from "effect/Option";
import type { Values } from "~/components/face/controls/touched";
import { commandQueryAtom } from "~/state/commands";
import { lookValues } from "./model";

// look.params reports no defaults, so "put it back" means the value from the first read of the
// session in this tab. The atom stops following the query once it has one.
export const lookBaselineAtom = Atom.family((session: string) =>
  Atom.keepAlive(
    Atom.make((get): Values | undefined => {
      const known = Option.getOrUndefined(get.self<Values | undefined>());
      if (known !== undefined) return known;
      const result = get(commandQueryAtom("look.params", {}, session));
      return AsyncResult.isSuccess(result) ? lookValues(result.value.output) : undefined;
    }),
  ),
);
