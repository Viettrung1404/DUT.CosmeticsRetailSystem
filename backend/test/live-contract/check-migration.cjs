const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { createHash, randomBytes } = require('node:crypto');
const { writeFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { PrismaClient } = require('@prisma/client');
const { backend, compose, databaseUrl, output, schema, serverEnv, settings, withDatabase, workspace } =
  require('./environment.cjs');

const migrationName = '20261130120000_add_product_video_url';

async function inspect(db, namespace) {
  const rows = await db.$queryRaw`SELECT data_type AS type, is_nullable AS nullable
    FROM information_schema.columns
    WHERE table_schema = ${namespace} AND table_name = 'products' AND column_name = 'video_url'`;
  assert.deepEqual(rows, [{ type: 'text', nullable: 'YES' }]);
  const [history] = await db.$queryRaw`SELECT count(*)::int AS count,
    count(*) FILTER (WHERE migration_name = ${migrationName})::int AS target
    FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`;
  assert.equal(history.target, 1);
  return { migrationCount: history.count, column: rows[0] };
}

async function main() {
  await withDatabase(async (existing, identity) => {
    const retained = await inspect(existing, schema);
    const products = await existing.product.count();
    assert.ok(products > 0, 'The existing fixture must remain populated.');
    const cleanName = `glowup_readiness_gateb_${randomBytes(6).toString('hex')}`;
    const cleanUrl = new URL(databaseUrl);
    cleanUrl.pathname = `/${cleanName}`;
    const env = { ...serverEnv(settings()), DATABASE_URL: cleanUrl.toString() };
    compose(['exec', '-T', 'postgres', 'createdb', '-U', identity.role, '-T', 'template0', cleanName]);
    const db = new PrismaClient({ datasourceUrl: env.DATABASE_URL });
    try {
      const [observed] = await db.$queryRaw`SELECT current_database() AS db, current_user AS role,
        (SELECT system_identifier::text FROM pg_control_system()) AS "serverId"`;
      const fingerprint = createHash('sha256').update(observed.serverId).digest('hex').slice(0, 16);
      assert.equal(fingerprint, identity.clusterFingerprint);
      assert.equal(observed.db, cleanName);
      assert.equal(observed.role, identity.role);
      const [before] = await db.$queryRaw`SELECT count(*)::int AS tables FROM information_schema.tables
        WHERE table_schema = ${schema}`;
      assert.equal(before.tables, 0);
      const run = spawnSync(process.execPath, [resolve(backend, 'node_modules/prisma/build/index.js'),
        'migrate', 'deploy', '--schema', resolve(backend, 'prisma/schema.prisma')],
      { cwd: workspace, env, stdio: 'inherit', windowsHide: true, timeout: 120000 });
      if (run.error || run.status !== 0) throw new Error('Clean Prisma migration failed.');
      const clean = await inspect(db, schema);
      assert.equal(clean.migrationCount, retained.migrationCount);
      const seededProducts = await db.product.findMany({ select: { videoUrl: true }, take: 1 });
      assert.deepEqual(seededProducts, []);
      const report = { migrationName, identity, retained: { ...retained, products },
        clean: { ...clean, database: cleanName, schema, tablesBefore: before.tables } };
      writeFileSync(resolve(output, 'gate-b-migration.json'), JSON.stringify(report, null, 2) + '\n');
      console.log(JSON.stringify(report));
    } finally {
      await db.$disconnect();
    }
  });
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
