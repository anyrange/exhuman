import { NAMED_VIEWS, ViewAngle, Crop } from "@exhuman/contracts";
import * as Schema from "effect/Schema";
import type { FrameRequestInput } from "~/state/viewport";

export interface Framing {
  readonly angle: ViewAngle;
  readonly crop: Crop;
}

export const isAngle = Schema.is(ViewAngle);
export const isCrop = Schema.is(Crop);

const NAMED = Object.entries(NAMED_VIEWS);

export const framingOf = (request: FrameRequestInput): Framing | undefined => {
  if (request.camera !== undefined) return undefined;
  const named = NAMED.find(([name]) => name === (request.view ?? "front"))?.[1] ?? {
    view: "front",
    crop: "full",
  };
  return { angle: request.angle ?? named.view, crop: request.crop ?? named.crop };
};

// Named views are used wherever one fits, so the viewport's own view buttons
// light up for them. "top" carries the angles that have no named view.
export const requestFor = (current: FrameRequestInput, framing: Framing): FrameRequestInput => {
  const { camera: _camera, angle: _angle, crop: _crop, ...rest } = current;
  const exact = NAMED.find(([, view]) => view.view === framing.angle && view.crop === framing.crop);
  if (exact !== undefined) return { ...rest, view: exact[0] };
  const sameAngle = NAMED.find(([, view]) => view.view === framing.angle && view.crop === "full");
  return sameAngle !== undefined
    ? { ...rest, view: sameAngle[0], crop: framing.crop }
    : { ...rest, view: "top", angle: framing.angle, crop: framing.crop };
};
