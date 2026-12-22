import type { Actor } from "./model.ts";
import { fgCanEdit, fgCellText, type FgCell } from "./fg-model.ts";

export const fgResultRoutes = [
  { column: 5, label: 'Celsis', products: ['lifebuoy', 'lux', 'breeze', 'sunlight', 'surf', 'comfort', 'persil'] },
  { column: 6, label: 'Total Plate Count', products: ['harpic powder regular'] },
  { column: 7, label: 'Rapid Test', products: ['fruiser', 'mareah', 'economy hair', 'royal touch', 'topvalu', 'statique', 'esemtan', 'octenisan', 'clynn', 'hair shampoo', 'luxe', 'asepso', 'avca', 'qbac', 'riinse', 'primal', 'premium'] },
  { column: 8, label: 'Total Viable Count (IFF)', products: ['artificial'] },
] as const;
export type FgResultColumn = 5 | 6 | 7 | 8;
export interface FgResultRoute { column: FgResultColumn | null; label: string; status: 'matched' | 'unknown' | 'ambiguous' }
function normalized(value: string) {
  return value.normalize('NFKC').toLocaleLowerCase('en').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ').replace(/\blifebouy\b/g, 'lifebuoy');
}
export function fgResultRoute(product: FgCell | undefined): FgResultRoute {
  const name = normalized(fgCellText(product));
  // The owner explicitly assigned every description beginning with Artificial to IFF.
  if (name === 'artificial' || name.startsWith('artificial ')) return { column: 8, label: 'Total Viable Count (IFF)', status: 'matched' };
  const matches = fgResultRoutes.filter(route => route.column !== 8 && route.products.some(alias => ` ${name} `.includes(` ${alias} `)));
  if (matches.length === 1) return { column: matches[0].column, label: matches[0].label, status: 'matched' };
  return { column: null, label: '', status: matches.length ? 'ambiguous' : 'unknown' };
}
export function fgIsResultColumn(column: number): column is FgResultColumn { return Number.isInteger(column) && column >= 5 && column <= 8; }
export function fgCanEditResult(actor: Actor, column: number, product: FgCell | undefined, editOthers: boolean) {
  return fgIsResultColumn(column) && fgCanEdit(actor, column) && (editOthers || fgResultRoute(product).column === column);
}
/** Only actual changed cells are passed here; old saved values never require an override. */
export function fgHasOtherResultChanges(changes: Record<string, FgCell>, product: FgCell | undefined) {
  const primary = fgResultRoute(product).column;
  return Object.keys(changes).some(key => fgIsResultColumn(Number(key)) && Number(key) !== primary);
}
