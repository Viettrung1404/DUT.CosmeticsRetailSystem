import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type PropsWithChildren,
} from 'react'
import { loginRequest, logoutRequest } from '../api/authApi'
import SessionChanged from '../components/common/SessionChanged'
import {
  clearSession,
  hasStoredSession,
  onSessionChange,
  readSession,
  refreshToken,
  saveSession,
  setTabUser,
} from '../lib/session'
import type { AuthUser, LoginPayload } from '../types/auth'

interface AuthContextValue {
  user: AuthUser | null
  isAuthenticated: boolean
  notice: string
  login: (payload: LoginPayload) => Promise<void>
  logout: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined)

function readInitialUser() {
  const user = readSession()
  setTabUser(user?.id ?? null)
  return user
}

export function AuthProvider({ children }: PropsWithChildren) {
  const [user, setUser] = useState<AuthUser | null>(readInitialUser)
  const [otherUser, setOtherUser] = useState<AuthUser | null>(null)
  const [notice, setNotice] = useState('')

  const show = useCallback((next: AuthUser | null) => {
    setTabUser(next?.id ?? null)
    setUser(next)
    setOtherUser(null)
  }, [])

  useEffect(
    () =>
      onSessionChange(() => {
        const stored = readSession()
        if (!stored) {
          if (hasStoredSession() || !user) return
          setNotice('Phiên đăng nhập đã kết thúc. Vui lòng đăng nhập lại.')
          show(null)
        } else if (!user) {
          show(stored)
        } else {
          setOtherUser(stored.id === user.id ? null : stored)
        }
      }),
    [user, show],
  )

  const login = useCallback(
    async (payload: LoginPayload) => {
      const result = await loginRequest(payload)
      saveSession(result, result.user)
      setNotice('')
      show(result.user)
    },
    [show],
  )

  const logout = useCallback(async () => {
    const token = refreshToken()
    clearSession()
    setNotice('')
    show(null)
    // Máy chủ không trả lời thì trên máy này vẫn đã đăng xuất
    if (token) await logoutRequest(token).catch(() => undefined)
  }, [show])

  const value = useMemo<AuthContextValue>(
    () => ({ user, isAuthenticated: Boolean(user), notice, login, logout }),
    [user, notice, login, logout],
  )

  return (
    <AuthContext.Provider value={value}>
      {user && otherUser ? (
        <SessionChanged previous={user} current={otherUser} onLogout={logout} />
      ) : (
        children
      )}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth must be used inside AuthProvider')
  }
  return context
}
