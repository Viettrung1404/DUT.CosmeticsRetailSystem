import { isDeepStrictEqual } from 'node:util';
import { Conversations, type Item } from '@modules/customer-agent/conversations';
import { PolicySearch } from '@modules/customer-agent/policy';
import { documents } from '@modules/customer-agent/policy-source';
import { Shopping } from '@modules/customer-agent/shopping';
import { interpret, type SearchTrace } from '@modules/customer-agent/routing';
import type { ModelPort } from '@modules/customer-agent/bedrock-transport';

export const scenarios = [
  {
    id: 'G1',
    question: 'Tìm hai serum dưới 300k',
    kind: 'results',
    input: 1500,
  },
  {
    id: 'G2',
    question: 'Chai thứ hai ở Đà Nẵng còn không?',
    kind: 'clarify',
    input: 1600,
  },
  { id: 'G3', question: '', kind: 'stock', input: 0 },
  {
    id: 'G4',
    question: 'Chính sách đổi trả thế nào?',
    kind: 'policy',
    input: 1300,
  },
];
export const term =
  'Gửi yêu cầu đổi hàng chưa mở niêm phong trong 7 ngày kể từ khi nhận, kèm hóa đơn.';

export function fixture(
  port: ModelPort,
  observeSearch: (trace: SearchTrace) => void,
  explain = false,
) {
  let session: string | null = null;
  const sessions = new Conversations({
    read: async () => session,
    swap: async (_, old, next) => {
      if (old !== session) return false;
      session = next;
      return true;
    },
  });
  const items: Item[] = ['A', 'B'].map((id) => ({
    id,
    ref: '',
    slug: id,
    name: id,
    variants: (id === 'A' ? [30] : [15, 30]).map((ml) => ({
      id: id + ml,
      ml,
      priceVnd: ml * 9000,
    })),
  }));
  const docs = documents({
    pages: [
      {
        id: 'p',
        slug: 'chinh-sach-doi-tra',
        title: 'Đổi trả',
        content: term,
        updatedAt: new Date('2026-12-28T00:00:00Z'),
      },
    ],
    faqs: [],
  });
  const policy = new PolicySearch({
    read: async () => docs,
    visible: async (d) => d.version === docs[0].version,
  });
  let stock = 0,
    catalogReads = 0;
  const catalog: ConstructorParameters<typeof Shopping>[2] = {
    list: async () => {
      catalogReads++;
      return structuredClone(items);
    },
    byIds: async (ids) => structuredClone(items.filter((x) => ids.includes(x.id))),
    stock: async (p, v, city) => {
      if (p !== 'B' || v !== 'B30' || city !== 'Đà Nẵng') throw Error('BAD_STOCK_TARGET');
      stock++;
      return {
        complete: true,
        rows: [{ hasInventory: true, availableQuantity: 4 }],
      };
    },
  };
  const shopping = new Shopping(
    sessions,
    {
      route: async () => {
        throw Error('MODEL_OFF');
      },
    },
    catalog,
    undefined,
    policy,
    () => ({ port, explain, observeSearch }),
  );
  return {
    shopping,
    // Rebuild the public cards with fresh local refs. Never dispatch a model for setup.
    async prepareCards() {
      const local = new Shopping(sessions, { route: async (q, ctx) => interpret(q, ctx) }, catalog);
      const result = await local.run('staging-guest', {
        requestId: 'seed',
        message: scenarios[0].question,
      });
      if (
        result.kind !== 'results' ||
        !Array.isArray(result.cards) ||
        result.cards.length !== 2 ||
        result.cards[0].slug !== 'A' ||
        result.cards[1].slug !== 'B' ||
        catalogReads !== 1 ||
        stock !== 0
      )
        throw Error('INVALID_CONTEXT');
      return { threadId: result.threadId, version: result.version };
    },
    stock: () => stock,
    catalogReads: () => catalogReads,
    source: docs[0],
  };
}

export function safeState(state: unknown, index: number) {
  const question = scenarios[index].question;
  if (!question) return false;
  if (index !== 1) return isDeepStrictEqual(state, { question });
  const refs = (state as { refs?: unknown })?.refs;
  return (
    Array.isArray(refs) &&
    refs.length === 2 &&
    new Set(refs).size === 2 &&
    refs.every(
      (v, i) =>
        typeof v === 'string' &&
        v.startsWith(`card_${i + 1}_`) &&
        /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v.slice(7)),
    ) &&
    isDeepStrictEqual(state, { question, refs })
  );
}
