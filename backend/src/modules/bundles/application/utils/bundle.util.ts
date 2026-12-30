const sum = (values: number[]): number => values.reduce((a, b) => a + b, 0);

// Chia tổng tiền combo theo tỷ lệ giá niêm yết từng món; dòng cuối nhận phần dư nên tổng luôn khớp
export const splitBundlePrice = (total: number, weights: number[]): number[] => {
  if (weights.length === 0) return [];
  const totalWeight = sum(weights);
  const effective = totalWeight > 0 ? weights : weights.map(() => 1);
  const effectiveTotal = sum(effective);
  const shares = effective.map((w) => Math.floor((total * w) / effectiveTotal));
  shares[shares.length - 1] += total - sum(shares);
  return shares;
};

// Số combo bán được = min(tồn bán được của món ÷ số lượng món trong 1 combo)
export const countBundlesFromStock = (
  parts: Array<{ quantityPerBundle: number; sellable: number }>,
): number => {
  if (parts.length === 0) return 0;
  return Math.min(...parts.map((p) => Math.floor(Math.max(0, p.sellable) / p.quantityPerBundle)));
};

export const isBundleSellableAt = (
  bundle: { isActive: boolean; startDate: Date | null; endDate: Date | null; channels: string },
  channel: 'POS' | 'ONLINE',
  now: Date,
): 'OK' | 'INACTIVE' | 'NOT_STARTED' | 'ENDED' | 'WRONG_CHANNEL' => {
  if (!bundle.isActive) return 'INACTIVE';
  if (bundle.channels !== 'ALL' && bundle.channels !== channel) return 'WRONG_CHANNEL';
  if (bundle.startDate && now < bundle.startDate) return 'NOT_STARTED';
  if (bundle.endDate && now > bundle.endDate) return 'ENDED';
  return 'OK';
};
