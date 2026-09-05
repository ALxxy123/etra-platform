'use client';

import { useMutation } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import type { Role } from '@etra/constants';
import {
  loginRequest,
  logoutRequest,
  registerRequest,
} from '../lib/auth-api';
import { useAuthStore } from '../store/auth.store';

/** المسار الافتراضي لكل دور بعد الدخول */
const HOME_BY_ROLE: Record<Role, string> = {
  ADMIN: '/admin',
  MENTOR: '/mentor',
  AMBASSADOR: '/ambassador',
  STUDENT: '/student',
  FINANCE: '/finance',
};

export function useAuth() {
  const router = useRouter();
  const { user, accessToken, setSession, clearSession } = useAuthStore();

  const login = useMutation({
    mutationFn: loginRequest,
    onSuccess: (s) => {
      setSession(s.user, s.accessToken);
      router.push(HOME_BY_ROLE[s.user.role]);
    },
  });

  const register = useMutation({
    mutationFn: registerRequest,
    onSuccess: (s) => {
      setSession(s.user, s.accessToken);
      router.push(HOME_BY_ROLE[s.user.role]);
    },
  });

  const logout = useMutation({
    mutationFn: logoutRequest,
    onSuccess: () => {
      clearSession();
      router.push('/login');
    },
  });

  return {
    user,
    isAuthenticated: Boolean(accessToken),
    login,
    register,
    logout,
  };
}
