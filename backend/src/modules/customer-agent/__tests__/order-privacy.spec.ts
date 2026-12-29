import { BedrockRuntimeClient } from '@aws-sdk/client-bedrock-runtime';
import { flow, output, query, tool } from './bedrock-lab';
import { AllExceptionsFilter } from '@core/filters/http-exception.filter';
import { OrderTurns } from '../order-state';
import { Logger } from '@nestjs/common';

afterEach(() => jest.restoreAllMocks());
test('ORD-06 private fault before controller is sanitized and never logged', () => {
  const log = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
  const res = { status: jest.fn().mockReturnThis(), setHeader: jest.fn(), json: jest.fn() };
  const req = { path: '/api/v1/agent/chat', url: '/api/v1/agent/chat?secret=CANARY' };
  new AllExceptionsFilter().catch(Error('CANARY'), {
    switchToHttp: () => ({ getRequest: () => req, getResponse: () => res }),
  } as never);
  expect(JSON.stringify([res.json.mock.calls, log.mock.calls])).not.toContain('CANARY');
  expect(res.setHeader).toHaveBeenCalledWith('Cache-Control', 'private, no-store');
});
test('ORD-06 positive SDK control after private order, error and replay', async () => {
  const f = flow((body, n) =>
    n === 1
      ? output([tool('search_policy', { query })])
      : output(
          [{ text: JSON.stringify(JSON.parse(body.messages[0].content[0].text).evidence) }],
          'end_turn',
        ),
  );
  const send = jest.spyOn(BedrockRuntimeClient.prototype, 'send'),
    reserve = jest.spyOn(f.settings.ledger, 'reserve');
  const counts = () => [
    send.mock.calls.length,
    f.events.filter((e) => e.endsWith('-handler')).length,
    f.wire.length,
    reserve.mock.calls.length,
  ];
  const marks = [
    'CANARY',
    '0900000234',
    'private street',
    'ORD-X-92',
    'track_order',
    'return_eligibility',
    'list_orders',
  ];
  const leaks = (v: unknown) => marks.some((s) => JSON.stringify(v).includes(s));
  expect(leaks({ error: marks.join(' ') })).toBe(true);
  let saved: string | null = null;
  const turns = new OrderTurns(
    {
      read: async () => saved,
      swap: async (_, v) => {
        saved = v;
        return true;
      },
    },
    async () => Date.now() + 60000,
    {
      list: async () => {
        throw Error(marks.join(' '));
      },
      track: jest.fn(),
      eligible: jest.fn(),
    },
    'test',
  );
  const start = { requestId: 'a', message: 'xem don hang' };
  expect((await turns.turn(start)).kind).toBe('unverified');
  expect(leaks(await turns.turn(start))).toBe(false);
  await turns.turn({ requestId: 'b', message: marks.join(' ') });
  expect(counts()).toEqual([0, 0, 0, 0]);
  await f.send(query);
  expect(counts()).toEqual([2, 2, 2, 2]);
  expect(leaks([f.wire, send.mock.calls.map(([c]) => (c as any).input), f.events])).toBe(false);
  expect(f.wire[1]).not.toHaveProperty('toolConfig');
});
