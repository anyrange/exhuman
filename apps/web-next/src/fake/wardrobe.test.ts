import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { invoke } from "~/rpc/commands";
import * as FrameRenderer from "./FrameRenderer";
import { layerClient } from "./layer";

const web = { client: "web.test", session: "hero" };
const layer = () =>
  layerClient(
    { latency: 0, sessions: [{ name: "hero", preset: "asian" }] },
    FrameRenderer.layerStub,
  );
const items = invoke("clothing.list", { regions: true }, web).pipe(
  Effect.map((result) => result.output.items),
);

describe("fake hair", () => {
  it.effect("keeps the color for procedural cuts and takes a studio groom's own", () =>
    Effect.gen(function* () {
      yield* invoke("hair.color", { color: "#2f5d73" }, web);
      const cut = yield* invoke("hair.set", { style: "silk" }, web);
      assert.strictEqual(cut.output.color, "#2f5d73");
      const groom = yield* invoke("hair.set", { style: "Hair_M_BobStraight" }, web);
      assert.notStrictEqual(groom.output.color, "#2f5d73");
    }).pipe(Effect.provide(layer())),
  );

  it.effect("rejects what the engine rejects, naming the value", () =>
    Effect.gen(function* () {
      const range = yield* invoke("hair.groom", { values: { curl: 400 } }, web).pipe(Effect.flip);
      assert.isTrue(range._tag === "InvalidInput" && range.issues?.[0]?.path === "values.curl");
      const zone = yield* invoke("hair.groom", { values: { gloss: 10 }, zone: "back" }, web).pipe(
        Effect.flip,
      );
      assert.strictEqual(zone._tag, "InvalidInput");
      yield* invoke("hair.set", { style: "none" }, web);
      const bald = yield* invoke("hair.color", { color: "#2f5d73" }, web).pipe(Effect.flip);
      assert.strictEqual(bald._tag, "InvalidInput");
    }).pipe(Effect.provide(layer())),
  );
});

describe("fake wardrobe", () => {
  it.effect("hides what a new garment replaces and lists the outermost first", () =>
    Effect.gen(function* () {
      const added = yield* invoke("clothing.add", { garment: "slipDress" }, web);
      assert.sameMembers([...added.output.hidden], ["Cotton tee", "Track shorts"]);
      yield* invoke("clothing.add", { garment: "fieldCoat" }, web);
      assert.strictEqual((yield* items)[0]?.name, "Field coat");
    }).pipe(Effect.provide(layer())),
  );

  it.effect("dyes every part through whole, and one part alone", () =>
    Effect.gen(function* () {
      yield* invoke("clothing.dye", { garment: "tee", color: "#2c4a6b" }, web);
      yield* invoke("clothing.dye", { garment: "tee", color: "#e0a33a", region: "collar" }, web);
      const detail = (yield* items).find((item) => item.preset === "tee")?.detail;
      assert.strictEqual(detail?.sleeves?.material.color, "#2c4a6b");
      assert.strictEqual(detail?.collar?.material.color, "#e0a33a");
    }).pipe(Effect.provide(layer())),
  );

  it.effect("clamps fit values to the reported ranges and rejects unknown ones", () =>
    Effect.gen(function* () {
      const fit = yield* invoke("clothing.fit", { garment: "tee", values: { ease: 999 } }, web);
      const { fitRanges } = (yield* invoke("clothing.list", { regions: true }, web)).output;
      assert.strictEqual(fit.output.values?.ease, fitRanges?.ease?.[1]);
      const unknown = yield* invoke(
        "clothing.fit",
        { garment: "tee", values: { tilt: 4 } },
        web,
      ).pipe(Effect.flip);
      assert.strictEqual(unknown._tag, "InvalidInput");
    }).pipe(Effect.provide(layer())),
  );
});
