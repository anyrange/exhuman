import { ExhRpcs } from "@exhuman/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as RpcClient from "effect/rpc/RpcClient";
import type { RpcClientError } from "effect/rpc/RpcClientError";
import type * as RpcGroup from "effect/rpc/RpcGroup";
import * as RpcSerialization from "effect/rpc/RpcSerialization";
import * as Socket from "effect/socket/Socket";

export type ExhRpc = RpcGroup.Rpcs<typeof ExhRpcs>;

export class ExhClient extends Context.Service<
  ExhClient,
  RpcClient.RpcClient<ExhRpc, RpcClientError>
>()("exhuman/web/ExhClient") {}

export type Serialization = "json" | "binary";

export const layerSocket = (options: {
  readonly url: string;
  readonly serialization: Serialization;
}) =>
  Layer.effect(ExhClient, RpcClient.make(ExhRpcs)).pipe(
    Layer.provide(RpcClient.layerProtocolSocket({ retryTransientErrors: true })),
    Layer.provide(Socket.layerWebSocket(options.url)),
    Layer.provide(Socket.layerWebSocketConstructorGlobal),
    Layer.provide(
      options.serialization === "binary"
        ? RpcSerialization.layerSchemaBinary()
        : RpcSerialization.layerJson,
    ),
  );

export const withClient = <A, E, R>(
  f: (client: ExhClient["Service"]) => Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R | ExhClient> =>
  Effect.gen(function* () {
    const client = yield* ExhClient;
    return yield* f(client);
  });
