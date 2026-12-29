import { PrismaClient } from '@prisma/client';
import { randomBytes } from 'node:crypto';
export function target(schema = 'agent_' + randomBytes(16).toString('hex')) {
  const pass = process.env.P08_LOCAL_PASS;
  if (
    process.env.NODE_ENV !== 'test' ||
    process.env.DATABASE_URL ||
    !pass ||
    !/^[a-f0-9]{32}$/.test(pass) ||
    !/^agent_[a-f0-9]{32}$/.test(schema)
  )
    throw Error('Isolated PostgreSQL required');
  const url =
    'postgresql://postgres:' +
    pass +
    '@127.0.0.1:55434/glowup_readiness_test?sslmode=disable&connection_limit=1&schema=' +
    schema;
  return { schema, url, db: new PrismaClient({ datasourceUrl: url }) };
}
export async function verify(db: PrismaClient, schema: string, init = false) {
  const [row] = await db.$queryRaw<
    any[]
  >`SELECT current_database() AS name, inet_server_port() AS port,inet_server_addr()::text AS host,pg_backend_pid() AS pid`;
  if (
    row.name !== 'glowup_readiness_test' ||
    (row.host !== '127.0.0.1/32' && row.host !== '127.0.0.1') ||
    row.port !== 55434 ||
    !/^agent_[a-f0-9]{32}$/.test(schema)
  )
    throw Error('Wrong database');
  if (init) await db.$executeRawUnsafe('CREATE SCHEMA ' + schema);
  const [s] = await db.$queryRaw<any[]>`SELECT current_schema() AS name`;
  if (s.name !== schema) throw Error('Wrong schema');
  return row.pid as number;
}
