import { ExhRpcs, InvokeRequest } from "@exhuman/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as RpcTest from "effect/rpc/RpcTest";
import * as Schema from "effect/Schema";
import { ExhClient } from "~/rpc/ExhClient";
import * as FakeDaemon from "./FakeDaemon";
import * as FrameRenderer from "./FrameRenderer";
import * as Handlers from "./handlers";

export const layerClient = (
  options: FakeDaemon.FakeOptions = FakeDaemon.defaultOptions,
  renderer: Layer.Layer<FrameRenderer.FrameRenderer> = FrameRenderer.layerCanvas,
) =>
  Layer.effect(ExhClient, RpcTest.makeClient(ExhRpcs)).pipe(
    Layer.provideMerge(Handlers.layer),
    Layer.provideMerge(FakeDaemon.layer(options)),
    Layer.provide(renderer),
  );

export interface FakeHandle {
  readonly agent: (
    command: string,
    input?: unknown,
    options?: { readonly client?: string; readonly session?: string },
  ) => Promise<unknown>;
}

declare global {
  interface Window {
    __exhFake?: FakeHandle;
  }
}

export const layerBrowser = Layer.effectDiscard(
  Effect.gen(function* () {
    const daemon = yield* FakeDaemon.FakeDaemon;
    const run = Effect.runPromise;
    window.__exhFake = {
      agent: (command, input = {}, options = {}) =>
        run(
          Schema.decodeUnknownEffect(InvokeRequest)({
            command,
            input,
            session: options.session ?? "hero",
            client: options.client ?? "mcp",
          }).pipe(
            Effect.flatMap(daemon.invoke),
            Effect.match({
              onFailure: (error) => ({ error: error.message }),
              onSuccess: (result) => result.output,
            }),
          ),
        ),
    };
  }),
).pipe(Layer.provideMerge(layerClient()));
