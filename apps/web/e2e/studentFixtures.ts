/** بيانات طالب تجريبية مشتركة بين اختبارات مساحة الطالب. */

const ago = (hours: number) =>
  new Date(Date.now() - hours * 3_600_000).toISOString();

export const ENROLLMENTS = [
  {
    id: "en-1",
    courseId: "course-web",
    progressPercent: 64,
    status: "ACTIVE",
    hasAccess: true,
    course: {
      title: "معسكر تطوير الويب",
      deliveryMode: "RECORDED",
      level: "BEGINNER",
      durationMinutes: 1800,
      category: { name: "تطوير الويب" },
    },
  },
  {
    id: "en-2",
    courseId: "course-data",
    progressPercent: 100,
    status: "ACTIVE",
    hasAccess: true,
    course: {
      title: "أساسيات تحليل البيانات",
      deliveryMode: "RECORDED",
      level: "INTERMEDIATE",
      durationMinutes: 900,
      category: { name: "البيانات" },
    },
  },
  {
    id: "en-3",
    courseId: "course-live",
    progressPercent: 0,
    status: "ACTIVE",
    hasAccess: true,
    course: { title: "معسكر الأمن السيبراني المباشر", deliveryMode: "LIVE" },
  },
];

export const ASSIGNMENTS = [
  {
    id: "sub-1",
    status: "GRADED",
    score: 92,
    feedback: "عمل ممتاز، انتبه لتسمية المتغيرات.",
    submittedAt: ago(30),
    assignment: { title: "مشروع صفحة الهبوط" },
  },
  {
    id: "sub-2",
    status: "SUBMITTED",
    submittedAt: ago(4),
    assignment: { title: "تمرين CSS Grid" },
  },
];

export function studentResponse(path: string): unknown {
  {
    if (path === "/enrollments/my-courses") return ENROLLMENTS;
    if (path === "/assignments/mine") return ASSIGNMENTS;
    if (path === "/notifications")
      return {
        items: [
          {
            id: "n1",
            title: "تم تقييم تسليمك",
            message: "حصلت على ٩٢ في مشروع صفحة الهبوط.",
            type: "ASSIGNMENT",
            createdAt: ago(2),
          },
        ],
        total: 1,
        page: 1,
        pageSize: 20,
        totalPages: 1,
      };
    if (path === "/certificates/mine")
      return [
        {
          id: "c1",
          certificateNumber: "ETRA-1",
          verificationCode: "v1",
          status: "ISSUED",
          course: { title: "أساسيات تحليل البيانات" },
        },
      ];
    return undefined;
  }
}

