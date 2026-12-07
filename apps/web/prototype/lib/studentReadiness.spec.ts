import { describe, expect, it } from "vitest"
import {
  bucketCounts,
  inBucket,
  studentMessage,
  summaryLine,
  type ReadinessSummary,
  type ReadinessWorkItem,
  type StudentReadinessReport,
} from "./studentReadiness"

function summary(over: Partial<ReadinessSummary> = {}): ReadinessSummary {
  return {
    enrollmentId: "e",
    status: "BLOCKED",
    headline: "",
    manualIssuable: false,
    waitingOn: ["STUDENT"],
    blockers: 1,
    counts: {
      requiredTotal: 2,
      requiredDone: 1,
      projectsTotal: 1,
      projectsPassed: 0,
      sessionsElapsed: 5,
      sessionsAttended: 3,
    },
    ...over,
  }
}

function work(over: Partial<ReadinessWorkItem>): ReadinessWorkItem {
  return {
    id: "w",
    title: "المشروع النهائي",
    kind: "PROJECT",
    isRequired: true,
    maxScore: 100,
    dueAt: null,
    state: "RETURNED",
    countsForCertificate: true,
    blocking: true,
    owner: "STUDENT",
    note: "",
    submission: {
      status: "RETURNED",
      score: 40,
      certificatePassed: false,
      submittedAt: null,
      reviewedAt: null,
      feedback: "أضف رابط العرض",
    },
    ...over,
  }
}

function report(
  status: StudentReadinessReport["readiness"]["status"],
  items: ReadinessWorkItem[] = [],
): StudentReadinessReport {
  return {
    enrollmentId: "e",
    course: { id: "c", title: "معسكر الذكاء الاصطناعي", deliveryMode: "LIVE", endsAt: null },
    enrollment: {
      status: "ACTIVE",
      hasAccess: true,
      enrolledAt: "2026-11-21T00:00:00Z",
      completedAt: null,
      expiresAt: null,
      progressPercent: 1,
      confirmedName: null,
      manualPending: false,
      feedbackAt: null,
    },
    certificate: null,
    readiness: {
      status,
      headline: "",
      manualIssuable: false,
      autoIssuable: false,
      waitingOn: [],
      checks: [],
      nextSteps: [],
      work: items,
      sessions: [],
      counts: summary().counts,
    },
    student: { id: "s", fullName: "أبرار عبدالعزيز", email: null, phone: null, lastLoginAt: null },
    payments: [],
    quizzes: [],
    lessons: [],
    official: { manual: null, automatic: null, consistent: true },
  }
}

describe("readiness buckets", () => {
  it("places a row by who must act", () => {
    expect(inBucket(summary(), "STUDENT")).toBe(true)
    expect(inBucket(summary({ waitingOn: ["MENTOR"] }), "MENTOR")).toBe(true)
    expect(inBucket(summary({ status: "MANUAL_OK", waitingOn: ["ADMIN"] }), "ADMIN")).toBe(true)
    expect(inBucket(summary({ status: "AWAITING_NAME" }), "STUDENT")).toBe(true)
    expect(inBucket(summary({ status: "ISSUED", waitingOn: [] }), "STUDENT")).toBe(false)
  })

  it("counts a row waiting on two owners in both buckets", () => {
    const counts = bucketCounts([
      summary({ waitingOn: ["STUDENT", "MENTOR"] }),
      summary({ status: "READY", waitingOn: ["ADMIN"] }),
      summary({ status: "ISSUED", waitingOn: [] }),
    ])
    expect(counts).toEqual({ READY: 1, ADMIN: 0, STUDENT: 1, MENTOR: 1, ISSUED: 1 })
  })

  it("summarises the cell text", () => {
    expect(summaryLine(summary({ waitingOn: ["STUDENT", "MENTOR"] }))).toBe("على الطالب والمرشد")
    expect(summaryLine(summary({ status: "READY" }))).toBe("")
  })
})

describe("studentMessage", () => {
  it("tells the student exactly which item was returned and the mentor note", () => {
    const text = studentMessage(report("BLOCKED", [work({})]))
    expect(text).toContain("مرحباً أبرار،")
    expect(text).toContain("المشروع النهائي: أعاده المرشد للتعديل (ملاحظته: أضف رابط العرض)")
    expect(text).toContain("الإرسال خارجها لا يُحتسب")
  })

  it("does not blame the student for work waiting on the mentor", () => {
    const text = studentMessage(
      report("BLOCKED", [work({ owner: "MENTOR", state: "SUBMITTED" })]),
    )
    expect(text).not.toContain("المطلوب منك")
    expect(text).toContain("«المشروع النهائي» وصل وينتظر تقييم المرشد")
  })

  it("asks to confirm the name when that is all that is left", () => {
    expect(studentMessage(report("AWAITING_NAME"))).toContain("تؤكّد اسمك")
  })
})
