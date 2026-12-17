import { IMAGE_MIME, type EncodedImage } from "@exhuman/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { projectScene, type SceneSpec } from "./scene";

export class FrameRenderer extends Context.Service<
  FrameRenderer,
  { readonly render: (scene: SceneSpec) => Effect.Effect<EncodedImage> }
>()("exhuman/web/fake/FrameRenderer") {}

const draw = (context: OffscreenCanvasRenderingContext2D, scene: SceneSpec) => {
  const { width, height } = scene;
  const gradient = context.createLinearGradient(0, 0, 0, height);
  gradient.addColorStop(0, scene.background.top);
  gradient.addColorStop(1, scene.background.bottom);
  context.fillStyle = gradient;
  context.fillRect(0, 0, width, height);
  const { polylines, floor } = projectScene(scene);
  context.lineWidth = Math.max(1, width / 900);
  context.strokeStyle = scene.ink;
  context.globalAlpha = 0.18;
  for (const [from, to] of floor) {
    if (from === undefined || to === undefined) continue;
    context.beginPath();
    context.moveTo(from[0], from[1]);
    context.lineTo(to[0], to[1]);
    context.stroke();
  }
  context.globalAlpha = 0.9;
  for (const line of polylines) {
    const [first, ...rest] = line.points;
    if (first === undefined) continue;
    context.strokeStyle =
      line.tone === "cloth" ? scene.cloth : line.tone === "hair" ? scene.hair : scene.ink;
    context.lineWidth = Math.max(1, width / (line.tone === "body" ? 700 : 450));
    context.beginPath();
    context.moveTo(first[0], first[1]);
    for (const point of rest) context.lineTo(point[0], point[1]);
    context.stroke();
  }
  context.globalAlpha = 0.6;
  context.fillStyle = scene.ink;
  const size = Math.max(10, Math.round(Math.min(width, height) / 64));
  context.font = `${size}px ui-sans-serif, system-ui, sans-serif`;
  context.textAlign = "right";
  context.fillText(scene.label, width - size, size * 4.2);
  context.textAlign = "left";
  context.globalAlpha = 1;
};

export const layerCanvas = Layer.succeed(
  FrameRenderer,
  FrameRenderer.of({
    render: (scene) =>
      Effect.promise(async () => {
        const canvas = new OffscreenCanvas(scene.width, scene.height);
        const context = canvas.getContext("2d");
        if (context !== null) draw(context, scene);
        const blob = await canvas.convertToBlob({
          type: IMAGE_MIME[scene.format],
          quality: scene.quality,
        });
        return {
          format: scene.format,
          width: scene.width,
          height: scene.height,
          bytes: new Uint8Array(await blob.arrayBuffer()),
        };
      }),
  }),
);

export const layerStub = Layer.succeed(
  FrameRenderer,
  FrameRenderer.of({
    render: (scene) =>
      Effect.sync(() => {
        const { polylines } = projectScene(scene);
        const summary = new TextEncoder().encode(
          JSON.stringify({ rings: polylines.length, camera: scene.camera, label: scene.label }),
        );
        return { format: scene.format, width: scene.width, height: scene.height, bytes: summary };
      }),
  }),
);
