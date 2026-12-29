import { Ledger, type Book } from '../bedrock-budget';
import { ConversePort, type Settings } from '../bedrock-transport';
export const usage = { inputTokens: 100, outputTokens: 10, totalTokens: 110 };
export const tool = (name: string, input: object) => ({
  toolUse: { name, input, toolUseId: 'id' },
});
export const output = (content: object[], stopReason = 'tool_use') => ({
  usage,
  stopReason,
  output: { message: { role: 'assistant', content } },
});
export const search = () =>
  output([tool('search_products', { query: 'serum', limit: 2, op: 'LT', vnd: 300000 })]);
export const message = 'Tìm hai serum dưới 300k';
export const query = 'Chính sách đổi trả thế nào?';
export const scope = () => ({
  id: 'turn',
  guest: 'guest',
  deadline: Date.now() + 4000,
  current: async () => true,
});
export function harness(answer: (body: any, n: number) => any = search) {
  const plan = {
    key: 'lab',
    input: 4000,
    output: 1024,
    perMillionIn: 1000,
    perMillionOut: 2000,
    groupLimit: 30,
    guestLimit: 6,
  };
  const book: Book = {
    plan,
    limit: 500,
    spent: 0,
    held: 0,
    receipts: [],
    blocked: false,
    day: Math.floor(Date.now() / 86400000),
    until: Date.now() + 300000,
  };
  const ledger = new Ledger({ change: async (f) => f(book, Date.now()) }, plan);
  const events: string[] = [],
    wire: any[] = [],
    signals: AbortSignal[] = [];
  const settings: Settings = {
    access: () => ({
      mode: 'fake',
      lab: true,
      target: {
        model: 'synthetic',
        region: 'us-east-1',
        project: 'default',
        profile: '',
        destinations: ['us-east-1'],
      },
    }),
    ledger,
    observe: (stage, event) => events.push(stage + '-' + event),
    fake: async (body, signal) => {
      signals.push(signal);
      wire.push(JSON.parse(body));
      const result = await answer(wire.at(-1), wire.length);
      if (typeof result === 'number')
        return {
          status: result,
          body: {
            message: 'synthetic',
            __type:
              result === 403
                ? 'AccessDeniedException'
                : result === 429
                  ? 'ThrottlingException'
                  : 'ServiceUnavailableException',
          },
        };
      return { status: 200, body: result };
    },
  };
  return { book, settings, events, wire, signals, port: new ConversePort(settings) };
}
import { Shopping } from '../shopping';
import { Conversations, type Item } from '../conversations';
import { PolicySearch } from '../policy';
import { documents } from '../policy-source';
export const term =
  'Gửi yêu cầu đổi hàng chưa mở niêm phong trong 7 ngày kể từ khi nhận, kèm hóa đơn.';
export function flow(answer: (body: any, n: number) => any) {
  const h = harness(answer);
  const data = new Map<string, string>();
  const sessions = new Conversations({
    read: async (g) => data.get(g) ?? null,
    swap: async (g, old, value) => {
      if (old !== (data.get(g) ?? null)) return false;
      data.set(g, value);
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
  const catalog = {
    list: jest.fn(async () => structuredClone(items)),
    byIds: jest.fn(async (ids: string[]) =>
      structuredClone(items.filter((i) => ids.includes(i.id))),
    ),
    stock: jest.fn(async (p: string, id: string, city: string) => ({
      complete: true,
      rows: [{ hasInventory: true, availableQuantity: id === 'B15' ? 0 : 4 }],
    })),
  };
  const docs = documents({
    pages: [
      {
        id: 'p',
        slug: 'chinh-sach-doi-tra',
        title: 'Đổi trả',
        content: term,
        updatedAt: new Date(),
      },
    ],
    faqs: [],
  });
  const source = { read: jest.fn(async () => docs), visible: jest.fn(async () => true) };
  const policy = new PolicySearch(source);
  const mode = { port: h.port, explain: true };
  const shopping = new Shopping(sessions, { route: jest.fn() }, catalog, 2000, policy, () => mode);
  let last: any,
    seq = 0;
  async function send(input: string | { choiceId: string }) {
    last = await shopping.run('guest', {
      requestId: 'r' + ++seq,
      ...(last ? { threadId: last.threadId, version: last.version } : {}),
      ...(typeof input === 'string' ? { message: input } : input),
    });
    return last;
  }
  return { ...h, catalog, items, docs, policy, source, shopping, send, mode };
}
