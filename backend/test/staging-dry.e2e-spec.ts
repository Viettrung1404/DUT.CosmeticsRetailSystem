import {
  flow,
  message,
  output,
  query,
  term,
  tool,
} from '@modules/customer-agent/__tests__/bedrock-lab';

import { groqRequest } from '@modules/customer-agent/groq-transport';

test.each([
  ['dưới', 'LT', 1],
  ['tối đa', 'LTE', 2],
] as const)('H03 %s keeps the exact price boundary in Shopping', async (phrase, op, count) => {
  const h = flow((body) => {
    const request = groqRequest(body);
    return decode(request, [
      mockCall('search_products', { query: 'serum', op, limit: 2, vnd: 180000 }),
    ]);
  });
  h.mode.explain = false;
  h.items[0].variants[0].priceVnd = 180000;
  const r = await h.send('Tìm hai serum ' + phrase + ' 180k');
  expect(r.kind).toBe('results');
  expect(r.cards).toHaveLength(count);
  expect(r.cards.some((card: { slug: string }) => card.slug === 'A')).toBe(op === 'LTE');
  expect(h.catalog.list).toHaveBeenCalledTimes(1);
});

function mockCall(name: string, args: object) {
  return {
    type: 'function',
    function: { name, arguments: JSON.stringify(args) },
  };
}
function decode(request: ReturnType<typeof groqRequest>, calls: ReturnType<typeof mockCall>[]) {
  if (calls.length !== 1 || calls[0].type !== 'function') throw Error('Expected one tool');
  const fn = calls[0].function;
  if (!request.tools.some((t) => t.function.name === fn.name)) throw Error('Unlisted tool');
  return output([tool(fn.name, JSON.parse(fn.arguments))]);
}

test.each(['Converse', 'Groq'])('GU-STAGE-01 S01 %s mock only', async (provider) => {
  const groq = provider === 'Groq';
  const replies = [
    mockCall('search_products', {
      query: 'serum',
      limit: 2,
      op: 'LT',
      vnd: 300000,
    }),
    mockCall('clarify', { field: 'ml' }),
    mockCall('search_policy', { query }),
  ];
  const sizes: number[] = [];
  const h = flow((body, n) => {
    const payload = groq ? groqRequest(body) : body;
    sizes.push(Buffer.byteLength(JSON.stringify(payload)));
    if (!body.toolConfig) {
      const state = JSON.parse(body.messages[0].content[0].text);
      return output([{ text: JSON.stringify(state.evidence) }], 'end_turn');
    }
    const call = replies[n - 1];
    if ('tools' in payload) return decode(payload, [call]);
    return output([tool(call.function.name, JSON.parse(call.function.arguments))]);
  });
  h.mode.explain = !groq;
  await h.send(message);
  expect(h.catalog.list).toHaveBeenCalledTimes(1);
  expect(h.wire).toHaveLength(1);
  const next = await h.send('Chai thứ hai ở Đà Nẵng còn không?');
  expect(h.wire).toHaveLength(2);
  const choice = next.choices.find((c: { label: string }) => c.label === '30 ml');
  expect((await h.send({ choiceId: choice.id })).status).toBe('in_stock');
  expect(h.catalog.stock).toHaveBeenCalledTimes(1);
  expect(h.wire).toHaveLength(2);
  expect(await h.send(query)).toMatchObject({
    kind: 'policy',
    text: term,
    abstain: false,
  });
  const caps = h.wire.map((b) => b.inferenceConfig.maxTokens);
  expect(caps).toEqual(groq ? [256, 256, 256] : [256, 256, 256, 1024]);
  expect(h.events.filter((e) => e.endsWith('-handler'))).toHaveLength(caps.length);
  expect(h.book.held).toBe(0);
  console.info(JSON.stringify({ provider, mock: true, bytes: sizes, maxOutput: caps }));
});
test('GU-STAGE-01 S02 blocked ledger and unexpected tool calls fail closed', async () => {
  const h = flow((body) => {
    const request = groqRequest(body);
    const call = mockCall('decline', {});
    return decode(request, [call, call]);
  });
  expect((await h.send(message)).kind).toBe('decline');
  expect(h.wire).toHaveLength(1);
  const request = groqRequest(h.wire[0]);
  const call = mockCall('decline', {});
  expect(() => decode(request, [call, call])).toThrow('Expected one tool');
  expect(() => decode(request, [mockCall('write', {})])).toThrow('Unlisted tool');
  h.book.blocked = true;
  await h.send(message);
  expect(h.wire).toHaveLength(1);
  expect(h.catalog.list).not.toHaveBeenCalled();
});
