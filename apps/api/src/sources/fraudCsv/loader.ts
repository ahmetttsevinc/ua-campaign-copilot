import { z } from 'zod';

const EXPECTED_HEADER = 'date,campaign_id,country,suspicious_install_rate,median_ctit_seconds,flagged_sub_publishers';

// Vendor files are untrusted input: validate every row instead of trusting the format.
const FraudCsvRow = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  campaignId: z.string().min(1),
  country: z.string().length(2),
  suspiciousInstallRate: z.coerce.number().min(0).max(1),
  medianCtitSeconds: z.coerce.number().nonnegative(),
  flaggedSubPublishers: z.array(z.string()),
});
export type FraudCsvRow = z.infer<typeof FraudCsvRow>;

export function parseFraudCsv(text: string): FraudCsvRow[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() !== '');
  if (lines[0]?.trim() !== EXPECTED_HEADER) {
    throw new Error(`Unexpected fraud CSV header: "${lines[0] ?? ''}"`);
  }
  return lines.slice(1).map((line, i) => {
    const cols = line.split(',');
    if (cols.length !== 6) throw new Error(`Fraud CSV line ${i + 2}: expected 6 columns, got ${cols.length}`);
    const [date, campaignId, country, rate, ctit, subPubs] = cols;
    const parsed = FraudCsvRow.safeParse({
      date,
      campaignId,
      country,
      suspiciousInstallRate: rate,
      medianCtitSeconds: ctit,
      flaggedSubPublishers: subPubs ? subPubs.split(';').filter(Boolean) : [],
    });
    if (!parsed.success) {
      throw new Error(`Fraud CSV line ${i + 2}: ${parsed.error.issues.map((x) => `${x.path.join('.')} ${x.message}`).join('; ')}`);
    }
    return parsed.data;
  });
}

export interface FraudStore {
  rows(): Promise<FraudCsvRow[]>;
}

/** Parses the vendor's export on first use, so a run that never asks about fraud pays nothing. */
export function createFraudStore(readCsv: () => string): FraudStore {
  let rows: FraudCsvRow[] | undefined;
  return {
    async rows() {
      rows ??= parseFraudCsv(readCsv());
      return rows;
    },
  };
}
