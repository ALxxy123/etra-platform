import { api } from './api';

function unwrap<T>(payload: { data: T }): T {
  return payload.data;
}

export interface EnrollmentDto {
  id: string;
  courseId: string;
  progressPercent: number;
  status: string;
  course: { title: string; thumbnailUrl?: string | null };
}

export async function fetchMyCourses(): Promise<EnrollmentDto[]> {
  const { data } = await api.get('/enrollments/my-courses');
  return unwrap<EnrollmentDto[]>(data);
}

export interface AmbassadorDashboardDto {
  code: string;
  commissionPerSubscription: number;
  totalReferrals: number;
  activeReferrals: number;
  cancelledReferrals: number;
  pendingEarnings: number;
  paidEarnings: number;
}

export async function fetchAmbassadorDashboard(): Promise<AmbassadorDashboardDto> {
  const { data } = await api.get('/ambassadors/dashboard');
  return unwrap<AmbassadorDashboardDto>(data);
}

export interface MentorDashboardDto {
  totalStudents: number;
  pendingSubmissions: number;
  reviewedSubmissions: number;
  recentStudents: MentorStudentDto[];
}

export interface MentorStudentDto {
  id: string;
  name: string;
  email: string;
  status: string;
  track: string;
  progress: number;
  lastActive?: string | null;
}

export async function fetchMentorDashboard(): Promise<MentorDashboardDto> {
  const { data } = await api.get('/users/mentor/dashboard');
  return unwrap<MentorDashboardDto>(data);
}

export async function fetchMentorStudents(): Promise<MentorStudentDto[]> {
  const { data } = await api.get('/users/mentor/students');
  return unwrap<MentorStudentDto[]>(data);
}

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

// ---- Certificates ----
export interface CertificateDto {
  id: string;
  certificateNumber: string;
  verificationCode: string;
  pdfUrl?: string | null;
  issuedAt: string;
  course: { title: string };
}
export async function fetchMyCertificates(): Promise<CertificateDto[]> {
  const { data } = await api.get('/certificates/mine');
  return unwrap<CertificateDto[]>(data);
}

// ---- Notifications ----
export interface NotificationDto {
  id: string;
  type: string;
  title: string;
  message: string;
  isRead: boolean;
  createdAt: string;
}
export async function fetchNotifications(): Promise<Paginated<NotificationDto>> {
  const { data } = await api.get('/notifications');
  return unwrap<Paginated<NotificationDto>>(data);
}
export async function markNotificationRead(id: string): Promise<void> {
  await api.patch(`/notifications/${id}/read`);
}
export async function markAllNotificationsRead(): Promise<void> {
  await api.patch('/notifications/read-all');
}

// ---- Profile ----
export interface ProfileDto {
  id: string;
  email: string;
  fullName: string;
  phone?: string | null;
  avatarUrl?: string | null;
  bio?: string | null;
  role: string;
  createdAt: string;
}
export async function fetchProfile(): Promise<ProfileDto> {
  const { data } = await api.get('/users/me');
  return unwrap<ProfileDto>(data);
}

// ---- Courses catalog ----
export interface CourseDto {
  id: string;
  title: string;
  slug: string;
  shortDescription?: string | null;
  thumbnailUrl?: string | null;
  price: number;
  isFree: boolean;
  level: string;
}
export async function fetchCourses(): Promise<Paginated<CourseDto>> {
  const { data } = await api.get('/courses', { params: { pageSize: 24 } });
  return unwrap<Paginated<CourseDto>>(data);
}
export async function enrollInCourse(courseId: string): Promise<void> {
  await api.post('/enrollments', { courseId });
}

// ---- Blog ----
export interface BlogPostDto {
  id: string;
  title: string;
  slug: string;
  excerpt?: string | null;
  coverImageUrl?: string | null;
  publishedAt?: string | null;
  author?: { fullName: string } | null;
}
export async function fetchBlogPosts(): Promise<Paginated<BlogPostDto>> {
  const { data } = await api.get('/blog/posts');
  return unwrap<Paginated<BlogPostDto>>(data);
}

// ---- Mentor assignments ----
export interface SubmissionDto {
  id: string;
  status: string;
  score?: number | null;
  submittedAt?: string | null;
  assignment: { title: string };
  student: { fullName: string };
}
/** الطابور مُرقَّم على الخادم — `Paginated` كما في `fetchBlogPosts` أعلاه. */
export async function fetchPendingSubmissions(
  page = 1,
  pageSize = 20,
): Promise<Paginated<SubmissionDto>> {
  const { data } = await api.get(
    `/assignments/submissions/pending?page=${page}&pageSize=${pageSize}`,
  );
  return unwrap<Paginated<SubmissionDto>>(data);
}

