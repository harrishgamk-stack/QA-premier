export interface DeletionRequest { id: string; expectedVersion: number; reason: string }
export function validateDeletionRequest(input: unknown): DeletionRequest {
  const value = input as DeletionRequest | null;
  if (!value || typeof value.id !== 'string' || !/^[a-f\d-]{36}$/i.test(value.id) || !Number.isInteger(value.expectedVersion) || value.expectedVersion < 1) throw new Error('Choose a saved record and refresh before trying again.');
  if (typeof value.reason !== 'string' || value.reason.trim().length < 5 || value.reason.trim().length > 500) throw new Error('Enter a reason of 5–500 characters.');
  return { id: value.id, expectedVersion: value.expectedVersion, reason: value.reason.trim() };
}
