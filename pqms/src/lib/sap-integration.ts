// Phase 1 intentionally has no SAP connector implementation.
export interface AuthorizedSapIntegration {
  fetchReceipts(input: {
    plant: "A" | "C";
    from: string;
    to: string;
  }): Promise<unknown[]>;
  confirmRelease(input: {
    grn: string;
    line: string;
    supplierBatch: string;
  }): Promise<{ confirmed: boolean; reference: string; confirmedAt?: string }>;
}
export class SapNotConfigured implements AuthorizedSapIntegration {
  async fetchReceipts(): Promise<never> {
    throw new Error(
      "SAP API integration is not configured. Upload an authorized SAP export.",
    );
  }
  async confirmRelease(): Promise<never> {
    throw new Error(
      "SAP integration is not configured. Use authorized manual release confirmation.",
    );
  }
}
