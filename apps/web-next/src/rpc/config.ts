import type { Serialization } from "./ExhClient";

export type Backend =
  | { readonly _tag: "fake" }
  | { readonly _tag: "socket"; readonly url: string; readonly serialization: Serialization };

export interface BackendSources {
  readonly search: string;
  readonly origin: string;
  readonly env: {
    readonly backend?: string | undefined;
    readonly url?: string | undefined;
    readonly serialization?: string | undefined;
  };
  readonly dev: boolean;
}

export const defaultSocketUrl = (origin: string) => `${origin.replace(/^http/, "ws")}/v1/rpc`;

export const resolveBackend = ({ search, origin, env, dev }: BackendSources): Backend => {
  const params = new URLSearchParams(search);
  const backend = params.get("backend") ?? env.backend ?? (dev ? "fake" : "socket");
  if (backend === "fake") return { _tag: "fake" };
  const serialization =
    (params.get("serialization") ?? env.serialization) === "binary" ? "binary" : "json";
  return {
    _tag: "socket",
    url: params.get("rpc") ?? env.url ?? defaultSocketUrl(origin),
    serialization,
  };
};
