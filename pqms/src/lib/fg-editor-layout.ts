// Editor presentation only. Workbook positions and fgCanEdit permissions stay unchanged.
export const fgEditorGroups = [
  { id: 'batch', label: 'Batch details', owners: 'QA · Sabrina, Dee & KJ', tone: 'blue', columns: [0, 2, 3, 4] },
  { id: 'results', label: 'Results', owners: 'QA · Sabrina, Dee & KJ', tone: 'blue', columns: [5, 6, 7, 8, 9] },
  { id: 'checks', label: 'Approval checks', owners: 'Mixing date: Sabrina, Dee & KJ · Checks: Rapidah, Fatimah, Aireen, Masitah & KJ', tone: 'purple', columns: [1, 10, 11, 12, 13] },
  { id: 'release', label: 'QA release', owners: 'QA · Aireen, Masitah & KJ', tone: 'blue', columns: [14, 15] },
  { id: 'warehouse', label: 'Warehouse', owners: 'Warehouse · Ira, Renuka & Dines', tone: 'purple', columns: [16, 17, 18] },
] as const;
