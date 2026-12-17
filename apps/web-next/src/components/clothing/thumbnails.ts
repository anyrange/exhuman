import type { Garment } from "./clothing";

declare global {
  interface ImportMetaEnv {
    readonly VITE_EXH_THUMBS_URL?: string;
  }
}

export const thumbnailUrl = (
  garment: Pick<Garment, "id" | "type" | "slot">,
  base: string | undefined = import.meta.env.VITE_EXH_THUMBS_URL,
) =>
  base === undefined || base === ""
    ? undefined
    : `${base.replace(/\/$/, "")}/${encodeURIComponent(garment.slot === null ? garment.type : garment.id)}.webp`;
