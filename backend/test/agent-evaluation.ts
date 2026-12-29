import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { parseChat } from '@modules/customer-agent/chat.controller';
import { Conversations, type Item } from '@modules/customer-agent/conversations';
import { type Catalog, Shopping } from '@modules/customer-agent/shopping';
import { folded, timed, type Router, type Decision } from '@modules/customer-agent/routing';
import { PolicySearch } from '@modules/customer-agent/policy';
import { hash, type PolicySource } from '@modules/customer-agent/policy-source';

export type Input = {
  id: string;
  message: string;
  group: 'routing' | 'policy' | 'unanswerable';
  state: {
    visible?: string[];
    ml?: Record<string, number[]>;
    pending?: { intent: string; ref: string; city: string; missing: string };
  };
};
export type PolicyRow = { id: string; title: string; text: string; synthetic: boolean };
export const limits = { caseMs: 3500, routerMs: 900 };

export function demoSource(rows: PolicyRow[]): PolicySource {
  assert.equal(rows.length, 10);
  assert.equal(new Set(rows.map((r) => r.id)).size, 10);
  const documents = rows.map((r) => {
    assert(r.synthetic === true && typeof r.id === 'string' && /^F\d{2}$/.test(r.id));
    return {
      sourceId: r.id,
      title: r.title,
      html: r.text,
      version: hash(r),
      url: '/faq',
      updatedAt: '2026-11-01T00:00:00.000Z',
    };
  });
  return { read: async () => documents, visible: async (d) => documents.includes(d) };
}

async function policy(message: string, source: PolicySource) {
  const search = new PolicySearch(source);
  const found = await search.retrieve(message);
  const top3 = [...new Set(found.top.slice(0, 3).map((p) => p.sourceId))];
  const answer = await search.answer(message, found);
  if (!answer.abstain) assert(await search.current(found.mark, answer.citations));
  return { top3, abstain: answer.abstain };
}

// Deliberately small, independent of interpret(), expected actions and case identifiers.
const mock: Router['route'] = async (message, { refs, waitingRef, city }) => {
  const q = folded(message);
  if (q.includes('so sanh')) return { tool: 'compare_products', refs };
  const price = /(duoi|toi da)\s*(\d+)\s*(k|nghin)?/.exec(q);
  if (q.includes('serum') && price)
    return {
      tool: 'search_products',
      query: 'serum',
      limit: Number(/(\d+) serum/.exec(q)?.[1] ?? 2),
      op: price[1] === 'duoi' ? 'LT' : 'LTE',
      vnd: Number(price[2]) * (price[3] ? 1000 : 1),
    };
  if (/\b(con|ton|kho)\b/.test(q)) {
    const size = /(\d+)\s*ml/.exec(q);
    const location = q.includes('da nang') ? 'Đà Nẵng' : q.includes('hue') ? 'Huế' : city;
    return {
      tool: 'check_stock',
      ref: q.includes('thu hai') ? refs[1] : (waitingRef ?? refs[0]),
      ...(size ? { ml: Number(size[1]) } : {}),
      ...(location ? { city: location } : {}),
    };
  }
  return { tool: 'decline' };
};

const cities = new Map([
  ['DN', 'Đà Nẵng'],
  ['HUE', 'Huế'],
]);
function fixtures() {
  return ['A', 'B'].map((ref): Item => ({
    ref,
    id: 'product-' + ref,
    name: 'Serum ' + ref,
    slug: 'serum-' + ref.toLowerCase(),
    variants: (ref === 'A' ? [30] : [15, 30]).map((ml) => ({
      id: ref + '-' + ml,
      ml,
      priceVnd: ml === 15 ? 160000 : ref === 'A' ? 280000 : 290000,
    })),
  }));
}

async function prepare(
  sessions: Conversations,
  guest: string,
  items: Item[],
  state: Input['state'],
) {
  if (!state.visible) {
    assert.deepEqual(state, {});
    return {};
  }
  const visible = state.visible.map((ref) => {
    const item = items.find((i) => i.ref === ref);
    assert(item);
    assert.deepEqual(
      state.ml?.[ref],
      item.variants.map((v) => v.ml),
    );
    return item;
  });
  assert(visible.length && new Set(visible).size === visible.length);
  const { threadId, version } = await sessions.turn(
    guest,
    { requestId: randomUUID() },
    async (s) => {
      s.visible = visible;
      const p = state.pending;
      if (p) {
        const item = visible.find((i) => i.ref === p.ref);
        assert(
          item &&
            item.variants.length > 1 &&
            p.intent === 'check_stock' &&
            p.missing === 'ml' &&
            cities.has(p.city),
        );
        s.pending = { ref: item.ref, city: cities.get(p.city), attempts: 0 };
        s.choices = item.variants.map((v) => ({ id: '', variantId: v.id, label: v.ml + ' ml' }));
        return { kind: 'clarify', field: 'ml', text: 'Chọn dung tích' };
      }
      return {
        kind: 'results',
        text: 'Danh sách',
        cards: visible.map(({ name, slug, ref }) => ({ name, slug, ref })),
      };
    },
  );
  return { threadId, version };
}

