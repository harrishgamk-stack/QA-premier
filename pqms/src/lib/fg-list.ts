import { fgCellText, type FgCell, type FgRow } from "./fg-model";
export type FgDateRange = { from: string; to: string };

export function validFgDate(value:string):boolean {
  if(!/^(?:20|21)\d{2}-\d{2}-\d{2}$/.test(value))return false;
  const parsed=new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0,10)===value;
}
export function validateFgDateRange(range:FgDateRange):FgDateRange {
  if(!validFgDate(range.from)||!validFgDate(range.to))throw new Error("Choose valid From and To testing dates.");
  if(range.from>range.to)throw new Error("From date must be before or equal to To date.");
  return range;
}
/** Original workbook date cells may be typed dates, Excel serials or day-first text. */
export function fgTestingDate(value:FgCell|undefined):string {
  if(value && typeof value==="object")value=value.date;
  if(typeof value==="number"){
    if(!Number.isFinite(value)||value<36526||value>109574)return "";
    value=new Date(Date.UTC(1899,11,30)+Math.floor(value)*86400000).toISOString().slice(0,10);
  }
  if(typeof value!=="string")return "";
  const text=value.trim(),iso=text.match(/^(\d{4}-\d{2}-\d{2})(?:$|[T\s])/),dayFirst=text.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})(?:$|[T\s])/);
  const result=iso?.[1] || (dayFirst?`${dayFirst[3]}-${dayFirst[2].padStart(2,"0")}-${dayFirst[1].padStart(2,"0")}`:"");
  return validFgDate(result)?result:"";
}
export function fgFilterTrackingRows(rows:readonly FgRow[],month:string,range:FgDateRange|null,search:string):FgRow[] {
  if(range)validateFgDateRange(range);
  const query=search.trim().toLocaleLowerCase("en");
  return rows.filter(row=>{
    const date=fgTestingDate(row.cells[3]);
    if(range ? !date || date<range.from || date>range.to : row.month!==month)return false;
    return !query || `${fgCellText(row.cells[0])} ${fgCellText(row.cells[4])}`.toLocaleLowerCase("en").includes(query);
  }).sort((a,b)=>fgTestingDate(b.cells[3]).localeCompare(fgTestingDate(a.cells[3])) || b.month.localeCompare(a.month) || b.sequence-a.sequence || a.id.localeCompare(b.id));
}
