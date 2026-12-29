import type { AuthUser } from '../types/auth'

const ACCESS = 'glowup_access_token'
const REFRESH = 'glowup_refresh_token'
const USER = 'glowup_user'
export const SESSION_KEYS = [ACCESS, REFRESH, USER]

const SIGNED_OUT_EVENT = 'glowup:signed-out'

// Tài khoản mà tab này đang hiển thị; localStorage thì dùng chung cho mọi tab
let tabUserId: string | null = null

export const setTabUser = (id: string | null) => {
  tabUserId = id
}

export const accessToken = () => localStorage.getItem(ACCESS)
export const refreshToken = () => localStorage.getItem(REFRESH)

function tokenUserId(token: string): string | null {
  try {
    return JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).userId ?? null
  } catch {
    return null
  }
}

// Token đang lưu là của người khác với người tab này hiển thị
export function belongsToOther(token: string | null) {
  return Boolean(tabUserId && token && tokenUserId(token) !== tabUserId)
}

export function readSession(): AuthUser | null {
  const token = accessToken()
  const raw = localStorage.getItem(USER)
  if (!token || !raw) return null
  try {
    const user = JSON.parse(raw) as AuthUser
    // Tab khác đang ghi dở ba khóa: chờ khóa sau cùng rồi đọc lại
    return tokenUserId(token) === user.id ? user : null
  } catch {
    return null
  }
}

export function saveSession(tokens: { accessToken: string; refreshToken: string }, user?: AuthUser) {
  if (user) localStorage.setItem(USER, JSON.stringify(user))
  localStorage.setItem(REFRESH, tokens.refreshToken)
  localStorage.setItem(ACCESS, tokens.accessToken)
}

export function clearSession() {
  SESSION_KEYS.forEach((key) => localStorage.removeItem(key))
}

export const hasStoredSession = () => Boolean(accessToken() || refreshToken())

export const announceSignedOut = () => window.dispatchEvent(new Event(SIGNED_OUT_EVENT))

export function onSessionChange(listener: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || SESSION_KEYS.includes(event.key)) listener()
  }
  window.addEventListener('storage', onStorage)
  window.addEventListener(SIGNED_OUT_EVENT, listener)
  window.addEventListener('focus', listener)
  window.addEventListener('pageshow', listener)
  return () => {
    window.removeEventListener('storage', onStorage)
    window.removeEventListener(SIGNED_OUT_EVENT, listener)
    window.removeEventListener('focus', listener)
    window.removeEventListener('pageshow', listener)
  }
}
