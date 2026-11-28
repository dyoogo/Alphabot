/**
 * Orders agents as a reporting tree: each boss is followed by its direct reports (depth + 1).
 * Agents whose boss is missing from the list become roots; cycles are cut defensively.
 */
export function hierarchyRows<T extends { id: string; reportsTo?: string | null }>(
  bots: T[],
): Array<{ bot: T; depth: number }> {
  const ids = new Set(bots.map((bot) => bot.id));
  const children = new Map<string, T[]>();
  const roots: T[] = [];
  for (const bot of bots) {
    const parent =
      bot.reportsTo && bot.reportsTo !== bot.id && ids.has(bot.reportsTo) ? bot.reportsTo : null;
    if (!parent) {
      roots.push(bot);
      continue;
    }
    const list = children.get(parent) ?? [];
    list.push(bot);
    children.set(parent, list);
  }
  const rows: Array<{ bot: T; depth: number }> = [];
  const visited = new Set<string>();
  const visit = (bot: T, depth: number) => {
    if (visited.has(bot.id)) return;
    visited.add(bot.id);
    rows.push({ bot, depth });
    for (const child of children.get(bot.id) ?? []) visit(child, Math.min(depth + 1, 6));
  };
  for (const root of roots) visit(root, 0);
  // Members of a cycle have no root; show them flat instead of hiding them.
  for (const bot of bots) visit(bot, 0);
  return rows;
}
