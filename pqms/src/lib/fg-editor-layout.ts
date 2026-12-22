import { fgIntakeFieldColumns } from './fg-model';

// Presentation groups preserve the stored Excel indexes and existing staff grants.
export const fgEditorGroups = [
  { id: 'intake', label: 'Batch details & testing', owners: 'QA · Sabrina, Dee & KJ', tone: 'blue', columns: fgIntakeFieldColumns.flat() },
  { id: 'checks', label: 'Approval checks', owners: 'QA · Rapidah, Fatimah, Aireen, Masitah & KJ', tone: 'purple', columns: [1, 10, 11, 12, 13] },
  { id: 'release', label: 'QA release', owners: 'QA · Aireen, Masitah & KJ', tone: 'blue', columns: [14, 15] },
  { id: 'warehouse', label: 'Warehouse', owners: 'Warehouse · Ira, Renuka & Dines', tone: 'purple', columns: [16, 17, 18] },
] as const;
