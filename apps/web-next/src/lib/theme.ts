import { Atom } from "effect/reactivity";

export type ThemePreference = "light" | "dark" | "system";

const STORAGE_KEY = "exh.theme";

const stored = (): ThemePreference => {
  const value = globalThis.localStorage?.getItem(STORAGE_KEY);
  return value === "light" || value === "dark" ? value : "system";
};

export const themeAtom = Atom.make<ThemePreference>(stored()).pipe(Atom.keepAlive);

const systemDark = () => globalThis.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;

export const isDark = (preference: ThemePreference) =>
  preference === "dark" || (preference === "system" && systemDark());

export const applyTheme = (preference: ThemePreference) => {
  if (preference === "system") globalThis.localStorage?.removeItem(STORAGE_KEY);
  else globalThis.localStorage?.setItem(STORAGE_KEY, preference);
  document.documentElement.classList.toggle("dark", isDark(preference));
};

export const nextTheme = (preference: ThemePreference): ThemePreference =>
  preference === "system"
    ? systemDark()
      ? "light"
      : "dark"
    : preference === "dark"
      ? "light"
      : "dark";
