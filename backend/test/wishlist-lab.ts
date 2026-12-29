import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { PrismaService } from '@infrastructure/database/prisma.service';
import { CustomerCommands } from '@modules/customer-commerce/infrastructure/commands';
import { WishlistService } from '@modules/customer-commerce/application/wishlist.service';
import { target, verify } from './bedrock-db';

export function measuredWriter(
  db: PrismaService,
  counters: { change: number; work: number },
  afterWork?: () => Promise<void>,
) {
  const commands = new CustomerCommands(db);
  const execute = commands.execute.bind(commands);
  commands.execute = (user, op, key, input, work) =>
    execute(user, op, key, input, async (tx, customer) => {
      counters.work++;
      const result = await work(tx, customer);
      await afterWork?.();
      return result;
    });
  const service = new WishlistService(db, commands);
  const change = service.change.bind(service);
  service.change = (...args) => {
    counters.change++;
    return change(...args);
  };
  return service;
}

export async function wishDb() {
  const { db: observer, schema, url } = target();
  let initialized = false;
  const closeObserver = async () => {
    try {
      if (initialized) await observer.$executeRawUnsafe('DROP SCHEMA ' + schema + ' CASCADE');
    } finally {
      await observer.$disconnect();
    }
  };
  try {
    await verify(observer, schema, true);
    initialized = true;
    const vector = await observer.$queryRaw<
      any[]
    >`SELECT name FROM pg_available_extensions WHERE name='vector'`;
    if (!vector.length || !process.env.WISH_PSQL)
      throw Error('BLOCKED: isolated PostgreSQL requires pgvector and WISH_PSQL');
    const sql = readdirSync('prisma/migrations')
      .sort()
      .filter((d) => /^\d/.test(d))
      .map((d) => readFileSync('prisma/migrations/' + d + '/migration.sql', 'utf8'))
      .join('\n');
    const out = spawnSync(
      process.env.WISH_PSQL,
      [
        '-X',
        '-w',
        '-q',
        '-v',
        'ON_ERROR_STOP=1',
        '-h',
        '127.0.0.1',
        '-p',
        '55434',
        '-U',
        'postgres',
        '-d',
        'glowup_readiness_test',
      ],
      {
        windowsHide: true,
        encoding: 'utf8',
        env: { ...process.env, PGPASSWORD: process.env.P08_LOCAL_PASS, PGCLIENTENCODING: 'UTF8' },
        input:
          'CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA public; SET search_path TO ' +
          schema +
          ',public;\n' +
          sql,
      },
    );
    if (out.status !== 0) throw Error('Lab migration failed: ' + out.stderr?.slice(-400));
    process.env.DATABASE_URL = url;
    const db = new PrismaService(),
      peer = new PrismaService();
    delete process.env.DATABASE_URL;
    const close = async () => {
      await Promise.all([db.$disconnect(), peer.$disconnect()]);
    };
    try {
      const pids = await Promise.all([
        verify(db, schema),
        verify(peer, schema),
        verify(observer, schema),
      ]);
      if (new Set(pids).size !== 3) throw Error('Expected three distinct lab connections');
      return {
        db,
        peer,
        observer,
        schema,
        pids,
        close: async () => {
          await close();
          await closeObserver();
        },
      };
    } catch (e) {
      await close();
      throw e;
    }
  } catch (e) {
    await closeObserver();
    throw e;
  }
}

export async function auditChanges(db: Pick<PrismaService, '$executeRawUnsafe' | '$queryRaw'>) {
  await db.$executeRawUnsafe('CREATE TABLE wish_audit (op text, xid bigint, pid int)');
  await db.$executeRawUnsafe(`CREATE FUNCTION audit_wish() RETURNS trigger LANGUAGE plpgsql AS $$
 BEGIN
 INSERT INTO wish_audit VALUES (TG_TABLE_NAME||TG_OP, txid_current(), pg_backend_pid());
 RETURN NULL;
 END $$`);
  for (const table of [
    'wishlists',
    'command_receipts',
    'user_behavior_events',
    'notifications',
    'email_outbox',
    'outbox_events',
  ]) {
    await db.$executeRawUnsafe(
      'CREATE TRIGGER observe AFTER INSERT OR DELETE OR UPDATE ON ' +
        table +
        ' FOR EACH ROW EXECUTE FUNCTION audit_wish()',
    );
  }
  return async () => {
    const [row] = await db.$queryRaw<any[]>`SELECT
 count(*) FILTER (WHERE op='wishlistsINSERT')::int AS added,
 count(*) FILTER (WHERE op='wishlistsDELETE')::int AS removed,
 count(*) FILTER (WHERE op='wishlistsUPDATE')::int AS updated,
 count(*) FILTER (WHERE op='command_receiptsINSERT')::int AS receipts,
 count(*) FILTER (WHERE op NOT LIKE 'wishlists%' AND op!='command_receiptsINSERT')::int AS extra,
 count(DISTINCT xid)::int AS transactions FROM wish_audit`;
    return row;
  };
}
