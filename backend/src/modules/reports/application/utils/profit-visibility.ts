import { ReportMeta } from './report-calculations';

// Người không có REPORT_REVENUE thấy doanh số nhưng không thấy giá vốn, lãi gộp, biên lãi
export const PROFIT_PERMISSION = 'REPORT_REVENUE';

const PROFIT_FIELDS = ['cost', 'grossProfit', 'grossMargin'] as const;

export const omitProfit = <T extends object>(row: T): Omit<T, (typeof PROFIT_FIELDS)[number]> => {
  const copy = { ...(row as Record<string, unknown>) };
  for (const f of PROFIT_FIELDS) delete copy[f];
  return copy as Omit<T, (typeof PROFIT_FIELDS)[number]>;
};

const withoutFormula = (meta: ReportMeta): ReportMeta => ({ ...meta, formulas: meta.formulas.filter((f) => f !== 'F3') });

interface RevenueLike {
  rows: object[];
  totals: object;
  meta: ReportMeta;
  comparison?: { totals: object; change: Record<string, unknown> };
}

export const hideRevenueProfit = <T extends RevenueLike>(report: T): T => {
  const { comparison, ...rest } = report;
  return {
    ...rest,
    rows: report.rows.map(omitProfit),
    totals: omitProfit(report.totals),
    meta: withoutFormula(report.meta),
    ...(comparison
      ? {
          comparison: {
            ...comparison,
            totals: omitProfit(comparison.totals),
            change: (({ grossProfit: _g, ...others }) => others)(comparison.change),
          },
        }
      : {}),
  } as unknown as T;
};

interface TrendsLike {
  revenueSeries: object[];
  meta: ReportMeta;
}

export const hideTrendsProfit = <T extends TrendsLike>(report: T): T =>
  ({
    ...report,
    revenueSeries: report.revenueSeries.map(omitProfit),
    meta: withoutFormula(report.meta),
  }) as T;
