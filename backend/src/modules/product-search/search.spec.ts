import { RolloutHealth } from './rollout';
import { catalogIntent } from './query-intent';
import { understand, fuse, prioritize, normalize, fold } from './ranking';
import { profile } from './profiles.service';
import { SearchAI, scores } from './search-ai.service';
import { ProductSearch, route, privateText } from './search.service';
import { OpenSearchProductService } from '../products/infrastructure/search/opensearch-product.service';

const env = { ...process.env };
it('separates hair treatments from facial serum without relaxing unrelated constraints', () => {
  expect(catalogIntent('Tinh chất dưỡng tóc phục hồi')).toMatchObject({
    categoryName: undefined, expandCategory: false,
  });
  expect(catalogIntent('Serum cho da khô').categoryName).toBe('Serum và tinh chất');
  const q = 'che quầng thâm dưới 180k không hương liệu';
  expect(catalogIntent(q)).toEqual({ ...understand(q), literal: undefined });
  expect(catalogIntent('máy tính xách tay').literal).toBeTruthy();
});
it('only enriches verified fragrance metadata on opt-in without changing embedding text', () => {
  const product = {
    id: 'fixture', name: 'CeraVe Moisturising Lotion For Normal To Dry Skin',
    category: 'Kem dưỡng da', brand: 'CeraVe', tags: [], ingredients: [],
    specs: { barcode: '3337875597395' }, details: null, stamp: '', fresh: false,
  };
  const before = profile(product);
  const after = profile(product, true);
  expect(before.attrs.fragranceFree).toBeUndefined();
  expect(after.attrs.fragranceFree).toBe(true);
  expect(after.provenance.fragranceFree).toContain('superdrug.com');
  expect(after.text).toBe(before.text);
  expect(after.digest).not.toBe(before.digest);
  for (const change of [{ brand: 'other' }, { name: 'other' }, { category: 'Toner' },
    { specs: { barcode: 'other' } }, { ingredients: ['Parfum'] },
    { specs: { ...product.specs, fragranceFree: false } }]) {
    expect(profile({ ...product, ...change }, true).attrs.fragranceFree).not.toBe(true);
  }
});
it('applies a student ceiling unless a specific upper bound is supplied', () => {
  expect(understand('Sữa rửa mặt giá sinh viên')).toMatchObject({studentBudget:true,max:200000});
  expect(understand('serum gia sv')).toMatchObject({studentBudget:true,max:200000});
  expect(understand('KCN giá sinh viên tối đa 500k')).toMatchObject({studentBudget:false,max:500000});
  expect(understand('KCN giá sinh viên dưới 150k').max).toBe(149999);
  expect(understand('KCN giá rẻ').max).toBe(Number.MAX_SAFE_INTEGER);
});
it.each(['lốp xe tải','mua bộ nhớ máy tính','bếp điện giá rẻ','laptop dưới 500k'])('avoids model calls without domain evidence for %s', async q=>{
  process.env.SEARCH_CONSTRAINTS_ENABLED='true';
  const embed=jest.fn(), lex=jest.fn();
  const search=new ProductSearch({} as never,{embed} as never);
  process.env.SEARCH_DENSE_ENABLED='true';
  expect((await search.retrieve(q,lex)).intent.literal).toBeTruthy();
  expect(embed).not.toHaveBeenCalled();
  expect(lex).not.toHaveBeenCalled();
});
it.each(['môi khô nứt','tóc bết','da hay bóng dầu','serum cấp ẩm','chống nắng'])('keeps semantic intent for %s',q=>{
  expect(understand(q).literal).toBeUndefined();
});
afterEach(() => {
  process.env = { ...env };
  jest.restoreAllMocks();
});
it('normalizes common Vietnamese variants and avoids inventing hard facts', () => {
  expect(normalize('  KCN   dịu nhẹ ')).toBe('kem chống nắng dịu nhẹ');
  expect(fold('SRM da dầu')).toBe('sua rua mat da dau');
  const input = {
    id: 'a',
    name: 'KCN',
    brand: null,
    category: 'Kem chống nắng',
    tags: ['da dầu'],
    ingredients: [],
    stamp: '',
    fresh: false,
    details: 'không nâng tone',
    specs: null,
  };
  expect(profile(input).attrs).toEqual({ oily: true, sunscreen: true });
  expect(profile({ ...input, specs: { toneUp: false } }).attrs.toneUp).toBe(false);
});
it('uses variant evidence and never treats generated texture or an absent ingredient as proof', () => {
  const base = {
    id: 'a',
    name: 'Gel Chống Nắng Anessa Perfect UV Sunscreen Skincare Gel SPF50+',
    category: 'Chống nắng',
    brand: 'Anessa',
    details: 'Lớp gel mỏng nhẹ',
    stamp: '',
    tags: [],
    ingredients: [],
    fresh: false,
    specs: {
      textureEffect: 'Chống nắng quang phổ rộng, nâng tone tự nhiên',
      barcode: '4909978120795',
    },
  };
  const product = profile(base);
  expect(product.attrs).toEqual({ sunscreen: true, light: true, toneUp: false });
  expect(product.text).not.toContain('nâng tone tự nhiên');
  expect(product.provenance.toneUp).toContain('4909978120795');
  expect(
    profile({ ...base, specs: { ...base.specs, barcode: 'different' } }).attrs.toneUp,
  ).toBeUndefined();
  expect(profile({ ...base, name: 'Gel chống nắng tone-up' }).attrs.toneUp).toBe(true);
  expect(
    profile({ ...base, details: 'Không để lại vệt trắng', specs: null }).attrs.toneUp,
  ).toBeUndefined();
});
it('keeps partial, qualified or conflicting fragrance claims unknown', () => {
  const p = {
    id: 'x',
    name: 'Kem',
    category: 'Kem dưỡng da',
    brand: null,
    tags: [],
    ingredients: [],
    fresh: false,
    specs: null,
    stamp: '',
  };
  for (const details of [
    'Không hương liệu tổng hợp',
    'Không có hương liệu gây kích ứng',
    'Không mùi',
    'Không hương liệu. Có parfum',
  ])
    expect(profile({ ...p, details }).attrs.fragranceFree).toBeUndefined();
  expect(
    profile({ ...p, details: 'Không chứa paraben, hương liệu, cồn.' }).attrs.fragranceFree,
  ).toBe(true);
  expect(profile({ ...p, details: 'Thành phần: Parfum.' }).attrs.fragranceFree).toBe(false);
});
it.each([
  ['dưới 200k', 0, 199999],
  ['từ 100k đến 300k', 100000, 300000],
  ['100-300k', 100000, 300000],
  ['trên 50.000đ dưới 300000', 50001, 299999],
  ['tối đa 200 nghìn', 0, 200000],
])('%s', (s, min, max) => {
  expect(understand(String(s))).toMatchObject({ min, max });
});
it('rejects unknown and conflicting attributes and prices', () => {
  const intent = understand(
    'KCN nhẹ mặt không nâng tông da nhờn không hương liệu dưới 200k giá sinh viên',
  );
  expect(intent).toMatchObject({
    cheap: true,
    required: { toneUp: false, fragranceFree: true },
    prefer: { light: true, oily: true, sunscreen: true },
  });
  const a = { id: 'one', category_id: 'x', attrs: intent.required, effective_price: 150000 };
  expect(
    prioritize(
      [
        a,
        { ...a, id: 'two', attrs: {} },
        { ...a, id: 'three', effective_price: 200000 },
        { ...a, id: 'four', attrs: { toneUp: true } },
      ],
      intent,
    ),
  ).toEqual([a]);
});
it.each([
  ['serum cấp ẩm dưới 200k', 'Serum và tinh chất', true],
  ['Minh muon tim mua SRM cho da dau', 'Sữa rửa mặt', true],
  ['Kem dưỡng không hương liệu', 'Kem dưỡng da', true],
  ['KCN không nâng tông', 'Chống nắng', true],
  ['Kem dưỡng Acme dưới 200k', 'Kem dưỡng da', false],
  ['Serum chứa BHA da dầu', 'Serum và tinh chất', false],
  ['Tinh chất chống nắng', 'Chống nắng', false],
  ['Kem nền chống nắng cho da dầu', 'Kem nền', false],
])('scopes %s without dropping explicit terms', (q, categoryName, expandCategory) => {
  expect(understand(String(q))).toMatchObject({ categoryName, expandCategory });
});
it.each([
  'da dầu',
  'kem dưỡng thể',
  'serum dưỡng tóc',
  'serum hoặc kem dưỡng',
  'kem dưỡng + serum',
  'serum/kem dưỡng',
  'không dùng serum',
  'kem dưỡng môi',
])('avoids unsafe category inference for %s', (q) => {
  expect(understand(q).categoryName).toBeUndefined();
});
it('fuses by rank, resolves ties lexically, removes duplicates', () => {
  expect(fuse(['a', 'b', 'a'], ['c', 'b'])).toEqual(['b', 'a', 'c']);
  expect(fuse([], ['d', 'd', 'b'])).toEqual(['d', 'b']);
});
it('keeps rollout stable and disabled by default', () => {
  delete process.env.SEARCH_ENGINE_MODE;
  expect(route('u', 'q')).toBe('legacy');
  process.env.SEARCH_ENGINE_MODE = 'hybrid';
  process.env.SEARCH_ROLLOUT_PERCENT = '100';
  expect(route('u', 'q')).toBe('serve');
  expect(privateText('my.name@example.com')).toBe(true);
});
it('opens only after two consecutive slow windows with enough observations', () => {
  const monitor = new RolloutHealth();
  for (let i = 0; i < 60; i++) monitor.record(3000, false, Math.floor(i / 30) * 300000);
  expect(monitor.disabled).toBe(false);
  monitor.record(1, false, 600000);
  expect(monitor.disabled).toBe(true);
});
it('uses a category rescue when the full query misses', async () => {
  process.env.SEARCH_CONSTRAINTS_ENABLED = 'true';
  const retrieve = jest
    .fn()
    .mockResolvedValueOnce({ ids: [], total: 0 })
    .mockResolvedValueOnce({ ids: ['s'], total: 1 });
  const svc = new ProductSearch({} as never, {} as never);
  expect((await svc.retrieve('KCN không nâng tone', retrieve)).ids).toEqual(['s']);
  expect(retrieve.mock.calls[1][0]).toBe('kem chống nắng');
});
it('validates every returned context index', () => {
  expect(
    scores(
      {
        response: [
          { id: 1, score: 1 },
          { id: 0, score: -2 },
        ],
      },
      2,
    ),
  ).toEqual([-2, 1]);
  for (const response of [
    [],
    [
      { id: 0, score: 1 },
      { id: 0, score: 2 },
    ],
    [
      { id: 0, score: NaN },
      { id: 1, score: 2 },
    ],
  ]) {
    expect(() => scores({ response }, 2)).toThrow();
  }
});
it('does not call Cloudflare when plan or quota is unknown', async () => {
  const fetch = jest.spyOn(global, 'fetch');
  delete process.env.SEARCH_FREE_VERIFIED_UTC;
  const ai = new SearchAI({} as never);
  expect(await ai.embed('test')).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
});
it('allows a slow embedding without stacking a second network timeout on catalog search', async () => {
  Object.assign(process.env, {
    SEARCH_EMBEDDING_TIMEOUT_MS: '1750',
    SEARCH_RERANK_ENABLED: 'true',
    SEARCH_DENSE_ENABLED: 'true',
    SEARCH_AI_DAILY_NEURON_LIMIT: '100',
    SEARCH_AI_FREE_ONLY: 'true',
    SEARCH_FREE_VERIFIED_UTC: new Date().toISOString().slice(0, 10),
    CF_ACCOUNT_ID: 'mock',
    CF_AI_API_TOKEN: 'mock',
  });
  const db = {
    $transaction: (fn) => fn({ $executeRaw: jest.fn().mockResolvedValue(1) }),
    $queryRaw: jest.fn().mockResolvedValue([{ id: 'a' }]),
  };
  const timeout = jest.spyOn(AbortSignal, 'timeout');
  const vector = Array(1024).fill(0.02);
  const fetch = jest.spyOn(global, 'fetch')
    .mockResolvedValue(Response.json({ result: { data: [vector] } }));
  const ai = new SearchAI(db as never);
  const svc = new ProductSearch(db as never, ai);
  const hit = await svc.retrieve('serum', async () => ({ ids: ['b'], total: 1 }));
  expect(timeout).toHaveBeenCalledWith(1750);
  expect(hit.dense).toBe(true);
  const rank = jest.spyOn(ai, 'rerank').mockResolvedValue([0, 1]);
  const rows = ['a', 'b'].map(id => ({ id, context: 'serum', category_id: 'c', effective_price: 1 }));
  jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 1100);
  expect(await svc.rank(rows, hit, true)).toEqual(rows);
  expect(rank).not.toHaveBeenCalled();
  expect(fetch).toHaveBeenCalledTimes(1);
});
it('deduplicates Vietnamese reranking, caches scores and stops calls after timeout', async () => {
  Object.assign(process.env, {
    SEARCH_AI_DAILY_NEURON_LIMIT: '100',
    SEARCH_AI_FREE_ONLY: 'true',
    SEARCH_FREE_VERIFIED_UTC: new Date().toISOString().slice(0, 10),
    SEARCH_RERANK_TIMEOUT_MS: '20',
    CF_ACCOUNT_ID: 'mock',
    CF_AI_API_TOKEN: 'mock',
  });
  const reserve = jest.fn().mockResolvedValue(1);
  const ai = new SearchAI({ $transaction: (fn) => fn({ $executeRaw: reserve }) } as never);
  const fetch = jest.spyOn(global, 'fetch')
    .mockResolvedValueOnce(Response.json({ result: { response: [{id:1,score:0.9},{id:0,score:0.1}] } }))
    .mockImplementationOnce((_, init) => new Promise<Response>((_, reject) => {
      const signal = init!.signal!;
      signal.addEventListener('abort', () => reject(signal.reason), {once:true});
    }));
  const query = () => ai.rerank('kem dưỡng', ['son môi', 'kem dưỡng da']);
  expect(await Promise.all([query(),query()])).toEqual([[0.1,0.9],[0.1,0.9]]);
  expect(await query()).toEqual([0.1,0.9]);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(await ai.rerank('serum', ['a','b'])).toBeNull();
  expect(await ai.rerank('son', ['a','b'])).toBeNull();
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(reserve).toHaveBeenCalledTimes(4);
});
it('reserves twice and opens circuit after a 429 without retrying', async () => {
  Object.assign(process.env, {
    SEARCH_AI_DAILY_NEURON_LIMIT: '100',
    SEARCH_AI_FREE_ONLY: 'true',
    SEARCH_FREE_VERIFIED_UTC: new Date().toISOString().slice(0, 10),
    CF_ACCOUNT_ID: 'mock',
    CF_AI_API_TOKEN: 'mock',
  });
  const fetch = jest.spyOn(global, 'fetch').mockResolvedValue(new Response('', { status: 429 }));
  const reserve = jest.fn().mockResolvedValue(1);
  const ai = new SearchAI({ $transaction: (fn) => fn({ $executeRaw: reserve }) } as never);
  expect(await ai.embed('test')).toBeNull();
  expect(await ai.embed('test2')).toBeNull();
  expect(reserve).toHaveBeenCalledTimes(2);
  expect(fetch).toHaveBeenCalledTimes(1);
});
it('falls back independently and reranks only eligible head', async () => {
  process.env.SEARCH_RERANK_ENABLED = 'true';
  process.env.SEARCH_RERANK_TOP_K = '2';
  const ai = { rerank: jest.fn().mockResolvedValueOnce([0, 1]).mockRejectedValueOnce(Error()) };
  const svc = new ProductSearch({} as never, ai as never);
  jest.spyOn(svc, 'dense').mockRejectedValueOnce(Error()).mockResolvedValue(['a']);
  const r = await svc.retrieve('kem', async () => ({ ids: ['b'], total: 1 }));
  expect(r.ids).toEqual(['b']);
  expect((await svc.retrieve('kem', async () => null)).ids).toEqual(['a']);
  const rows = ['a', 'b', 'c'].map((id) => ({
    id,
    category_id: 'x',
    effective_price: 1,
    context: id,
  }));
  expect(await svc.rank(rows, r, true)).toEqual([rows[1], rows[0], rows[2]]);
  expect(await svc.rank(rows, r, true)).toEqual(rows);
  expect(await svc.rank(rows, r, false)).toEqual(rows);
  expect(ai.rerank).toHaveBeenCalledTimes(2);
});
it('never sends keyword tags in a phrase_prefix query', async () => {
  const os = new OpenSearchProductService({
    get: () => 'http://user:pass@localhost:9200',
  } as never);
  const search = jest.fn().mockResolvedValue({ body: { hits: { hits: [], total: 0 } } });
  Object.assign(os, { isConnected: true, client: { search } });
  await os.search('kem');
  await os.suggest('kem');
  await os.searchHints('kem');
  expect(search).toHaveBeenCalledTimes(3);
  expect(os.getStatus().node).not.toContain('pass');
  for (const [args] of search.mock.calls) {
    const prefixes: any[] = [];
    JSON.stringify(args, (_, v) => {
      if (v?.type === 'phrase_prefix') prefixes.push(v);
      return v;
    });
    expect(prefixes).toHaveLength(1);
    expect(prefixes[0].fields.join()).not.toContain('tags');
  }
});
