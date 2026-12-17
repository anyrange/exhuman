export const stepForSpan = (min: number, max: number) => (max - min > 20 ? 1 : 0.01);

const decimalsIn = (value: number) => {
  const text = String(value);
  const dot = text.indexOf(".");
  return dot === -1 ? 0 : text.length - dot - 1;
};

export const snapTo = (value: number, step: number) =>
  Number((Math.round(value / step) * step).toFixed(decimalsIn(step)));

export const formatNumber = (value: number, step: number, decimals?: number) =>
  value.toFixed(
    decimals ?? Math.max(decimalsIn(step), Math.min(2, decimalsIn(Number(value.toFixed(2))))),
  );

export const parseNumber = (text: string): number | undefined => {
  const value = Number(text.trim().replace(",", ".").replace("−", "-"));
  return text.trim() === "" || !Number.isFinite(value) ? undefined : value;
};

export const differs = (a: number, b: number, step: number) => Math.abs(a - b) >= step / 2;

export const positionOf = (value: number, min: number, max: number) =>
  max === min ? 0 : Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100));

// Signed ranges fill from zero, so a value reads as a direction and a distance.
export const fillSpan = (value: number, min: number, max: number) => {
  const origin = positionOf(0, min, max);
  const at = positionOf(value, min, max);
  return { left: Math.min(origin, at), width: Math.abs(at - origin) };
};

export const humanize = (key: string) => {
  const words = key
    .replace(/^b(?=[A-Z])/, "")
    .replace(/[-_]+/g, " ")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .trim()
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};
