import { PARTS, PART_RULES } from '../config/parts';
import type { Genome, Level, PartGene } from './types';

/** Full price of a part at a level. */
export function partPrice(p: Pick<PartGene, 'kind' | 'level'>, level: Level = p.level): number {
  return Math.round(PARTS[p.kind].cost * PART_RULES.levelPrice[level - 1]!);
}

/**
 * DNA spent (positive) or returned (negative) by going from the body that entered the editor to the
 * current one. Parts bought in this visit return their full price, older ones only a share of it.
 */
export function visitCost(before: Genome, now: Genome): number {
  const old = new Map(before.parts.map((p) => [p.uid, p]));
  let cost = 0;
  for (const p of now.parts) {
    const was = old.get(p.uid);
    if (!was || was.kind !== p.kind) {
      cost += partPrice(p);
      continue;
    }
    old.delete(p.uid);
    const diff = partPrice(p) - partPrice(was);
    cost += diff >= 0 ? diff : -Math.floor(-diff * PART_RULES.lateRefund);
  }
  for (const p of old.values()) cost -= Math.floor(partPrice(p) * PART_RULES.lateRefund);
  return cost;
}
