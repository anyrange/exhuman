export const stepForSpan = (min: number, max: number) => (max - min > 20 ? 1 : 0.01);

const decimalsIn = (value: number) => {
  const text = String(value);
  const dot = text.indexOf(".");
  return dot === -1 ? 0 : text.length - dot - 1;
};

export const snapTo = (value: number, step: number) =>
  Number((Math.round(value / step) * step).toFixed(decimalsIn(step)));

export const formatNumber = (value: number, step: number) =>
  value.toFixed(Math.max(decimalsIn(step), Math.min(2, decimalsIn(Number(value.toFixed(2))))));

export const parseNumber = (text: string): number | undefined => {
  const value = Number(text.trim().replace(",", ".").replace("−", "-"));
  return text.trim() === "" || !Number.isFinite(value) ? undefined : value;
};

export const humanize = (key: string) => {
  const words = key
    .replace(/^b(?=[A-Z])/, "")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};
