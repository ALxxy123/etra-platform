CREATE TABLE "bootcamp_waitlist" (
    "studentId" UUID NOT NULL,
    "courseId" UUID NOT NULL,
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "notifiedAt" TIMESTAMP(3),
    CONSTRAINT "bootcamp_waitlist_pkey" PRIMARY KEY ("studentId", "courseId")
);
CREATE INDEX "bootcamp_waitlist_courseId_notifiedAt_joinedAt_idx" ON "bootcamp_waitlist"("courseId", "notifiedAt", "joinedAt");
ALTER TABLE "bootcamp_waitlist" ADD CONSTRAINT "bootcamp_waitlist_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "bootcamp_waitlist" ADD CONSTRAINT "bootcamp_waitlist_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
