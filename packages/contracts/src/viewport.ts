import * as Schema from "effect/Schema";
import { renderViewFields } from "./commands/output.ts";
import {
  EncodedImage,
  HexColor,
  ImageFormat,
  Revision,
  SessionName,
  StateHash,
  ViewerId,
  Viewpoint,
  withDefault,
} from "./primitives.ts";

export const FrameRequest = Schema.Struct({
  ...renderViewFields,
  background: Schema.optionalKey(HexColor.annotate({ description: "Solid background color" })),
  width: Schema.Int.check(Schema.isBetween({ minimum: 64, maximum: 2560 })).pipe(withDefault(512)),
  height: Schema.Int.check(Schema.isBetween({ minimum: 64, maximum: 2560 })).pipe(withDefault(683)),
  format: ImageFormat.pipe(withDefault("jpeg")),
  quality: Schema.Finite.check(Schema.isBetween({ minimum: 0.3, maximum: 1 })).pipe(
    withDefault(0.82),
  ),
}).annotate({
  description:
    "A preview frame: render options without a file. Frames are not journaled, written to disk or announced.",
});
export type FrameRequest = typeof FrameRequest.Type;

export const Frame = Schema.Struct({
  image: EncodedImage,
  camera: Viewpoint.annotate({ description: "The camera actually used" }),
  revision: Revision.annotate({ description: "Journal revision the frame shows" }),
  stateHash: Schema.optionalKey(StateHash),
  renderMs: Schema.Finite.annotate({ description: "Time in the daemon" }),
});
export type Frame = typeof Frame.Type;

export const ViewportTarget = {
  session: SessionName,
  viewer: ViewerId.annotate({
    description:
      "Latest wins per viewer: a newer request replaces a queued one. Viewers do not cancel each other.",
  }),
};
