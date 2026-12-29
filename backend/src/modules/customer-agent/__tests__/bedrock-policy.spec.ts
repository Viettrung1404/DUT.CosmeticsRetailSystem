import { harness, scope, search } from './bedrock-lab';
const body = { messages: [{ role: 'user' as const, content: [{ text: 'public' }] }] };
test.each(['route', 'explain'] as const)(
  'BR-06 timeout %s freezes unknown cost, late completion only settles',
  async (stage) => {
    let release!: () => void;
    const pending = new Promise<void>((r) => (release = r));
    const h = harness(async (_, n) => {
      if (n === (stage === 'route' ? 1 : 2)) await pending;
      return search();
    });
    const s = scope();
    if (stage === 'explain') await h.port.send(s, 'route', body);
    await expect(h.port.send(s, stage, body)).rejects.toThrow();
    expect(h.events).toContain(stage + '-abort');
    expect(h.signals.at(-1)?.aborted).toBe(true);
    expect(h.book.held).toBeGreaterThan(0);
    await expect(h.port.send({ ...scope(), id: 'second' }, 'route', body)).rejects.toThrow();
    release();
    await new Promise((r) => setTimeout(r, 30));
    expect(h.wire).toHaveLength(stage === 'route' ? 1 : 2);
    expect(h.book.spent).toBe(h.wire.length);
  },
);
import { flow, query, output, term, tool } from './bedrock-lab';
import { BedrockRuntimeClient } from '@aws-sdk/client-bedrock-runtime';
const route = () => output([tool('search_policy', { query })]);
test.each([
  'ok',
  'foreign',
  'changed',
  'extra',
  'wrongStop',
  'tool',
  'off',
  'denied',
  'wrongQuery',
  'timeout',
  'order',
  'duplicateKey',
  'private',
])('BR-05 FAQ %s', async (mode) => {
  const spy = jest.spyOn(BedrockRuntimeClient.prototype, 'send');
  const f = flow((body, n) => {
    if (n === 1)
      return mode === 'wrongQuery' ? output([tool('search_policy', { query: 'other' })]) : route();
    const { evidence } = JSON.parse(body.messages[0].content[0].text);
    if (mode === 'foreign') evidence[0].sourceId = 'outside';
    if (mode === 'changed') evidence[0].text += '!';
    if (mode === 'extra') evidence[0].url = '/help';
    if (mode === 'tool') return output([tool('open_cart', {})]);
    if (mode === 'timeout') return new Promise(() => {});
    let text = JSON.stringify(evidence);
    if (mode === 'duplicateKey') text = text.replace('{', '{"text":"bad",');
    return output([{ text }], mode === 'wrongStop' ? 'max_tokens' : 'end_turn');
  });
  try {
    if (mode === 'off') f.mode.explain = false;
    if (mode === 'denied') f.book.limit = 7;
    if (mode === 'private') f.docs[0].html += ' Bearer SYNTHETIC_TOKEN';
    const r = await f.send(mode === 'order' ? 'Đơn vừa mua của mình còn đổi được không?' : query);
    if (mode === 'order' || mode === 'wrongQuery') {
      expect(f.source.read).not.toHaveBeenCalled();
      expect(f.wire.length).toBe(mode === 'order' ? 0 : 1);
      return;
    }
    expect(f.wire.length).toBe(['off', 'denied', 'private'].includes(mode) ? 1 : 2);
    if (f.wire.length === 2) {
      expect(
        Object.prototype.hasOwnProperty.call(spy.mock.calls[1][0].input as object, 'toolConfig'),
      ).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(f.wire[1], 'toolConfig')).toBe(false);
      expect(Object.keys(JSON.parse(f.wire[1].messages[0].content[0].text)).sort()).toEqual([
        'evidence',
        'instruction',
        'question',
      ]);
    }
    if (mode === 'ok' || mode === 'off')
      expect(r).toMatchObject({ kind: 'policy', abstain: false, text: term });
    else
      expect(r).toMatchObject({
        kind: 'policy',
        abstain: true,
        claims: [],
        citations: [],
        action: 'open_help',
      });
  } finally {
    spy.mockRestore();
  }
});
test.each(['source', 'model', 'feature', 'policy', 'expired'])(
  'BR-05 revoked %s while waiting for explain permit',
  async (mode) => {
    const f = flow(() => route());
    const ledger = f.settings.ledger;
    const reserve = ledger.reserve.bind(ledger);
    ledger.reserve = async (...args) => {
      const id = await reserve(...args);
      if (args[2] === 'explain') {
        if (mode === 'source') f.source.visible.mockResolvedValue(false);
        if (mode === 'model') f.mode.explain = false;
        if (mode === 'feature')
          f.settings.access = () => ({
            mode: 'off',
            target: { model: '', project: '', profile: '', region: '', destinations: [] },
          });
        if (mode === 'policy') f.policy.enabled = false;
        if (mode === 'expired') f.book.until = 1;
      }
      return id;
    };
    const r = await f.send(query);
    // P07 withdraws the entire policy capability at delivery, even on abstention.
    if (mode === 'policy') {
      expect(r.kind).toBe('decline');
      expect(r.citations).toBeUndefined();
      expect(r.claims).toBeUndefined();
    } else
      expect(r).toMatchObject({
        kind: 'policy',
        abstain: true,
        claims: [],
        citations: [],
        action: 'open_help',
      });
    expect(f.wire.length).toBe(1);
    expect(f.book.held).toBe(0);
  },
);
test('BR-05 no source read for disabled policy or unsupported order', async () => {
  const f = flow(() => route());
  f.policy.enabled = false;
  await f.send(query);
  expect(f.wire.length).toBe(0);
  expect(f.source.read).not.toHaveBeenCalled();
});
test('BR-06 timer cancels a suspended permit, no late send or store side effects', async () => {
  jest.useFakeTimers();
  try {
    const h = harness();
    const ledger = h.settings.ledger;
    const reserve = ledger.reserve.bind(ledger);
    let release!: () => void;
    const waiting = new Promise<void>((r) => (release = r));
    ledger.reserve = async (...args) => {
      const id = await reserve(...args);
      await waiting;
      return id;
    };
    const task = expect(
      h.port.send({ ...scope(), deadline: Date.now() + 400 }, 'route', body),
    ).rejects.toThrow();
    await jest.advanceTimersByTimeAsync(300);
    await task;
    expect(h.events).toContain('route-abort');
    release();
    await jest.runAllTimersAsync();
    expect(h.book.held).toBe(0);
    expect(h.wire.length).toBe(0);
  } finally {
    jest.useRealTimers();
  }
});
test.each(['route', 'explain'] as const)(
  'BR-05 safe metadata and payload for %s transport failure',
  async (stage) => {
    const marker = 'SYNTHETIC_PRIVATE_TOKEN';
    const spies = (['log', 'warn', 'error', 'info', 'debug'] as const).map((k) =>
      jest.spyOn(console, k).mockImplementation(() => {}),
    );
    const sdk = jest.spyOn(BedrockRuntimeClient.prototype, 'send');
    try {
      const f = flow((_, n) => {
        if (n === (stage === 'route' ? 1 : 2)) throw Error(marker);
        return route();
      });
      const result = await f.send(query);
      const observed = [
        f.events,
        f.wire,
        result,
        sdk.mock.calls.map(([c]) => c.input),
        ...spies.map((s) => s.mock.calls),
      ];
      expect(JSON.stringify(observed).includes(marker)).toBe(false);
      expect(f.events).toContain(stage + '-transportError');
      expect(f.wire.length).toBe(stage === 'route' ? 1 : 2);
      if (stage === 'route') expect(result.kind).toBe('decline');
      else expect(result).toMatchObject({ abstain: true, citations: [] });
    } finally {
      sdk.mockRestore();
      spies.forEach((s) => s.mockRestore());
    }
  },
);
test('BR-05 reject a real section outside the evidence and changes after transfer', async () => {
  for (const mode of ['changed', 'ranked', 'missing', 'conflict']) {
    const f = flow((b, n) => {
      if (n === 1) return route();
      const { evidence } = JSON.parse(b.messages[0].content[0].text);
      if (mode === 'changed') f.source.visible.mockResolvedValue(false);
      if (mode === 'ranked') evidence[0] = foreign;
      return output([{ text: JSON.stringify(evidence) }], 'end_turn');
    });
    const { documents } = await import('../policy-source');
    const extra = documents({
      pages: [],
      faqs: [
        {
          id: 'foreign',
          category: null,
          question: 'Thông tin chính sách',
          answer:
            mode === 'conflict' ? term.replace('7 ngày', '14 ngày') : 'Giao hàng trong 3 ngày.',
          updatedAt: new Date(),
        },
      ],
    });
    f.docs.push(...extra);
    const { top } = await f.policy.retrieve(query);
    expect(top.length).toBe(2);
    const { sourceId, version, sectionId, text } = top.find(
      (t) => t.sourceId === extra[0].sourceId,
    )!;
    const foreign = { sourceId, version, sectionId, text };
    if (mode === 'missing') f.docs.length = 0;
    const result = await f.send(query);
    expect(result).toMatchObject({ abstain: true, claims: [], citations: [] });
    expect(f.wire.length).toBe(['changed', 'ranked'].includes(mode) ? 2 : 1);
  }
});
