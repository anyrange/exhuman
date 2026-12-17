import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { Atom } from "effect/reactivity";
import { resolveBackend, type Backend } from "~/rpc/config";
import { ExhClient, layerSocket } from "~/rpc/ExhClient";

const randomLabel = () => {
  const bytes = new Uint8Array(4);
  globalThis.crypto.getRandomValues(bytes);
  return `web.${[...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`;
};

export const CLIENT_LABEL = randomLabel();

export const configuredBackend = (): Backend =>
  resolveBackend({
    search: globalThis.location?.search ?? "",
    origin: globalThis.location?.origin ?? "http://127.0.0.1",
    env: {
      backend: import.meta.env.VITE_EXH_BACKEND,
      url: import.meta.env.VITE_EXH_RPC_URL,
      serialization: import.meta.env.VITE_EXH_SERIALIZATION,
    },
    dev: import.meta.env.DEV,
  });

export const layerFor = (backend: Backend): Layer.Layer<ExhClient> =>
  backend._tag === "fake"
    ? Layer.unwrap(
        Effect.promise(() => import("~/fake/layer")).pipe(
          Effect.map((module) => module.layerBrowser),
        ),
      )
    : layerSocket(backend);

export const BACKEND = configuredBackend();

export const clientLayerAtom = Atom.keepAlive(Atom.readable(() => layerFor(BACKEND)));

export const exhRuntime = Atom.runtime((get) => get(clientLayerAtom));
