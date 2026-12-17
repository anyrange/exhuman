import { FIGURES, figurePoints, type Point } from "./figure";

const path = (points: ReadonlyArray<Point>) =>
  points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");

export function PoseFigure({ pose }: { readonly pose: string }) {
  const figure = FIGURES[pose];
  if (figure === undefined) return <span className="h-9" />;
  const points = figurePoints(figure);
  return (
    <svg
      aria-hidden
      viewBox="-3 1 30 37"
      className="h-9 w-auto"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx={points.head[0]} cy={points.head[1]} r={2.7} fill="currentColor" stroke="none" />
      <polyline points={path([points.neck, points.pelvis])} />
      {[...points.arms, ...points.legs].map((limb) => (
        <polyline
          key={path(limb)}
          points={path(limb[0] === points.neck ? limb : [anchor(limb[0], points), ...limb])}
        />
      ))}
    </svg>
  );
}

const anchor = (start: Point, points: { readonly neck: Point; readonly pelvis: Point }): Point =>
  Math.abs(start[1] - points.neck[1]) < Math.abs(start[1] - points.pelvis[1])
    ? points.neck
    : points.pelvis;
