import { invalidateAgent } from '../agent/session';
import { create } from 'zustand';
import * as SecureStore from '../utils/secureStore';
import apiClient from '../api/apiClient';
import { getMobileBehaviorTracker } from '../services/behaviorTracker';

export interface User {
  id?: string;
  email: string;
  full_name?: string;
  fullName?: string;
  phone?: string;
  avatarUrl?: string;
  roleName?: string;
  role?: string;
  roleId?: number;
  storeId?: string;
  dataScope?: string;
}

export interface AuthState {
  user: User | null;
  token: string | null;
  refreshToken: string | null;
  isLoading: boolean;
  setAuth: (user: User, token: string, refreshToken?: string) => Promise<void>;
  login: (email: string, pass: string) => Promise<void>;
  register: (payload: { email: string; password: string; fullName: string; phone?: string }) => Promise<void>;
  logout: () => Promise<void>;
  checkAuth: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  token: null,
  refreshToken: null,
  isLoading: true,

  setAuth: async (user, token, refreshToken) => {
    await SecureStore.setItemAsync('userToken', token);
    if (refreshToken) {
      await SecureStore.setItemAsync('userRefreshToken', refreshToken);
    }
    set({ user, token, refreshToken: refreshToken || null });
  },

  login: async (email, password) => {
    let anonymousId: string | undefined;
    try {
      anonymousId = await getMobileBehaviorTracker().getAnonymousId();
    } catch {
      // ignore tracker error during login
    }
    const res = await apiClient.post('/auth/login', {
      email,
      password,
      ...(anonymousId ? { anonymousId } : {}),
    });
    // Bóc tách envelope NestJS: res.data.data hoặc res.data
    const payload = res?.data?.data || res?.data || {};
    const accessToken = payload.accessToken || payload.access_token || '';
    const refreshToken = payload.refreshToken || payload.refresh_token || '';
    const user = payload.user || { email, full_name: email.split('@')[0] };

    if (accessToken) {
      await SecureStore.setItemAsync('userToken', accessToken);
    }
    if (refreshToken) {
      await SecureStore.setItemAsync('userRefreshToken', refreshToken);
    }

    set({ user, token: accessToken, refreshToken, isLoading: false });
  },

  register: async (payload) => {
    let anonymousId: string | undefined;
    try {
      anonymousId = await getMobileBehaviorTracker().getAnonymousId();
    } catch {
      // ignore tracker error during register
    }
    const res = await apiClient.post('/auth/register', {
      ...payload,
      ...(anonymousId ? { anonymousId } : {}),
    });
    const data = res?.data?.data || res?.data || {};
    const accessToken = data.accessToken || data.access_token;
    const refreshToken = data.refreshToken || data.refresh_token;
    const user = data.user || { email: payload.email, full_name: payload.fullName };

    if (accessToken) {
      await SecureStore.setItemAsync('userToken', accessToken);
      if (refreshToken) {
        await SecureStore.setItemAsync('userRefreshToken', refreshToken);
      }
      set({ user, token: accessToken, refreshToken, isLoading: false });
    }
  },

  logout: async () => {
    invalidateAgent();
    try {
      const refreshToken = await SecureStore.getItemAsync('userRefreshToken');
      if (refreshToken && apiClient?.post) {
        try {
          await apiClient.post('/auth/logout', { refreshToken });
        } catch {
          // Bỏ qua lỗi mạng khi logout
        }
      }
    } finally {
      await SecureStore.deleteItemAsync('userToken');
      await SecureStore.deleteItemAsync('userRefreshToken');
      await getMobileBehaviorTracker().resetAnonymousIdOnLogout().catch(() => {});
      set({ user: null, token: null, refreshToken: null, isLoading: false });
    }
  },

  checkAuth: async () => {
    try {
      const token = await SecureStore.getItemAsync('userToken');
      const refreshToken = await SecureStore.getItemAsync('userRefreshToken');
      if (token) {
        let user = null;
        try {
          const authMeRes = await apiClient.get('/auth/me');
          user = authMeRes?.data?.data || authMeRes?.data || null;
        } catch {
          const res = await apiClient.get('/users/me');
          user = res?.data?.data || res?.data || null;
        }
        set({ user, token, refreshToken, isLoading: false });
      } else {
        set({ user: null, token: null, refreshToken: null, isLoading: false });
      }
    } catch {
      await SecureStore.deleteItemAsync('userToken');
      await SecureStore.deleteItemAsync('userRefreshToken');
      set({ user: null, token: null, refreshToken: null, isLoading: false });
    }
  },
}));
