import { create } from 'zustand';
import type { AuthUser } from '@etra/types';
import { setAccessToken } from '../lib/api';

interface AuthState {
  user: AuthUser | null;
  accessToken: string | null;
  setSession: (user: AuthUser, accessToken: string) => void;
  clearSession: () => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  accessToken: null,
  setSession: (user, accessToken) => {
    setAccessToken(accessToken);
    set({ user, accessToken });
  },
  clearSession: () => {
    setAccessToken(null);
    set({ user: null, accessToken: null });
  },
}));
