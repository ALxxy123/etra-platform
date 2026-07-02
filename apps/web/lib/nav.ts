import type { Role } from '@etra/constants';

export interface NavItem {
  to: string;
  label: string;
  icon: string;
}

export const STUDENT_NAV: NavItem[] = [
  { to: '/student', label: 'الرئيسية', icon: '🏠' },
  { to: '/student/courses', label: 'تصفّح الدورات', icon: '🔍' },
  { to: '/student/my-courses', label: 'دوراتي', icon: '📚' },
  { to: '/student/certificates', label: 'الشهادات', icon: '🎓' },
  { to: '/student/notifications', label: 'الإشعارات', icon: '🔔' },
  { to: '/student/profile', label: 'الملف الشخصي', icon: '👤' },
];

export const MENTOR_NAV: NavItem[] = [
  { to: '/mentor', label: 'الرئيسية', icon: '🏠' },
  { to: '/mentor/students', label: 'طلابي', icon: '👥' },
  { to: '/mentor/assignments', label: 'الواجبات', icon: '📋' },
  { to: '/mentor/profile', label: 'الملف الشخصي', icon: '👤' },
];

export const AMBASSADOR_NAV: NavItem[] = [
  { to: '/ambassador', label: 'الرئيسية', icon: '🏠' },
  { to: '/ambassador/referrals', label: 'الإحالات', icon: '🔗' },
  { to: '/ambassador/earnings', label: 'الأرباح', icon: '💰' },
  { to: '/ambassador/profile', label: 'الملف الشخصي', icon: '👤' },
];

export const ADMIN_NAV: NavItem[] = [
  { to: '/admin', label: 'الرئيسية', icon: '🏠' },
  { to: '/admin/users', label: 'المستخدمون', icon: '👥' },
  { to: '/admin/courses', label: 'الدورات', icon: '📚' },
  { to: '/admin/payments', label: 'المدفوعات', icon: '💳' },
  { to: '/admin/blog', label: 'المدونة', icon: '📝' },
];

export const NAV_BY_ROLE: Record<Role, NavItem[]> = {
  STUDENT: STUDENT_NAV,
  MENTOR: MENTOR_NAV,
  AMBASSADOR: AMBASSADOR_NAV,
  ADMIN: ADMIN_NAV,
};