const tools = new Set([
  'search_products',
  'check_stock',
  'compare_products',
  'decline',
  'clarify',
  'navigation',
  'search_policy',
]);
type Trace = { id: string; status: 'ok' | 'error' | 'timeout'; proposedAction: string | null };
async function shopping(
  message: string,
  state: Input['state'],
  route: Router['route'],
  trace: Trace,
) {
  const guest = randomUUID();
  let saved: string | null = null;
  const sessions = new Conversations({
    read: async () => saved,
    swap: async (_, old, next) => {
      if (old !== saved) return false;
      saved = next;
      return true;
    },
  });
  const items = fixtures();
  const previous = await prepare(sessions, guest, items, state);
  let proposal: Decision | undefined;
  let failure: unknown;
  const router: Router = {
    route: async (m, ctx) => {
      // decide() catches rejected proposals. Preserve infrastructure failures before that fallback.
      try {
        const raw = await timed(() => route(m, ctx), limits.routerMs);
        const tool = (raw as Decision | null)?.tool;
        trace.proposedAction = tool && tools.has(tool) ? tool : 'invalid';
        proposal = raw as Decision;
        return raw;
      } catch (e) {
        failure = e ?? new Error();
        throw e;
      }
    },
  };
  const calls: {
    list?: Parameters<Catalog['list']>;
    stock?: Parameters<Catalog['stock']>;
    ids?: string[];
  } = {};
  const catalog: Catalog = {
    list: async (...args) => {
      calls.list = args;
      return items.filter(
        (i) =>
          i.name.toLowerCase().includes(args[0]) && i.variants.some((v) => v.priceVnd! <= args[1]),
      );
    },
    byIds: async (ids) => {
      calls.ids = ids;
      return items.filter((i) => ids.includes(i.id));
    },
    stock: async (...args) => {
      calls.stock = args;
      return { complete: true, rows: [{ hasInventory: true, availableQuantity: 4 }] };
    },
  };
  const service = new Shopping(sessions, router, catalog);
  const answer = await service.run(
    guest,
    parseChat({ requestId: randomUUID(), message, ...previous }),
  );
  if (failure !== undefined) throw failure;
  switch (answer.kind) {
    case 'results': {
      // Only an accepted search reaches list. Card count is not the requested limit.
      assert(proposal?.tool === 'search_products');
      assert.deepEqual(calls.list, [proposal.query, proposal.vnd]);
      const { tool, query, op, vnd, ...args } = proposal;
      return {
        action: tool,
        args: { ...args, category: query, [op === 'LT' ? 'priceLt' : 'priceLte']: vnd },
      };
    }
    case 'comparison': {
      assert(calls.ids?.length === 2);
      const refs = calls.ids.map((id) => items.find((i) => i.id === id)!.ref);
      return { action: 'compare_products', args: { refs } };
    }
    case 'stock': {
      const item = items.find((i) => i.ref === answer.ref);
      const variant = item?.variants.find((v) => v.ml === answer.ml);
      const city = [...cities].find(([, name]) => name === answer.city)?.[0];
      assert(item && variant && city);
      assert.deepEqual(calls.stock, [item.id, variant.id, answer.city]);
      return { action: 'check_stock', args: { ref: item.ref, ml: variant.ml, city } };
    }
    case 'clarify': {
      // The wire field is singular even for the explicit pair clarification.
      const pair =
        answer.field === 'product' && answer.text === 'Vui lòng chọn đúng hai sản phẩm để so sánh.';
      assert(typeof answer.field === 'string');
      return { action: 'clarify', args: { missing: pair ? 'products' : answer.field } };
    }
    case 'decline':
      return { action: 'decline', args: {} };
    default:
      throw Error('unexpected shopping result');
  }
}

export async function evaluate(
  { id, message, group, state }: Input,
  docs: PolicyRow[],
  route = mock,
  source?: PolicySource,
  ms: number = limits.caseMs,
) {
  assert(typeof id === 'string' && /^[A-Z]\d{2}$/.test(id));
  const trace: Trace = { id, status: 'ok', proposedAction: null };
  try {
    assert(typeof message === 'string' && message.trim());
    assert(['routing', 'policy', 'unanswerable'].includes(group));
    const start = performance.now();
    const result = await timed(
      async () =>
        group === 'routing'
          ? shopping(message, state, route, trace)
          : policy(message, source ?? demoSource(docs)),
      ms,
    );
    if (performance.now() - start >= ms) throw Error('timeout');
    return { prediction: { id, status: 'ok', ...result }, trace };
  } catch (e) {
    trace.status =
      e instanceof Error &&
      (e.message === 'timeout' ||
        e.name === 'TimeoutError' ||
        (e as NodeJS.ErrnoException).code === 'ETIMEDOUT')
        ? 'timeout'
        : 'error';
    return { prediction: { id, status: trace.status }, trace: { ...trace } };
  }
}