// ---- Ambassador ----
export interface ReferralDto {
  id: string;
  commissionAmount: number;
  status: string;
  createdAt: string;
  subscription: {
    plan: string;
    status: string;
    user: { fullName: string; email: string };
  };
}
export interface PayoutDto {
  id: string;
  amount: number;
  currency: string;
  status: string;
  reference?: string | null;
  createdAt: string;
}
export async function fetchAmbassadorReferrals(): Promise<ReferralDto[]> {
  const { data } = await api.get('/ambassadors/referrals');
  return unwrap<ReferralDto[]>(data);
}
export async function fetchAmbassadorPayouts(): Promise<PayoutDto[]> {
  const { data } = await api.get('/ambassadors/earnings');
  return unwrap<PayoutDto[]>(data);
}

// ---- Admin ----
export async function fetchAdminUsers(
  role?: string,
): Promise<Paginated<ProfileDto>> {
  const { data } = await api.get('/users', { params: { role, pageSize: 50 } });
  return unwrap<Paginated<ProfileDto>>(data);
}
export async function fetchAdminCourses(): Promise<Paginated<CourseDto>> {
  const { data } = await api.get('/courses/admin', { params: { pageSize: 50 } });
  return unwrap<Paginated<CourseDto>>(data);
}
export interface AdminPaymentDto {
  id: string;
  type: string;
  status: string;
  provider: string;
  amount: number;
  currency: string;
  createdAt: string;
  user: { fullName: string; email: string };
  course?: { title: string } | null;
  subscription?: { plan: string; status: string } | null;
}
export interface AdminPaymentSummaryDto {
  todayRevenue: number;
  monthRevenue: number;
  totalRevenue: number;
  paidCount: number;
  pendingCount: number;
  failedCount: number;
}
export async function fetchAdminPayments(): Promise<AdminPaymentDto[]> {
  const { data } = await api.get('/payments/admin');
  return unwrap<AdminPaymentDto[]>(data);
}
export async function fetchAdminPaymentSummary(): Promise<AdminPaymentSummaryDto> {
  const { data } = await api.get('/payments/admin/summary');
  return unwrap<AdminPaymentSummaryDto>(data);
}
export interface AdminBlogPostDto {
  id: string;
  title: string;
  slug: string;
  status: string;
  viewCount: number;
  createdAt: string;
  author?: { fullName: string; email: string } | null;
}
export async function fetchAdminBlogPosts(): Promise<AdminBlogPostDto[]> {
  const { data } = await api.get('/blog/admin/posts');
  return unwrap<AdminBlogPostDto[]>(data);
}

// ---- Course player (structure + progress) ----
export interface LessonNode {
  id: string;
  title: string;
  type: string;
  order: number;
  isPreview: boolean;
  bunnyVideoId?: string | null;
  videoUrl?: string | null;
  durationSeconds: number;
  content?: string | null;
  /** مقاطع مرفوعة عبر المنصة تنتظر موافقة الإدارة — لا تُشغَّل قبلها. */
  _count?: { videoUploads: number };
}
export interface ModuleNode {
  id: string;
  title: string;
  order: number;
  lessons: LessonNode[];
}
export interface CourseStructureDto {
  id: string;
  title: string;
  modules: ModuleNode[];
}
export async function fetchCourseStructure(
  courseId: string,
): Promise<CourseStructureDto> {
  const { data } = await api.get(`/courses/${courseId}/structure`);
  return unwrap<CourseStructureDto>(data);
}

export interface CourseProgressDto {
  progressPercent: number;
  lessonProgress: { lessonId: string; status: string }[];
}
export async function fetchCourseProgress(
  courseId: string,
): Promise<CourseProgressDto> {
  const { data } = await api.get(`/enrollments/${courseId}/progress`);
  return unwrap<CourseProgressDto>(data);
}
export async function updateLessonProgress(input: {
  lessonId: string;
  watchedSeconds: number;
  completed: boolean;
}): Promise<{ progressPercent: number; completed: boolean }> {
  const { data } = await api.post('/enrollments/progress', input);
  return unwrap<{ progressPercent: number; completed: boolean }>(data);
}

// ---- Payments (Moyasar) ----
interface PaymentInitResult {
  payment: { id: string };
  paymentUrl: string;
}
export async function payForCourse(courseId: string): Promise<PaymentInitResult> {
  const { data } = await api.post('/payments/course', { courseId });
  return unwrap<PaymentInitResult>(data);
}
export async function subscribe(
  plan: 'MONTHLY' | 'YEARLY',
  ambassadorCode?: string,
): Promise<PaymentInitResult> {
  const { data } = await api.post('/payments/subscription', {
    plan,
    ambassadorCode,
  });
  return unwrap<PaymentInitResult>(data);
}
