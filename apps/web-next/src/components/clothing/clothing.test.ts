import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { decodeCatalog } from "~/components/hair/controls/catalog";
import { changedKeys } from "~/components/hair/controls/useTouched";
import * as FrameRenderer from "~/fake/FrameRenderer";
import { layerClient } from "~/fake/layer";
import { invoke } from "~/rpc/commands";
import {
  byCategory,
  categoryOf,
  changedItems,
  clothingValues,
  filterGarments,
  fitControls,
  flatOf,
  garmentOf,
  regionColor,
  regionFabric,
  wornLook,
} from "./clothing";
import { thumbnailUrl } from "./thumbnails";

const web = { client: "web.test", session: "hero" };
const layer = () =>
  layerClient(
    { latency: 0, sessions: [{ name: "hero", preset: "asian" }] },
    FrameRenderer.layerStub,
  );
const readClothes = invoke("clothing.list", { regions: true }, web).pipe(
  Effect.map((result) => result.output),
);
const readGarments = invoke("catalog.list", { kind: "garments" }, web).pipe(
  Effect.flatMap((result) => decodeCatalog("garments", result.output)),
);
const readLooks = invoke("catalog.list", { kind: "looks" }, web).pipe(
  Effect.flatMap((result) => decodeCatalog("looks", result.output)),
);

const garment = (id: string, type: string, slot: string | null, name = id) => ({
  id,
  name,
  type,
  slot,
  accessory: slot === null && type === id,
});

describe("garment catalog", () => {
  it("sorts garments into categories, with or without a slot", () => {
    assert.strictEqual(categoryOf(garment("parka", "parka", "coat")), "Tops");
    assert.strictEqual(categoryOf(garment("plaid", "skirt", null)), "Bottoms");
    assert.strictEqual(categoryOf(garment("stud", "stud", null)), "Accessories");
    assert.strictEqual(categoryOf(garment("cape", "cape", "somethingNew")), "Accessories");
  });

  it("draws a fitting flat for each kind of garment", () => {
    assert.strictEqual(flatOf(garment("tee", "tee", "top", "Cotton T-shirt")), "tee");
    assert.strictEqual(flatOf(garment("hoodie", "hoodie", "top")), "longSleeve");
    assert.strictEqual(flatOf(garment("longTee", "longTee", "top", "Long tee")), "longSleeve");
    assert.strictEqual(flatOf(garment("plaid", "skirt", null)), "skirt");
    assert.strictEqual(flatOf(garment("run", "run", "bottom", "Running shorts")), "shorts");
    assert.strictEqual(flatOf(garment("chelsea", "chelsea", "feet", "Chelsea boots")), "boot");
    assert.strictEqual(flatOf(garment("signet", "signet", null, "Signet ring")), "ring");
  });

  it.effect("searches within a category and keeps every garment reachable", () =>
    Effect.gen(function* () {
      const garments = yield* readGarments;
      assert.strictEqual(
        byCategory(garments).flatMap((group) => group.garments).length,
        garments.length,
      );
      assert.deepStrictEqual(
        filterGarments(garments, " BOOT ", "All").map(({ id }) => id),
        ["ankleBoots"],
      );
      assert.deepStrictEqual(filterGarments(garments, "boot", "Tops"), []);
    }).pipe(Effect.provide(layer())),
  );

  it("builds thumbnail addresses from the id, or the type for slotless garments", () => {
    const base = "http://127.0.0.1/thumbs/";
    assert.strictEqual(
      thumbnailUrl(garment("tee", "tee", "top"), base),
      "http://127.0.0.1/thumbs/tee.webp",
    );
    assert.strictEqual(
      thumbnailUrl(garment("plaid", "skirt", null), base),
      "http://127.0.0.1/thumbs/skirt.webp",
    );
    assert.isUndefined(thumbnailUrl(garment("tee", "tee", "top"), undefined));
  });
});

describe("fitControls", () => {
  it("takes ranges from the daemon, then known ones, then widens to the value", () => {
    const { sliders, switches } = fitControls(
      { ease: 12, inclination: 3, novelty: 140, autoSize: true, cut: "slim" },
      { ease: [-40, 80] },
    );
    assert.deepStrictEqual(
      sliders.map(({ key, label, min, max, neutral }) => [key, label, min, max, neutral]),
      [
        ["ease", "Ease", -40, 80, 0],
        ["inclination", "Band tilt", -15, 15, 0],
        ["novelty", "Novelty", 0, 140, undefined],
      ],
    );
    assert.deepStrictEqual(switches, [{ key: "autoSize", label: "Follow body size", value: true }]);
  });

  it("steps finely over narrow ranges", () => {
    assert.strictEqual(
      fitControls({ thickness: 1 }, { thickness: [0.4, 3] }).sliders[0]?.step,
      0.05,
    );
  });
});

describe("worn garments", () => {
  it.effect("recognises the outfit being worn until a piece changes", () =>
    Effect.gen(function* () {
      const looks = yield* readLooks;
      assert.isUndefined(wornLook((yield* readClothes).items, looks));
      yield* invoke("clothing.look", { look: "evening" }, web);
      assert.strictEqual(wornLook((yield* readClothes).items, looks)?.id, "evening");
      yield* invoke("clothing.remove", { garment: "tights" }, web);
      assert.isUndefined(wornLook((yield* readClothes).items, looks));
      yield* invoke("clothing.remove", { garment: "all" }, web);
      assert.isUndefined(wornLook([], [{ id: "bare", name: "Bare", garments: [] }]));
    }).pipe(Effect.provide(layer())),
  );

  it.effect("reads each region's own color and fabric", () =>
    Effect.gen(function* () {
      const added = yield* invoke("clothing.add", { garment: "fieldCoat" }, web);
      yield* invoke(
        "clothing.dye",
        { garment: added.output.id, color: "#24503f", region: "lining" },
        web,
      );
      const coat = (yield* readClothes).items.find((item) => item.id === added.output.id);
      assert.isDefined(coat);
      assert.strictEqual(regionColor(coat, "lining"), "#24503f");
      assert.strictEqual(regionFabric(coat, "lining"), "satin");
      assert.strictEqual(regionColor(coat, "whole"), coat.color);
      assert.isNull(regionColor(coat, "missing"));
      assert.strictEqual(garmentOf(coat, yield* readGarments).id, "fieldCoat");
      assert.strictEqual(garmentOf(coat, []).name, "Field coat");
    }).pipe(Effect.provide(layer())),
  );

  it.effect("names the garments another client touched", () =>
    Effect.gen(function* () {
      const before = yield* readClothes;
      yield* invoke("clothing.dye", { garment: "tee", color: "#8e2f3c" }, web);
      yield* invoke("clothing.remove", { garment: "trackShorts" }, web);
      yield* invoke("clothing.visible", { garment: "all", visible: false }, web);
      const after = yield* readClothes;
      const keys = changedKeys(clothingValues(before), clothingValues(after));
      assert.deepStrictEqual(changedItems(keys, after.items), [
        "show clothing",
        "Cotton tee",
        "1 removed",
      ]);
    }).pipe(Effect.provide(layer())),
  );
});
