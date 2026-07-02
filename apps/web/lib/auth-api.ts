import type { AuthUser } from '@etra/types';
import type { LoginInput, RegisterInput } from '@etra/validators';
import { api, setAccessToken } from './api';

export interface SessionResponse {
  user: AuthUser;
  accessToken: string;
}

function unwrap<T>(payload: { data: T }): T {
  return payload.data;
}

export async function registerRequest(
  input: RegisterInput,
): Promise<SessionResponse> {
  const { data } = await api.post('/auth/register', input);
  return unwrap<SessionResponse>(data);
}

export async function loginRequest(
  input: LoginInput,
): Promise<SessionResponse> {
  const { data } = await api.post('/auth/login', input);
  return unwrap<SessionResponse>(data);
}

export async function logoutRequest(): Promise<void> {
  await api.post('/auth/logout');
  setAccessToken(null);
}

/** يستعيد الجلسة من الـ refresh cookie عند تحميل الصفحة */
export async function refreshSession(): Promise<SessionResponse | null> {
  try {
    const { data } = await api.post('/auth/refresh');
    return unwrap<SessionResponse>(data);
  } catch {
    return null;
  }
}
