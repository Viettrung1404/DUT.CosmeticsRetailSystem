import { VersionedPublicCacheService } from '@core/cache/versioned-public-cache.service';
import { ContentService } from '@modules/customer-experience/application/content.service';
import { CmsPolicies, documents, policySlugs } from '@modules/customer-agent/policy-source';
import type { PrismaService } from '@infrastructure/database/prisma.service';
import type { lab } from './agent-lab';
import { PolicySearch } from '@modules/customer-agent/policy';
import type { Passage, PolicySource } from '@modules/customer-agent/policy-source';

export function cmsLab(env: Awaited<ReturnType<typeof lab>>) {
  const db = env.db;
  const versions = new Set<string>();
  const cache = new Map<string, unknown>();
  function createContent() {
    const service = new VersionedPublicCacheService(db as PrismaService, {
      async get<T>(k: string) {
        return (cache.get(k) as T) ?? null;
      },
      async set(k, v) {
        cache.set(k, v);
      },
      async reset() {
        cache.clear();
      },
      async del(k) {
        cache.delete(k);
      },
    });
    return new ContentService(db as PrismaService, service);
  }
  let content = createContent();
  let projection = new CmsPolicies(content, versions);
  const source: PolicySource = {
    read: () => projection.read(),
    visible: (document) => projection.visible(document),
  };
  async function allow(ids: string[]) {
    const snapshot = await content.policySnapshot(policySlugs);
    for (const d of documents({
      pages: snapshot.pages.filter((p) => ids.includes(p.id)),
      faqs: snapshot.faqs.filter((f) => ids.includes(f.id)),
    }))
      versions.add(d.version);
  }
  const returns = (days: number) =>
    '<h2>Điều kiện đổi trả</h2><p>Gửi yêu cầu đổi hàng chưa mở niêm phong trong ' +
    days +
    ' ngày kể từ khi nhận, kèm hóa đơn.</p>';
  async function seed() {
    cache.clear();
    versions.clear();
    // The cache keeps its generation for five seconds independently of the Map.
    // Start each scenario with a fresh generation, but keep it across edits.
    content = createContent();
    projection = new CmsPolicies(content, versions);
    await db.faq.deleteMany({});
    await db.page.deleteMany({});
    const page = await db.page.create({
      data: {
        title: 'Chính sách đổi trả',
        slug: policySlugs[0],
        isPublished: true,
        content: returns(7),
      },
    });
    await db.page.create({ data: { title: 'Nháp', slug: policySlugs[2], content: 'Bản nháp' } });
    await db.page.create({
      data: {
        title: 'Khác',
        slug: 'ngoai-danh-sach',
        isPublished: true,
        content: 'Không cho phép',
      },
    });
    const faq = await db.faq.create({
      data: {
        question: 'Điểm thành viên',
        answer:
          'Mỗi 10.000 đồng mua hàng hợp lệ được một điểm. Điểm hết hạn sau 12 tháng từ ngày tích.',
      },
    });
    await db.faq.create({ data: { question: 'Tắt', answer: 'Đã ẩn', isActive: false } });
    await allow([page.id, faq.id]);
    return { page, faq };
  }
  async function changeDays(days: number) {
    const p = await db.page.update({
      where: { slug: policySlugs[0] },
      data: { content: returns(days) },
    });
    await allow([p.id]);
  }
  return {
    get content() {
      return content;
    },
    source,
    seed,
    allow,
    cache,
    versions,
    returns,
    changeDays,
  };
}

type Stage = 'rank' | 'explain' | 'delivery';
export class LabPolicy extends PolicySearch {
  count = { search: 0, explain: 0, verify: 0 };
  private barrier?: { stage: Stage; wait: () => Promise<void> };
  hold(stage: Stage) {
    let enter!: () => void, release!: () => void;
    const entered = new Promise<void>((resolve) => (enter = resolve));
    const pending = new Promise<void>((resolve) => (release = resolve));
    this.barrier = {
      stage,
      wait: () => {
        enter();
        return pending;
      },
    };
    return {
      entered,
      release: () => {
        this.barrier = undefined;
        release();
      },
    };
  }
  set mode(mode: 'off' | 'echo' | 'invalid' | 'tool') {
    this.explain =
      mode === 'off'
        ? undefined
        : async (input) => {
            this.count.explain++;
            if (this.barrier?.stage === 'explain') await this.barrier.wait();
            if (mode === 'tool') return { toolUse: 'open_cart' };
            if (mode === 'invalid')
              return [...input.evidence, { ...input.evidence[0], sourceId: 'outside' }];
            return input.evidence;
          };
  }
  override async retrieve(question: string) {
    this.count.search++;
    const results = await super.retrieve(question);
    if (this.barrier?.stage === 'rank') await this.barrier.wait();
    return results;
  }
  override async current(mark: string, citations: Passage[]) {
    this.count.verify++;
    if (this.barrier?.stage === 'delivery' && this.count.explain > 0) await this.barrier.wait();
    return super.current(mark, citations);
  }
  reset() {
    this.enabled = true;
    this.mode = 'off';
    this.count = { search: 0, explain: 0, verify: 0 };
  }
}
