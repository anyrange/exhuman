export interface Hsv {
  readonly h: number;
  readonly s: number;
  readonly v: number;
}

export const hexToInt = (hex: string) => Number.parseInt(hex.slice(1), 16);

export const intToHex = (value: number) => `#${value.toString(16).padStart(6, "0")}`;

export const parseHex = (text: string): string | undefined => {
  const digits = text.trim().replace(/^#/, "").toLowerCase();
  if (/^[0-9a-f]{6}$/.test(digits)) return `#${digits}`;
  if (/^[0-9a-f]{3}$/.test(digits)) return `#${digits.replace(/./g, "$&$&")}`;
  return undefined;
};

export const hexToHsv = (hex: string): Hsv => {
  const value = hexToInt(hex);
  const r = ((value >> 16) & 255) / 255;
  const g = ((value >> 8) & 255) / 255;
  const b = (value & 255) / 255;
  const max = Math.max(r, g, b);
  const span = max - Math.min(r, g, b);
  const sector =
    span === 0
      ? 0
      : max === r
        ? ((g - b) / span + 6) % 6
        : max === g
          ? (b - r) / span + 2
          : (r - g) / span + 4;
  return { h: sector * 60, s: max === 0 ? 0 : (span / max) * 100, v: max * 100 };
};

export const hsvToHex = ({ h, s, v }: Hsv) => {
  const value = v / 100;
  const channel = (offset: number) => {
    const k = (offset + h / 60) % 6;
    return Math.round(value * (1 - (s / 100) * Math.max(0, Math.min(k, 4 - k, 1))) * 255);
  };
  return intToHex((channel(5) << 16) | (channel(3) << 8) | channel(1));
};

export const linearToHex = (channels: ReadonlyArray<number>) =>
  `#${channels
    .slice(0, 3)
    .map((channel) => {
      const encoded = channel <= 0.0031308 ? channel * 12.92 : 1.055 * channel ** (1 / 2.4) - 0.055;
      return Math.round(Math.min(1, Math.max(0, encoded)) * 255)
        .toString(16)
        .padStart(2, "0");
    })
    .join("")}`;
