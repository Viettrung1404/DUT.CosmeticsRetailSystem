import { ProductSearch, route } from './search.service';
import { SearchAI } from './search-ai.service';
import { RolloutHealth } from './rollout';
import { trace, drain, snapshot } from './monitor';
import { ProductCustomerController } from '../products/presentation/controllers/product-customer.controller';
import { SearchProductsQueryDto } from '../products/presentation/dtos/search-products-query.dto';
const env = { ...process.env };
afterEach(() => {
  process.env = { ...env };
  jest.restoreAllMocks();
  drain();
});
const context = (session?: string) => ({
  session,
  mode: 'legacy' as const,
  fallback: new Set<string>(),
});
it('keeps sessions stable across queries and nested canaries', () => {
  process.env.SEARCH_ENGINE_MODE = 'hybrid';
  process.env.SEARCH_ROLLOUT_PERCENT = '10';
  expect(route(undefined, 'a')).toBe('legacy');
  let selected = 0;
  for (let i = 0; i < 1000; i++)
    trace.run(context('test-session-number-' + i), () => {
      process.env.SEARCH_ROLLOUT_PERCENT = '10';
      const first = route(undefined, 'serum');
      expect(route(undefined, 'son')).toBe(first);
      if (first === 'serve') {
        selected++;
        process.env.SEARCH_ROLLOUT_PERCENT = '50';
        expect(route(undefined, 'anything')).toBe(first);
      }
    });
  expect(selected).toBeGreaterThan(65);
  expect(selected).toBeLessThan(135);
  process.env.SEARCH_ENGINE_MODE = 'internal';
  process.env.SEARCH_INTERNAL_IDS = 'qa';
  expect(trace.run(context('qa'), () => route(undefined, 'a'))).toBe('legacy');
  expect(route('qa', 'a')).toBe('serve');
  process.env.SEARCH_ENGINE_MODE = 'legacy';
  expect(route('qa', 'a')).toBe('legacy');
});
it('declines shadow before retrieval when quota is unknown', async () => {
  const lexical = jest.fn();
  const svc = new ProductSearch({} as never, { shadowAvailable: async () => false } as never);
  await trace.run({ ...context(), mode: 'shadow' }, async () => {
    await expect(svc.retrieve('serum', lexical)).rejects.toThrow('budget');
    expect(lexical).not.toHaveBeenCalled();
  });
});
it('keeps available retrieval paths and counts failures without query text', async () => {
  process.env.SEARCH_DENSE_ENABLED = 'true';
  const svc = new ProductSearch({} as never, {} as never);
  jest.spyOn(svc, 'dense').mockResolvedValueOnce(['a']).mockRejectedValue(Error());
  expect(
    (
      await svc.retrieve('sensitive', async () => {
        throw Error();
      })
    ).ids,
  ).toEqual(['a']);
  expect((await svc.retrieve('sensitive', async () => ({ ids: ['b'], total: 1 }))).ids).toEqual([
    'b',
  ]);
  expect((await svc.retrieve('sensitive', async () => null)).ids).toEqual([]);
  expect(snapshot().counts.fallback_sql).toBe(1);
  expect(JSON.stringify(snapshot())).not.toContain('sensitive');
});
it('fails closed on cache and budget store failure together', async () => {
  Object.assign(process.env, {
    CF_ACCOUNT_ID: 'fixture',
    CF_AI_API_TOKEN: 'fixture',
    SEARCH_AI_DAILY_NEURON_LIMIT: '4000',
    SEARCH_AI_FREE_ONLY: 'true',
    SEARCH_FREE_VERIFIED_UTC: new Date().toISOString().slice(0, 10),
  });
  const fetch = jest.spyOn(global, 'fetch').mockRejectedValue(Error());
  const ai = new SearchAI({
    $transaction: async () => {
      throw Error();
    },
  } as never);
  jest.spyOn(ai['cache'], 'get').mockImplementation(() => {
    throw Error();
  });
  expect(await ai.embed('fixture')).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
  expect(snapshot().counts).toMatchObject({ fallback_cache_read: 1, fallback_budget_store: 1 });
});
it('compares errors with B0 and ignores sparse latency windows', () => {
  process.env.SEARCH_BASELINE_ERROR_RATE = '0.01';
  const h = new RolloutHealth();
  for (let i = 0; i < 99; i++) h.record(1, false, 0);
  h.record(1, true, 0);
  expect(h.disabled).toBe(false);
  h.record(1, true, 0);
  expect(h.disabled).toBe(false);
  h.record(1, true, 0);
  expect(h.disabled).toBe(true);
  const sparse = new RolloutHealth();
  for (let i = 0; i < 58; i++) sparse.record(9000, false, Math.floor(i / 29) * 300000);
  sparse.record(1, false, 600000);
  expect(sparse.disabled).toBe(false);
});
it('blocks unsafe responses before history and latches the breaker', async () => {
  process.env.SEARCH_CONSTRAINTS_ENABLED = 'true';
  const history = { recordSearch: jest.fn() };
  const catalog = {
    list: async () => ({ items: [{ basePrice: 300000, isActive: true }], total: 1 }),
  };
  const c = new ProductCustomerController(
    null as never,
    null as never,
    null as never,
    null as never,
    null as never,
    catalog as never,
    history as never,
  );
  await trace.run({ ...context(), mode: 'serve' }, async () => {
    await expect(
      c.searchProducts(Object.assign(new SearchProductsQueryDto(), { q: 'serum dưới 200k' })),
    ).rejects.toThrow('unavailable');
  });
  expect(snapshot().disabled).toBe(true);
  expect(history.recordSearch).not.toHaveBeenCalled();
});
