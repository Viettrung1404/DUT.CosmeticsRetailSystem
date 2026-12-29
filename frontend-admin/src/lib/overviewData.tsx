import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore, type PropsWithChildren } from 'react'
import { apiGet, errorText } from '../api/sprint5Api'

interface Entry {
  url: string
  params?: object
  priority: number
  status: 'waiting' | 'running' | 'done' | 'error'
  data?: unknown
  error?: string
  forbidden?: boolean
}

const MAX_PARALLEL = 4

// Kho dữ liệu của một trang: gọi trùng thì dùng chung, khối ưu tiên thấp (số nhỏ) được tải trước
class PageStore {
  private entries = new Map<string, Entry>()
  private listeners = new Set<() => void>()
  private running = 0
  private scheduled = false
  version = 0

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  getVersion = () => this.version
  get = (key: string) => this.entries.get(key)

  ensure(key: string, url: string, params: object | undefined, priority: number) {
    const existing = this.entries.get(key)
    if (existing) {
      existing.priority = Math.min(existing.priority, priority)
      return
    }
    this.entries.set(key, { url, params, priority, status: 'waiting' })
    this.schedule()
  }

  reload(keys?: string[]) {
    this.entries.forEach((entry, key) => {
      if ((!keys || keys.includes(key)) && entry.status !== 'running') this.entries.set(key, { ...entry, status: 'waiting', error: undefined })
    })
    this.emit()
    this.schedule()
  }

  dropWaiting() {
    this.entries.forEach((entry, key) => entry.status === 'waiting' && this.entries.delete(key))
  }

  private emit() {
    this.version += 1
    this.listeners.forEach((l) => l())
  }

  private schedule() {
    if (this.scheduled) return
    this.scheduled = true
    window.setTimeout(() => {
      this.scheduled = false
      this.pump()
    }, 0)
  }

  private pump() {
    while (this.running < MAX_PARALLEL) {
      const next = [...this.entries.entries()].filter(([, e]) => e.status === 'waiting').sort((a, b) => a[1].priority - b[1].priority)[0]
      if (!next) return
      const [key, entry] = next
      const active: Entry = { ...entry, status: 'running' }
      this.entries.set(key, active)
      this.running += 1
      apiGet(entry.url, entry.params)
        .then((data) => this.entries.set(key, { ...active, status: 'done', data, error: undefined }))
        .catch((e) =>
          this.entries.set(key, {
            ...active,
            status: 'error',
            error: errorText(e),
            forbidden: (e as { response?: { status?: number } }).response?.status === 403,
          }),
        )
        .finally(() => {
          this.running -= 1
          this.emit()
          this.pump()
        })
    }
  }
}

const StoreContext = createContext<PageStore | null>(null)

export function OverviewDataProvider({ children }: PropsWithChildren) {
  const [store] = useState(() => new PageStore())
  useEffect(() => () => store.dropWaiting(), [store])
  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>
}

function usePageStore() {
  const store = useContext(StoreContext)
  if (!store) throw new Error('Thiếu OverviewDataProvider')
  useSyncExternalStore(store.subscribe, store.getVersion)
  return store
}

export interface Loaded<T> {
  data?: T
  loading: boolean
  error?: string
  forbidden?: boolean
  reload: () => void
}
export interface Request {
  url: string
  params?: object
}

export function useOverviewList<T>(requests: Request[], priority = 5): { data: (T | undefined)[] } & Omit<Loaded<T>, 'data'> {
  const store = usePageStore()
  const signature = JSON.stringify(requests)
  const list = useMemo(() => (JSON.parse(signature) as Request[]).map((r) => ({ ...r, key: `${r.url}?${JSON.stringify(r.params ?? {})}` })), [signature])
  useEffect(() => {
    list.forEach((r) => store.ensure(r.key, r.url, r.params, priority))
  }, [store, list, priority])
  const reload = useCallback(() => store.reload(list.map((r) => r.key)), [store, list])
  const entries = list.map((r) => store.get(r.key))
  const failed = entries.find((e) => e?.status === 'error')
  return {
    data: entries.map((e) => e?.data as T | undefined),
    loading: list.length > 0 && entries.some((e) => !e || e.status === 'waiting' || e.status === 'running'),
    error: failed?.error,
    forbidden: failed?.forbidden,
    reload,
  }
}

// url = null: thiếu quyền hoặc chưa đủ điều kiện nên không gọi
export function useOverviewData<T>(url: string | null, params?: object, priority = 5): Loaded<T> {
  const { data, ...rest } = useOverviewList<T>(url ? [{ url, params }] : [], priority)
  return { data: data[0], ...rest }
}

export function useReloadAll() {
  const store = usePageStore()
  return useCallback(() => store.reload(), [store])
}
