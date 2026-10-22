import axios, {
  AxiosError,
  type AxiosInstance,
  type InternalAxiosRequestConfig,
} from 'axios';

const API_URL =
  process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api';

/** Axios instance مع interceptors لإدارة التوكن وauto-refresh */
export const api: AxiosInstance = axios.create({
  baseURL: API_URL,
  withCredentials: true, // لإرسال refresh cookie
  timeout: 20_000,
});

let accessToken: string | null = null;
export function setAccessToken(token: string | null): void {
  accessToken = token;
}

api.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  if (accessToken) {
    config.headers.set('Authorization', `Bearer ${accessToken}`);
  }
  return config;
});

let isRefreshing = false;
let pendingQueue: Array<(token: string | null) => void> = [];

function flushQueue(token: string | null): void {
  pendingQueue.forEach((cb) => cb(token));
  pendingQueue = [];
}

api.interceptors.response.use(
  (res) => res,
  async (error: AxiosError) => {
    const original = error.config as
      | (InternalAxiosRequestConfig & { _retry?: boolean })
      | undefined;

    // فشل التجديد نفسه لا يُعالَج بتجديد آخر — وإلا دارت حلقة لا تنتهي
    const isRefreshCall = original?.url?.includes('/auth/refresh') ?? false;

    if (
      error.response?.status === 401 &&
      original &&
      !original._retry &&
      !isRefreshCall
    ) {
      original._retry = true;

      if (isRefreshing) {
        return new Promise((resolve, reject) => {
          pendingQueue.push((token) => {
            if (token) {
              original.headers.set('Authorization', `Bearer ${token}`);
              resolve(api(original));
            } else {
              reject(error);
            }
          });
        });
      }

      isRefreshing = true;
      const hadSession = accessToken !== null;
      try {
        const { data } = await axios.post<{ data: { accessToken: string } }>(
          `${API_URL}/auth/refresh`,
          {},
          { withCredentials: true },
        );
        const newToken = data.data.accessToken;
        setAccessToken(newToken);
        flushQueue(newToken);
        original.headers.set('Authorization', `Bearer ${newToken}`);
        return api(original);
      } catch (refreshErr) {
        flushQueue(null);
        setAccessToken(null);
        // نعيد التوجيه فقط لمن كانت لديه جلسة فعلاً وانتهت. الزائر المجهول
        // ليس لديه ما يُجدَّد، وإعادة توجيهه تُعيد تحميل الصفحة فتتكرر المحاولة.
        if (
          typeof window !== 'undefined' &&
          hadSession &&
          !window.location.pathname.startsWith('/login')
        ) {
          // تحميل كامل مقصود: يمسح حالة الذاكرة (الرمز وذاكرة الاستعلامات) لجلسة انتهت.
          // eslint-disable-next-line @next/next/no-location-assign-relative-destination
          window.location.href = '/login';
        }
        return Promise.reject(refreshErr);
      } finally {
        isRefreshing = false;
      }
    }

    return Promise.reject(error);
  },
);
