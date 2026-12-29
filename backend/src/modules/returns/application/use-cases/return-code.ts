import { randomInt } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import type { PrismaService } from '@infrastructure/database/prisma.service';

// A unique violation aborts the PostgreSQL transaction. Retry the whole unit
// only for the generated code, never for a business or idempotency constraint.
export async function withReturnCode<T>(
  db: PrismaService,
  prefix: 'RET' | 'RCP' | 'RCP-WH',
  write: (tx: Prisma.TransactionClient, code: string) => Promise<T>,
): Promise<T> {
  const day = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const field = prefix === 'RET' ? 'return_code' : 'receipt_code';
  for (let attempt = 1; ; attempt++) {
    const code = `${prefix}-${day}-${randomInt(1000, 10000)}`;
    try {
      return await db.$transaction((tx) => write(tx, code));
    } catch (error) {
      const e = error as { code?: string; meta?: { target?: unknown } };
      const target = e?.meta?.target;
      if (
        attempt >= 3 || e?.code !== 'P2002' ||
        !Array.isArray(target) || target.length !== 1 || target[0] !== field
      ) throw error;
    }
  }
}
