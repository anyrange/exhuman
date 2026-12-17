const normalize = (text: string) =>
  text
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ");

export interface Searchable {
  readonly key: string;
  readonly label: string;
  readonly group: string;
}

export const matches = (control: Searchable, query: string, context = "") => {
  const text = normalize(`${control.label} ${control.group} ${control.key} ${context}`);
  return normalize(query)
    .split(" ")
    .every((word) => text.includes(word));
};
