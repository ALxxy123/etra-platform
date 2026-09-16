-- إثبات الطالب (وثيقة هوية جامعية) يُحفظ خاصّاً في القاعدة كالسيرة الذاتية.
-- كان يُرفع إلى الحاوية العامة `files.etra.sa`، فيفتحه كل من يصله الرابط بلا
-- انتهاء — والواجهة تَعِد الطالب بأن الوثيقة «لا تُنشر».
ALTER TABLE "student_proof_requests" ALTER COLUMN "proofUrl" DROP NOT NULL;

CREATE TABLE "student_proof_files" (
 "requestId" UUID PRIMARY KEY REFERENCES "student_proof_requests"("id") ON DELETE CASCADE,
 "contentType" TEXT NOT NULL,
 "data" BYTEA NOT NULL
);
