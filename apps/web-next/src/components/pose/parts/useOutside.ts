import { useAtomValue } from "@effect/atom-react";
import { useState } from "react";
import type { SectionId } from "~/state/eventLog";
import { outsideBySectionAtom } from "~/state/events";

export const touches = (changed: ReadonlyArray<string>, prefixes: ReadonlyArray<string>) =>
  changed.some((path) =>
    prefixes.some((prefix) => path === prefix || path.startsWith(`${prefix}.`)),
  );

export function useOutside(session: string, section: SectionId) {
  const change = useAtomValue(outsideBySectionAtom(session))[section];
  const [mountedSeq] = useState(() => change?.seq ?? 0);
  const fresh = change !== undefined && change.seq > mountedSeq ? change : undefined;
  return {
    change,
    touchedSeq: (...prefixes: ReadonlyArray<string>) =>
      fresh !== undefined && touches(fresh.changed, prefixes) ? fresh.seq : undefined,
  };
}
