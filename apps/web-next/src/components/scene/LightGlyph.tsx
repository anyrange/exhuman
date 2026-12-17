const radians = (degrees: number) => (degrees * Math.PI) / 180;

const Frame = ({ children }: { readonly children: React.ReactNode }) => (
  <svg
    aria-hidden
    viewBox="0 0 16 16"
    className="size-4 shrink-0 text-muted-foreground"
    fill="none"
    stroke="currentColor"
  >
    {children}
  </svg>
);

function AngleGlyph({ value }: { readonly value: number }) {
  const x = 8 + Math.sin(radians(value)) * 6;
  const y = 8 + Math.cos(radians(value)) * 6;
  return (
    <Frame>
      <circle cx={8} cy={8} r={6} opacity={0.5} />
      <circle cx={8} cy={8} r={1.8} fill="currentColor" stroke="none" />
      <circle cx={x} cy={y} r={2} className="fill-tape stroke-tape-ink" strokeWidth={0.75} />
    </Frame>
  );
}

function ElevationGlyph({ value }: { readonly value: number }) {
  const x = 3 + Math.cos(radians(value)) * 10;
  const y = 11 - Math.sin(radians(value)) * 9;
  return (
    <Frame>
      <path d="M1 11H15" opacity={0.5} />
      <path d={`M3 11L${x} ${y}`} />
      <circle cx={x} cy={y} r={2} className="fill-tape stroke-tape-ink" strokeWidth={0.75} />
    </Frame>
  );
}

export const warmthColor = (value: number) =>
  value >= 0
    ? `color-mix(in oklab, oklch(0.8 0.15 65) ${Math.min(100, value)}%, white)`
    : `color-mix(in oklab, oklch(0.75 0.13 245) ${Math.min(100, -value)}%, white)`;

const WarmthGlyph = ({ value }: { readonly value: number }) => (
  <span
    aria-hidden
    className="size-3 shrink-0 rounded-full border border-foreground/30"
    style={{ backgroundColor: warmthColor(value) }}
  />
);

export const LIGHT_GLYPHS: Readonly<
  Record<string, (value: number) => React.ReactElement | undefined>
> = {
  lightAngle: (value) => <AngleGlyph value={value} />,
  keyElevation: (value) => <ElevationGlyph value={value} />,
  keyWarmth: (value) => <WarmthGlyph value={value} />,
};
