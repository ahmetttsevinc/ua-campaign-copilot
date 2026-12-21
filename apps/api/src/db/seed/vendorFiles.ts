import { type AttributionRow, fraudRowsToCsv, generateDataset } from './generate.js';

export interface VendorFiles {
  /** The fraud vendor's daily export, exactly as delivered: CSV text. */
  fraudCsv: string;
  /** What the attribution provider holds, keyed by its own campaign ids. */
  attribution: Record<string, AttributionRow[]>;
}

let cached: VendorFiles | undefined;

/**
 * Data that belongs to other companies' systems. It never enters our database: the fraud tool
 * parses the CSV and the attribution tool goes through the vendor API. The generator is
 * deterministic, so building it on first use gives the same bytes everywhere without a disk.
 */
export function vendorFiles(): VendorFiles {
  if (!cached) {
    const { fraud, attribution } = generateDataset();
    cached = { fraudCsv: fraudRowsToCsv(fraud), attribution };
  }
  return cached;
}
