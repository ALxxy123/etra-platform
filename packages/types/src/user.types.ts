import type {
  Permission,
  Role,
  UserStatus,
  CommissionStatus,
} from '@etra/constants';
import type { Timestamps } from './common.types.js';

export interface User extends Timestamps {
  id: string;
  email: string;
  fullName: string;
  phone?: string | null;
  avatarUrl?: string | null;
  bio?: string | null;
  role: Role;
  status: UserStatus;
  emailVerifiedAt?: string | null;
  lastLoginAt?: string | null;
}

export interface AuthTokens {
  accessToken: string;
  /** refresh token يُرسل عبر httpOnly cookie فقط */
  expiresIn: number;
}

export interface AuthUser {
  id: string;
  email: string;
  role: Role;
  fullName: string;
  permissions?: Permission[];
}

export interface MentorProfile extends Timestamps {
  id: string;
  userId: string;
  title?: string | null;
  specialization?: string | null;
  expertise: string[];
  hiredAt?: string | null;
}

export interface AmbassadorProfile extends Timestamps {
  id: string;
  userId: string;
  code: string;
  commissionPerSubscription: number;
  totalEarnings: number;
  isActive: boolean;
}

export interface Referral extends Timestamps {
  id: string;
  ambassadorId: string;
  subscriptionId: string;
  referredUserId?: string | null;
  commissionAmount: number;
  status: CommissionStatus;
  paidAt?: string | null;
}
