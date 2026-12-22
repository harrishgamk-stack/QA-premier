/** Names are learned only from saved batches; duplicates ignore spacing and case. */
export function fgProductNames(values: readonly unknown[]): string[] {
  const names = new Map<string, string>();
  for (const value of values) {
    if (typeof value !== "string") continue;
    const name = value.trim().replace(/\s+/g, " ");
    if (name && !["-", "—", "na", "n/a"].includes(name.toLocaleLowerCase("en")) && !names.has(name.toLocaleLowerCase("en"))) names.set(name.toLocaleLowerCase("en"), name);
  }
  return [...names.values()].sort((a, b) => a.localeCompare(b, "en", { numeric: true, sensitivity: "base" }));
}

export function fgProductMatches(products: readonly string[], value: string): string[] {
  const query = value.trim().toLocaleLowerCase("en");
  if (!query) return [...products];
  const rank = (name: string) => {
    const lower = name.toLocaleLowerCase("en");
    return lower.startsWith(query) ? 0 : lower.split(/\s+/).some(word => word.startsWith(query)) ? 1 : 2;
  };
  return products.filter(name => name.toLocaleLowerCase("en").includes(query)).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b, "en", { numeric: true, sensitivity: "base" }));
}
