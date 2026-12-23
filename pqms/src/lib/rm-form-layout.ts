export const rmFormLayoutId = 'qa-fo-g33-05-original-layout-v1';
export interface RmFormTemplate { xlsx: string; sheet: string; merges?: string[]; printArea?: string | null }
export function rmFormMerges(value: unknown): string[] {
  if (!Array.isArray(value) || !value.length || value.length > 200 || value.some(range => typeof range !== 'string' || !/^[A-F](?:[1-9]|[1-9]\d|1\d{2}|200):[A-F](?:[1-9]|[1-9]\d|1\d{2}|200)$/.test(range)) || new Set(value).size !== value.length) throw new Error('The original report layout is invalid. Contact your administrator.');
  return value;
}
export function restoreRmFormLayout(sheet: { model: { merges?: string[] }; mergeCellsWithoutStyle: (range: string) => void; pageSetup: { printArea?: string } }, template: Pick<RmFormTemplate,'merges'|'printArea'>) {
  restoreRmFormMerges(sheet, template.merges);
  if (template.printArea === null) delete sheet.pageSetup.printArea;
  else if (template.printArea !== undefined) sheet.pageSetup.printArea = template.printArea;
}
export function restoreRmFormMerges(sheet: { model: { merges?: string[] }; mergeCellsWithoutStyle: (range: string) => void }, metadata?: string[]) {
  const existing = sheet.model.merges || [];
  if (!metadata) {
    if (!existing.length) throw new Error('The original report layout is unavailable. Contact your administrator before downloading.');
    return;
  }
  const expected = rmFormMerges(metadata);
  if (existing.some(range => !expected.includes(range))) throw new Error('The report layout differs from the original form. Contact your administrator.');
  for (const range of expected) if (!existing.includes(range)) sheet.mergeCellsWithoutStyle(range);
}
