import { Conversations } from '../conversations';
import { wishIntent } from '../wishlist-draft';

function setup(kind = 'results') {
  const visible = ['A', 'B', 'C'].map((id) => ({
    id,
    ref: 'ref' + id,
    name: id,
    slug: id.toLowerCase(),
    variants: [],
  }));
  const cards = visible.map(({ ref, name, slug }) => ({ ref, name, slug }));
  const rows = ['A', 'C', 'A', 'C'].map((id) => ({ ref: 'ref' + id, name: 'New ' + id }));
  const thread = {
    id: 'thread',
    version: 4,
    expires: 900000,
    state: { visible, pending: { ref: 'refB' } },
    entries: [{ result: { kind, cards, rows, threadId: 'thread', version: 4 } }],
  };
  const swap = jest.fn();
  const read = jest.fn(async (g: string) => (g === 'guest' ? JSON.stringify([thread]) : null));
  let time = 0;
  const sessions = new Conversations({ read, swap }, () => time);
  return { thread, swap, sessions, advance: (t: number) => (time = t) };
}
test('WISH-01 visible order is authoritative, no writes or TTL extension', async () => {
  const { sessions, swap } = setup();
  const list = await sessions.display('guest', 'thread', 4);
  expect(list?.items[1]).toEqual({ id: 'B', name: 'B', ref: 'refB', slug: 'b' });
  expect(wishIntent('Lưu sản phẩm thứ hai')).toEqual({ index: 1 });
  expect(wishIntent('Lưu sản phẩm thứ hai cho mình')).toEqual({ index: 1 });
  for (const input of [
    'OK',
    'xác nhận',
    'Lưu B',
    'Lưu sản phẩm thứ hai và thứ ba',
    'hủy',
    'bỏ thích',
    'lưu sản phẩm thứ hai vào giỏ',
  ])
    expect(wishIntent(input)).toBeNull();
  expect(swap).not.toHaveBeenCalled();
});
test('WISH-01 comparison counts products, not sizes, and uses delivered names', async () => {
  const { sessions, thread } = setup('comparison');
  expect((await sessions.display('guest', 'thread', 4))?.items.map((x) => [x.id, x.name])).toEqual([
    ['A', 'New A'],
    ['C', 'New C'],
  ]);
  thread.entries[0].result.rows[3].ref = 'refB';
  expect(await sessions.display('guest', 'thread', 4)).toBeNull();
});
test.each(['clarify', 'policy', 'stock', 'unknown'])(
  'WISH-01 no stale cards during %s',
  async (kind) => {
    const { sessions, swap } = setup(kind);
    expect(await sessions.display('guest', 'thread', 4)).toBeNull();
    expect(swap).not.toHaveBeenCalled();
  },
);
test('WISH-03 wrong owner, version, busy, expiry and corrupt refs', async () => {
  const { sessions, advance, thread } = setup();
  expect(await sessions.display('Y', 'thread', 4)).toBeNull();
  expect(await sessions.display('guest', 'other', 4)).toBeNull();
  expect(await sessions.display('guest', 'thread', 3)).toBeNull();
  thread.entries.push({} as never);
  expect(await sessions.display('guest', 'thread', 4)).toBeNull();
  thread.entries.pop();
  advance(899999);
  expect(await sessions.display('guest', 'thread', 4)).toBeTruthy();
  advance(900000);
  expect(await sessions.display('guest', 'thread', 4)).toBeNull();
  advance(0);
  thread.entries[0].result.cards[1].ref = 'unknown';
  expect(await sessions.display('guest', 'thread', 4)).toBeNull();
});
