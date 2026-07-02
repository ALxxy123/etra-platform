import type {
  PaymentStatus,
  PaymentType,
  SubscriptionPlan,
  SubscriptionStatus,
} from '@etra/constants';
import type { Timestamps } from './common.types.js';

export interface Payment extends Timestamps {
  id: string;
  userId: string;
  type: PaymentType;
  status: PaymentStatus;
  amount: number;
  currency: string;
  moyasarPaymentId?: string | null;
  courseId?: string | null;
  subscriptionId?: string | null;
  ambassadorCode?: string | null;
  paidAt?: string | null;
}

export interface Subscription extends Timestamps {
  id: string;
  userId: string;
  plan: SubscriptionPlan;
  status: SubscriptionStatus;
  amount: number;
  currency: string;
  autoRenew: boolean;
  currentPeriodEnd?: string | null;
  ambassadorCode?: string | null;
}
