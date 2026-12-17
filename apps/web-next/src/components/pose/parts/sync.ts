import { createContext, use } from "react";

export interface SectionSync {
  readonly session: string;
  readonly revision: number;
  readonly synced: boolean;
}

export const SectionSyncContext = createContext<SectionSync>({
  session: "",
  revision: 0,
  synced: false,
});

export const useSectionSync = () => use(SectionSyncContext);

export const caughtUp = (sync: SectionSync, waitFor: number | undefined) =>
  waitFor !== undefined && sync.synced && sync.revision >= waitFor;
