import axios, { AxiosError, type InternalAxiosRequestConfig } from 'axios'
import { refreshTokenRequest } from './authApi'
import {
  accessToken,
  announceSignedOut,
  belongsToOther,
  clearSession,
  refreshToken,
  saveSession,
} from '../lib/session'

const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:3000/api/v1'

export const axiosClient = axios.create({
  baseURL: API_BASE_URL,
  headers: { 'Content-Type': 'application/json' },
})

type RetriableConfig = InternalAxiosRequestConfig & { _retry?: boolean }

axiosClient.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  const token = accessToken()
  // Không gửi yêu cầu của màn hình người này bằng phiên của người khác
  if (belongsToOther(token)) {
    announceSignedOut()
    throw new AxiosError('Tài khoản đã đổi ở tab khác', 'ERR_SESSION_CHANGED', config)
  }
  if (token) config.headers.Authorization = `Bearer ${token}`
  return config
})

let refreshing: Promise<string | null> | null = null

async function renewToken(rejected: string | null): Promise<string | null> {
  const current = accessToken()
  // Tab khác vừa làm mới xong thì dùng luôn, vì mỗi refresh token chỉ đổi được một lần
  if (current && current !== rejected) return current

  const used = refreshToken()
  if (!used) {
    clearSession()
    return null
  }
  try {
    const tokens = await refreshTokenRequest(used)
    // Trong lúc chờ, tab khác đã đăng xuất hoặc đổi tài khoản: không ghi đè
    if (refreshToken() !== used) return accessToken()
    saveSession(tokens)
    return tokens.accessToken
  } catch (error) {
    if (refreshToken() !== used) return accessToken()
    // Mất mạng hoặc máy chủ lỗi thì giữ phiên, chỉ bỏ khi máy chủ từ chối
    if (!axios.isAxiosError(error) || !error.response || error.response.status >= 500 || error.response.status === 429) throw error
    clearSession()
    return null
  }
}

function renewOnce(rejected: string | null) {
  refreshing ??= (
    navigator.locks
      ? navigator.locks.request('glowup_refresh', () => renewToken(rejected))
      : renewToken(rejected)
  ).finally(() => {
    refreshing = null
  }) as Promise<string | null>
  return refreshing
}

axiosClient.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const originalRequest = error.config as RetriableConfig | undefined

    if (error.response?.status !== 401 || !originalRequest || originalRequest._retry) {
      return Promise.reject(error)
    }
    originalRequest._retry = true

    const sent = String(originalRequest.headers.Authorization ?? '').replace('Bearer ', '') || null
    const token = await renewOnce(sent)
    if (!token) {
      announceSignedOut()
      return Promise.reject(error)
    }
    return axiosClient(originalRequest)
  },
)
