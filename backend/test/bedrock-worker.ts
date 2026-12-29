import { BedrockRuntimeClient } from '@aws-sdk/client-bedrock-runtime';
import { target, verify } from './bedrock-db';
import { Ledger, type Plan, type Stage } from '@modules/customer-agent/bedrock-budget';
import { PostgresAccounts } from '@modules/customer-agent/bedrock-accounts';
import { Shopping } from '@modules/customer-agent/shopping';
import { Conversations } from '@modules/customer-agent/conversations';
import { PolicySearch } from '@modules/customer-agent/policy';
import { documents } from '@modules/customer-agent/policy-source';
import {
  harness,
  query,
  term,
  tool,
  message,
  search,
  output,
} from '@modules/customer-agent/__tests__/bedrock-lab';

const report = (type: string, pid?: number) => process.send!({ type, pid });
function barrier(command: string) {
  return new Promise<void>((resolve) => {
    function receive(m: string) {
      if (m === command) {
        process.off('message', receive);
        resolve();
      }
    }
    process.on('message', receive);
  });
}
async function work({
  schema,
  plan,
  stage,
  index,
}: {
  schema: string;
  plan: Plan;
  stage: Stage;
  index: number;
}) {
  const { db } = target(schema);
  const pid = await verify(db, schema);
  const start = barrier('start'),
    race = barrier('race'),
    release = barrier('release');
  const accounts = new PostgresAccounts(db, 'lab');
  const ledger = new Ledger(accounts, plan);
  // The worker handles exactly one turn. Count actual SDK calls independently of adapter events.
  let sends = 0,
    searches = 0;
  const client = BedrockRuntimeClient.prototype;
  const original = client.send;
  client.send = new Proxy(original, {
    apply(fn, receiver, args) {
      sends++;
      return Reflect.apply(fn, receiver, args);
    },
  });
  const reserve = ledger.reserve.bind(ledger);
  let denied = false;
  ledger.reserve = async (...args) => {
    if (args[2] === stage) {
      report('ready');
      await race;
    }
    try {
      return await reserve(...args);
    } catch (err) {
      if (args[2] === stage && err instanceof Error && err.message === 'BEDROCK_DENIED') {
        // Inspect the locked book while the winner still cannot settle.
        const reason = await accounts.change((b) => {
          if (b.receipts.some((r) => r.state === 'unknown')) return 'unknown';
          const hold = b.receipts.find(
            (r) => r.stage === stage && (r.state === 'held' || r.state === 'sending'),
          );
          if (!hold || b.limit - b.held - b.spent >= hold.max) return 'unexpected';
          return 'insufficient';
        });
        if (reason === 'unexpected') throw Error('unexplained denial');
        report(reason);
        denied = true;
        report('denied');
      }
      throw err;
    }
  };
  const h = harness(async (body, n) => {
    if (n === (stage === 'route' ? 1 : 2)) {
      report('transfer');
      await release;
    }
    if (stage === 'route') return search();
    if (n === 1) return output([tool('search_policy', { query })]);
    const { evidence } = JSON.parse(body.messages[0].content[0].text);
    return output([{ text: JSON.stringify(evidence) }], 'end_turn');
  });
  h.settings.ledger = ledger;
  report('boot', pid);
  await start;
  let state: string | null = null;
  const sessions = new Conversations({
    read: async () => state,
    swap: async (_, prev, next) => {
      if (prev !== state) return false;
      state = next;
      return true;
    },
  });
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
  const policy = new PolicySearch({ read: async () => docs, visible: async () => true });
  const retrieve = policy.retrieve.bind(policy);
  policy.retrieve = async (q) => {
    searches++;
    return retrieve(q);
  };
  let reads = 0;
  const unexpected = async () => {
    throw Error('unexpected tool');
  };
  const shopping = new Shopping(
    sessions,
    { route: unexpected },
    {
      list: async () => {
        reads++;
        return [];
      },
      byIds: unexpected,
      stock: unexpected,
    },
    2000,
    policy,
    () => ({ port: h.port, explain: true }),
  );
  const result = await shopping.run('guest' + index, {
    requestId: 'shared',
    message: stage === 'route' ? message : query,
  });
  if (stage === 'route') {
    if (reads !== Number(!denied) || (denied && result.kind !== 'decline'))
      throw Error('wrong route outcome');
  } else if (
    result.kind !== 'policy' ||
    (denied
      ? !result.abstain || result.action !== 'open_help'
      : result.text !== term || !Array.isArray(result.citations) || result.citations.length !== 1)
  )
    throw Error('wrong policy outcome');
  if (h.wire.length !== Number(stage === 'explain') + Number(!denied))
    throw Error('unexpected transfer');
  client.send = original;
  if (
    sends !== h.wire.length ||
    searches !== Number(stage === 'explain') ||
    h.events.filter((e) => e.endsWith('-handler')).length !== sends
  )
    throw Error('unexpected SDK or business count');
  await db.$disconnect();
  process.on('message', () => {});
  report('done');
}
process.once('message', (m) => work(m as Parameters<typeof work>[0]).catch(() => report('failed')));
