import { AsyncLocalStorage } from 'node:async_hooks';
import { Logger } from '@nestjs/common';
import type { RequestHandler } from 'express';
import { RolloutHealth } from './rollout';

export type SearchTrace = {
  session?: string;
  mode: 'legacy' | 'serve' | 'shadow';
  empty?: boolean;
  fallback: Set<string>;
};
export const trace = new AsyncLocalStorage<SearchTrace>();
export const apiHealth = new RolloutHealth();
const log = new Logger('SearchMetrics');
const counters = new Map<string, number>();
const times = new Map<string, number[]>();
export function count(key: string, n = 1) {
  counters.set(key, (counters.get(key) ?? 0) + n);
}
export function fallback(reason: string) {
  const reasons = trace.getStore()?.fallback;
  if (!reasons?.has(reason)) count('fallback_' + reason);
  reasons?.add(reason);
}
export function timing(key: string, start: number) {
  let values = times.get(key);
  if (!values) times.set(key, (values = []));
  values.push(Math.max(0, performance.now() - start));
  if (values.length > 10000) values.splice(0, 1000);
}
export async function measure<T>(key: string, fn: () => Promise<T>) {
  const start = performance.now();
  try {
    return await fn();
  } finally {
    timing(key, start);
  }
}
export function snapshot() {
  const latencies = Object.fromEntries(
    [...times].map(([name, values]) => {
      const sorted = values.slice().sort((a, b) => a - b);
      const p = (q: number) => +sorted[Math.ceil(q * sorted.length) - 1].toFixed(2);
      return [name, { samples: sorted.length, p50: p(0.5), p95: p(0.95), p99: p(0.99) }];
    }),
  );
  const rate = (key: string, total = 'requests') =>
    (counters.get(key) ?? 0) / (counters.get(total) || 1);
  const fallbackRates = Object.fromEntries(
    [...counters.keys()]
      .filter((key) => key.startsWith('fallback_'))
      .map((key) => [key, rate(key)]),
  );
  return {
    counts: Object.fromEntries(counters),
    ms: latencies,
    fallbackRates,
    cacheHitRate: rate('hits', 'lookups'),
    emptyRate: rate('empty'),
    http429Rate: rate('http429'),
    http5xxRate: rate('http5xx'),
    fallbackRate: rate('degraded'),
    disabled: apiHealth.disabled,
  };
}
export function drain() {
  const data = snapshot();
  counters.clear();
  times.clear();
  return data;
}
export function searchMonitor(): RequestHandler {
  const timer = setInterval(() => {
    if (counters.size)
      log.log({ event: 'search_window', utc: new Date().toISOString(), ...snapshot() });
    counters.clear();
    times.clear();
  }, 300000);
  timer.unref();
  return (req, res, next) => {
    if (req.method !== 'GET' || req.headers['x-search-preview'] === '1') return next();
    const start = performance.now();
    const id = req.headers['x-session-id'];
    const state: SearchTrace = {
      mode: 'legacy',
      session: typeof id === 'string' && /^[a-z0-9_-]{16,128}$/i.test(id) ? id : undefined,
      fallback: new Set(),
    };
    res.once('finish', () => {
      const failed = res.statusCode >= 500;
      count('requests');
      count(state.mode);
      if (failed) count('http5xx');
      if (res.statusCode === 429) count('http429');
      if (state.empty) count('empty');
      if (state.fallback.size) count('degraded');
      timing('api', start);
      timing('api_' + state.mode, start);
      if (state.mode === 'serve') apiHealth.record(performance.now() - start, failed);
    });
    trace.run(state, next);
  };
}
