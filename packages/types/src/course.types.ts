import type {
  CourseLevel,
  CourseStatus,
  EnrollmentStatus,
} from '@etra/constants';
import type { Timestamps } from './common.types.js';

export interface Course extends Timestamps {
  id: string;
  title: string;
  slug: string;
  shortDescription?: string | null;
  description?: string | null;
  thumbnailUrl?: string | null;
  price: number;
  isFree: boolean;
  level: CourseLevel;
  status: CourseStatus;
  language: string;
  durationMinutes: number;
  categoryId?: string | null;
  publishedAt?: string | null;
}

export type LessonType = 'VIDEO' | 'PDF' | 'FILE' | 'TEXT';

export interface Lesson extends Timestamps {
  id: string;
  moduleId: string;
  title: string;
  type: LessonType;
  order: number;
  isPreview: boolean;
  bunnyVideoId?: string | null;
  durationSeconds: number;
}

export interface Enrollment extends Timestamps {
  id: string;
  studentId: string;
  courseId: string;
  mentorId?: string | null;
  status: EnrollmentStatus;
  progressPercent: number;
  enrolledAt: string;
  completedAt?: string | null;
}
