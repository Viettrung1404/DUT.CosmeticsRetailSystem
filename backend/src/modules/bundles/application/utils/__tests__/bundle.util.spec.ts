import { countBundlesFromStock, isBundleSellableAt, splitBundlePrice } from '../bundle.util';

describe('bundle.util', () => {
  describe('splitBundlePrice', () => {
    it('chia theo tỷ lệ giá lẻ và tổng luôn bằng giá combo', () => {
      const shares = splitBundlePrice(450000, [200000, 150000, 250000]);
      expect(shares.reduce((a, b) => a + b, 0)).toBe(450000);
      expect(shares[0]).toBe(150000);
    });

    it('dòng cuối nhận phần dư khi chia không tròn', () => {
      expect(splitBundlePrice(100000, [1, 1, 1])).toEqual([33333, 33333, 33334]);
    });

    it('giá combo lớn hơn tổng giá lẻ vẫn khớp tổng', () => {
      const shares = splitBundlePrice(500000, [100000, 100000]);
      expect(shares.reduce((a, b) => a + b, 0)).toBe(500000);
    });

    it('các món giá 0 thì chia đều', () => {
      expect(splitBundlePrice(100, [0, 0])).toEqual([50, 50]);
    });
  });

  describe('countBundlesFromStock', () => {
    it('lấy min(tồn / số lượng món trong combo)', () => {
      expect(
        countBundlesFromStock([
          { quantityPerBundle: 2, sellable: 9 },
          { quantityPerBundle: 1, sellable: 3 },
        ]),
      ).toBe(3);
    });

    it('hết một món thì không bán được combo', () => {
      expect(
        countBundlesFromStock([
          { quantityPerBundle: 1, sellable: 10 },
          { quantityPerBundle: 1, sellable: 0 },
        ]),
      ).toBe(0);
    });

    it('combo rỗng không bán được', () => {
      expect(countBundlesFromStock([])).toBe(0);
    });
  });

  describe('isBundleSellableAt', () => {
    const now = new Date('2026-11-28T00:00:00Z');
    const base = { isActive: true, startDate: null, endDate: null, channels: 'POS' };

    it('hợp lệ tại quầy', () => {
      expect(isBundleSellableAt(base, 'POS', now)).toBe('OK');
    });
    it('sai kênh', () => {
      expect(isBundleSellableAt(base, 'ONLINE', now)).toBe('WRONG_CHANNEL');
      expect(isBundleSellableAt({ ...base, channels: 'ALL' }, 'ONLINE', now)).toBe('OK');
    });
    it('ngừng bán, chưa tới hạn, hết hạn', () => {
      expect(isBundleSellableAt({ ...base, isActive: false }, 'POS', now)).toBe('INACTIVE');
      expect(isBundleSellableAt({ ...base, startDate: new Date('2026-12-01') }, 'POS', now)).toBe('NOT_STARTED');
      expect(isBundleSellableAt({ ...base, endDate: new Date('2026-11-01') }, 'POS', now)).toBe('ENDED');
    });
  });
});
