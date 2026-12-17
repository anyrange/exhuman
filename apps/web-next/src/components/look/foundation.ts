export const FOUNDATION_COLUMNS = 7;
export const FOUNDATION_SHADES = 35;

type Rgb = readonly [number, number, number];

const channel = (hex: string, at: number) => {
  const value = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
};

export const toLinear = (hex: string): Rgb => [channel(hex, 1), channel(hex, 3), channel(hex, 5)];

const toHex = (rgb: ReadonlyArray<number>) =>
  `#${rgb
    .map((value) => {
      const encoded = value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055;
      return Math.round(Math.min(1, Math.max(0, encoded)) * 255)
        .toString(16)
        .padStart(2, "0");
    })
    .join("")}`;

// Previews the shades the daemon would pick for this tone; the applied color always comes from
// look.params. Each row of seven lowers saturation by a tenth, each column lowers value by a tenth.
export const foundationColor = (tone: string, index: number) => {
  const rgb = toLinear(tone);
  const max = Math.max(...rgb);
  const delta = max - Math.min(...rgb);
  const scale = 1 + 0.1 * (2 - (index % FOUNDATION_COLUMNS));
  const chroma = delta + max * 0.1 * (1 - Math.floor(index / FOUNDATION_COLUMNS));
  return toHex(
    rgb.map((value, at) => {
      const weight = delta === 0 ? (at === 0 ? 0 : 1) : (max - value) / delta;
      return (max - chroma * weight) * scale;
    }),
  );
};

// The daemon rounds through its own color math, so allow the last step of a channel to differ.
export const isShadeColor = (color: string, tone: string, index: number) => {
  if (index < 0) return false;
  const expected = foundationColor(tone, index);
  return [1, 3, 5].every(
    (at) =>
      Math.abs(
        Number.parseInt(color.slice(at, at + 2), 16) -
          Number.parseInt(expected.slice(at, at + 2), 16),
      ) <= 1,
  );
};
