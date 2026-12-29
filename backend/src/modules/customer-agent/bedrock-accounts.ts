import type { PrismaClient } from '@prisma/client';
import { isDeepStrictEqual } from 'node:util';
import type { Approval } from './bedrock-mode';
import type { Accounts, Book } from './bedrock-budget';

// Provision a reviewed book separately. A missing pool must never mint a new balance.
export class PostgresAccounts implements Accounts {
  constructor(
    private db: PrismaClient,
    private pool: string,
    private approval?: Approval,
  ) {}
  async change<T>(fn: (b: Book, now: number) => T) {
    return this.db.$transaction(
      async (tx) => {
        const [row] = await tx.$queryRaw<
          { book: Book; approval?: Approval }[]
        >`SELECT book, to_jsonb(b)->'approval' AS approval FROM bedrock_budget b WHERE pool=${this.pool} FOR UPDATE`;
        if (!row || (this.approval && !isDeepStrictEqual(this.approval,row.approval))) throw Error('BEDROCK_UNVERIFIED');
        const [{ now }] = await tx.$queryRaw<{ now: Date }[]>`SELECT clock_timestamp() AS now`;
        const result = fn(row.book, now.getTime());
        const count =
          await tx.$executeRaw`UPDATE bedrock_budget SET book=${JSON.stringify(row.book)}::jsonb WHERE pool=${this.pool}`;
        if (count !== 1) throw Error('BEDROCK_UNVERIFIED');
        return result;
      },
      { maxWait: 250, timeout: 750 },
    );
  }
}
