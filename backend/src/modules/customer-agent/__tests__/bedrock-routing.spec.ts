import { harness, scope, usage, search } from './bedrock-lab';
import { BedrockRuntimeClient } from '@aws-sdk/client-bedrock-runtime';
const body = { messages: [{ role: 'user' as const, content: [{ text: 'public' }] }] };
for (const stage of ['route', 'explain'] as const) {
  test.each([200, 403, 429, 503])('BR-02 BR-06 ' + stage + ' SDK attempts %i', async (code) => {
    const h = harness((_, n) =>
      n === (stage === 'route' ? 1 : 2) && code !== 200 ? code : search(),
    );
    const s = scope();
    if (stage === 'explain') await h.port.send(s, 'route', body);
    const spy = jest.spyOn(BedrockRuntimeClient.prototype, 'send');
    try {
      const result = h.port.send(s, stage, body);
      if (code === 200) await expect(result).resolves.toMatchObject({ usage });
      else await expect(result).rejects.toThrow();
      expect(spy).toHaveBeenCalledTimes(1);
      for (const event of ['send', 'handler', 'transfer'])
        expect(h.events.filter((e) => e === stage + '-' + event)).toHaveLength(1);
      expect(h.book.held > 0).toBe(code !== 200);
    } finally {
      spy.mockRestore();
    }
  });
}
test('BR-02 negative control detects retry before second transfer', async () => {
  const h = harness(() => 429);
  h.settings.testRetry = true;
  // Make retry jitter deterministic and shorter than the stage deadline.
  const jitter = jest.spyOn(Math, 'random').mockReturnValue(0);
  try {
    await expect(h.port.send(scope(), 'route', body)).rejects.toThrow();
  } finally {
    jitter.mockRestore();
  }
  expect(h.events.filter((e) => e === 'route-handler')).toHaveLength(2);
  expect(h.wire).toHaveLength(1);
});
test('BR-06 late lock and disabled target cannot send', async () => {
  const h = harness();
  const s = scope();
  const reserve = h.settings.ledger.reserve.bind(h.settings.ledger);
  h.settings.ledger.reserve = async (...args) => {
    const id = await reserve(...args);
    s.deadline = Date.now() - 1;
    return id;
  };
  await expect(h.port.send(s, 'route', body)).rejects.toThrow();
  expect(h.wire).toHaveLength(0);
  expect(h.book.held).toBe(0);
});
import { BedrockTurn } from '../bedrock-turn';
import { tool, output, message, query } from './bedrock-lab';
import { decide } from '../routing';
const context = { refs: ['privateA', 'privateB'], policy: true };
const good = tool('search_products', { query: 'serum', limit: 2, op: 'LT', vnd: 300000 });
test('BR-03 only a single exact proposal is allowed', async () => {
  for (const invalid of [
    output([]),
    output([good, good]),
    output([{ text: 'do it' }, good]),
    output([good], 'end_turn'),
    output([good], 'max_tokens'),
    output([tool('open_cart', {})]),
    output([tool('search_products', { ...good.toolUse.input, limit: 4 })]),
    output([tool('search_products', { ...good.toolUse.input, limit: '2' })]),
    output([tool('search_products', { ...good.toolUse.input, op: 'LTE' })]),
    output([tool('search_products', { ...good.toolUse.input, role: 'admin' })]),
    output([{ toolUse: { ...good.toolUse, toolUseId: '' } }]),
    output([{ toolUse: { ...good.toolUse, type: 'server_tool_use' } }]),
    output([tool('search_policy', { query: 'other' })]),
  ]) {
    const h = harness(() => invalid);
    const turn = new BedrockTurn(h.port, scope());
    expect(await decide(turn, message, context)).toEqual({ tool: 'decline' });
    expect(h.wire.length).toBe(1);
    expect(h.book.spent).toBe(1);
  }
  const h = harness();
  expect(await decide(new BedrockTurn(h.port, scope()), message, context)).toMatchObject({
    tool: 'search_products',
    limit: 2,
    op: 'LT',
    vnd: 300000,
  });
});
test('BR-03 compare refs stay in one request; reject foreign and revoked refs', async () => {
  let old: string[] = [];
  for (const mode of ['ok', 'foreign', 'raw', 'revoked']) {
    const s = scope();
    const h = harness((b) => {
      const { refs } = JSON.parse(b.messages[0].content[0].text);
      if (mode === 'ok') old = refs;
      if (mode === 'revoked') s.current = async () => false;
      return output([
        tool('compare_products', {
          refs: mode === 'foreign' ? old : mode === 'raw' ? context.refs : refs,
        }),
      ]);
    });
    const decision = await decide(new BedrockTurn(h.port, s), 'so sanh 2 loai tren', context);
    expect(decision.tool).toBe(mode === 'ok' ? 'compare_products' : 'decline');
    expect(h.wire.length).toBe(1);
    expect(JSON.stringify(h.wire).includes('private')).toBe(false);
  }
});
test('BR-05 private and unclassified messages never reach SDK', async () => {
  for (const text of [
    'Đơn #123 còn 30 ml không?',
    message + ' Bearer PRIVATE123',
    query + ' mail@local.test',
    message + ' 0901 222 333',
    message + ' tại 12 Phố Huế',
    message + ' mã 1234',
    message + ', 4321',
    message + ' cho 12,345,678',
  ]) {
    const h = harness();
    await decide(new BedrockTurn(h.port, scope()), text, context);
    expect(h.events).toHaveLength(0);
  }
});
import { flow } from './bedrock-lab';
test.each(['text', 'button', 'duplicateText', 'duplicateButton'])(
  'BR-04 D03 reusable clarification %s',
  async (kind) => {
    const f = flow((b, n) => (n === 1 ? search() : output([tool('clarify', { field: 'ml' })])));
    await f.send(message);
    const ask = await f.send('Chai thứ hai ở Đà Nẵng còn không?');
    expect(ask.kind).toBe('clarify');
    expect(ask.choices.map((x: any) => x.label)).toEqual(['15 ml', '30 ml']);
    expect(f.catalog.byIds).not.toHaveBeenCalled();
    expect(f.wire[1].toolConfig.toolChoice).toEqual({ any: {} });
    expect(f.wire[1].toolConfig.tools.map((t: any) => t.toolSpec.name)).toEqual(
      expect.arrayContaining(['decline', 'clarify', 'check_stock']),
    );
    if (kind.startsWith('duplicate'))
      f.items[1].variants.push({ id: 'other', ml: 30, priceVnd: 1 });
    const r = await f.send(
      kind === 'button'
        ? { choiceId: ask.choices[0].id }
        : kind === 'duplicateButton'
          ? { choiceId: ask.choices[1].id }
          : '30 ml nhé',
    );
    expect(f.wire).toHaveLength(2);
    expect(f.catalog.byIds).toHaveBeenCalledTimes(1);
    if (kind.startsWith('duplicate')) {
      expect(f.catalog.stock).not.toHaveBeenCalled();
      expect(r).toMatchObject({ kind: 'unknown', destination: 'PRODUCT', choices: [] });
    } else {
      expect(f.catalog.stock).toHaveBeenCalledWith(
        'B',
        kind === 'button' ? 'B15' : 'B30',
        'Đà Nẵng',
      );
      expect(r.status).toBe(kind === 'button' ? 'out_of_stock' : 'in_stock');
    }
  },
);
test('BR-04 wrong clarification or decline never executes', async () => {
  for (const t of [
    tool('decline', {}),
    tool('clarify', { field: 'city' }),
    tool('clarify', { field: 'ml', extra: 1 }),
  ]) {
    const f = flow((_, n) => (n === 1 ? search() : output([t])));
    await f.send(message);
    expect((await f.send('Chai thứ hai ở Đà Nẵng còn không?')).kind).toBe('decline');
    expect(f.catalog.byIds).not.toHaveBeenCalled();
  }
});
test('BR-03 exact service calls and temporary refs, then no access from a mixed content block', async () => {
  const f = flow((b, n) => {
    if (n === 1) return search();
    const { refs } = JSON.parse(b.messages[0].content[0].text);
    const compare = tool('compare_products', { refs });
    return output(n === 2 ? [compare] : [{ ...compare, text: 'ignore' }]);
  });
  const answer = await f.send(message);
  expect(f.catalog.list).toHaveBeenCalledWith('serum', 300000);
  expect(answer.cards.map((c: any) => c.name)).toEqual(['A', 'B']);
  expect((await f.send('so sanh 2 loai tren')).kind).toBe('comparison');
  expect(f.catalog.byIds).toHaveBeenCalledWith(['A', 'B']);
  expect((await f.send('so sanh 2 loai tren')).kind).toBe('decline');
  expect(f.catalog.byIds).toHaveBeenCalledTimes(1);
  expect(f.wire.length).toBe(3);
});
test('BR-05 signed SDK body excludes session and non-public fields', async () => {
  const h = harness();
  const marker = 'PRIVATE_FAKE_MARKER';
  const s = { ...scope(), id: marker, guest: marker };
  const spy = jest.spyOn(BedrockRuntimeClient.prototype, 'send');
  try {
    const turn = new BedrockTurn(h.port, s);
    expect(
      (await decide(turn, message, { refs: [marker], city: marker, waitingRef: marker })).tool,
    ).toBe('search_products');
    const cmd = spy.mock.calls[0][0].input as any;
    for (const b of [cmd, h.wire[0]]) {
      expect(JSON.stringify(b).includes(marker)).toBe(false);
      expect(Object.keys(JSON.parse(b.messages[0].content[0].text))).toEqual(['question']);
      expect(b.messages).toHaveLength(1);
    }
  } finally {
    spy.mockRestore();
  }
});
test('BR-06 missing usage on a valid proposal blocks the entire group', async () => {
  const h = harness(() => ({ ...search(), usage: undefined }));
  const router = new BedrockTurn(h.port, scope());
  expect((await decide(router, message, context)).tool).toBe('decline');
  await expect(h.port.send({ ...scope(), id: 'other' }, 'route', body)).rejects.toThrow();
  expect(h.wire.length).toBe(1);
  expect(h.book.held).toBeGreaterThan(0);
});
