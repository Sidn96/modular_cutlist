import { create } from 'zustand';
import type { Me } from '@panelura/contracts';
import { api, ApiError } from '../lib/api';

interface SessionState {
  me: Me | null;
  status: 'loading' | 'ready';
  load(): Promise<void>;
  logout(): Promise<void>;
}

export const useSession = create<SessionState>((set) => ({
  me: null,
  status: 'loading',
  async load() {
    try {
      set({ me: await api<Me>('/v1/me'), status: 'ready' });
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) set({ me: null, status: 'ready' });
      else throw e;
    }
  },
  async logout() {
    await api('/v1/auth/logout', { method: 'POST' });
    set({ me: null });
  },
}));
