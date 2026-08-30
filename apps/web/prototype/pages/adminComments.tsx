import { useState } from "react";
import { Button } from "../components/Button/Button";
import { Card } from "../components/Card/Card";
import { Container } from "../components/Container/Container";
import { PageHeader } from "../components/PageHeader/PageHeader";
import { DashboardResourceState } from "../components/ResourceState/ResourceState";
import { backendErrorMessage, backendPatch } from "../lib/backendClient";
import { formatArNumber } from "../lib/formatAr";
import { useBackendResource } from "../lib/useBackendResource";
import "./admin-tables.css";

/**
 * مراجعة تعليقات المدوّنة.
 *
 * `PATCH /blog/comments/:id/approve` كان موجوداً **وغير قابل للوصول**:
 * `listComments` تعيد المعتمَدة وحدها، فلا شاشة تعرض معرّف تعليق منتظر. قارئ
 * يكتب تعليقاً ولا يراه أحد ولا يُعتمد أبداً.
 */

type PendingComment = {
  id: string;
  content: string;
  createdAt: string;
  user: { fullName: string | null; email: string | null } | null;
  post: { title: string | null; slug: string | null } | null;
};

const NO_ROWS: PendingComment[] = [];
const noRows = (rows: PendingComment[]) => rows.length === 0;

function writtenOn(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("ar-SA", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Asia/Riyadh",
    calendar: "gregory",
    numberingSystem: "arab",
  }).format(date);
}

export function AdminComments() {
  const comments = useBackendResource<PendingComment[]>({
    path: "/blog/admin/comments",
    initial: NO_ROWS,
    isEmpty: noRows,
    errorMessage: "تعذّر تحميل التعليقات.",
  });
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{
    tone: "ok" | "error";
    text: string;
  } | null>(null);

  async function approve(row: PendingComment) {
    setBusyId(row.id);
    setNotice(null);
    try {
      await backendPatch(`/blog/comments/${row.id}/approve`, {});
      comments.retry();
      setNotice({ tone: "ok", text: "نُشر التعليق." });
    } catch (error) {
      setNotice({
        tone: "error",
        text: backendErrorMessage(error, "تعذّر نشر التعليق."),
      });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Container>
      <PageHeader
        title="تعليقات المدوّنة"
        meta="التعليقات المنتظرة للمراجعة، الأقدم أولاً."
      />

      {notice ? (
        <p
          className={
            notice.tone === "error"
              ? "admin-notice admin-notice--error"
              : "admin-notice"
          }
          role="status"
        >
          {notice.text}
        </p>
      ) : null}

      <Card className="admin-card">
        <DashboardResourceState
          state={comments}
          onRetry={comments.retry}
          emptyTitle="لا تعليقات تنتظر المراجعة"
          emptyDescription="يظهر هنا كل تعليق جديد قبل نشره."
        >
          {(rows) => (
            <>
              <p className="admin-toolbar__count" aria-live="polite">
                {formatArNumber(rows.length)} تعليق ينتظر
              </p>

              <ul className="admin-comments">
                {rows.map((row) => (
                  <li className="admin-comment" key={row.id}>
                    <div className="admin-comment__meta">
                      <strong>{row.user?.fullName ?? "—"}</strong>
                      <span>{writtenOn(row.createdAt)}</span>
                      {row.post?.slug ? (
                        <a
                          href={`/blog/${row.post.slug}`}
                          target="_blank"
                          rel="noreferrer noopener"
                        >
                          {row.post.title ?? "المقال"}
                        </a>
                      ) : null}
                    </div>

                    {/*
                      نصّ التعليق كما كتبه صاحبه: `white-space: pre-line`
                      يحترم أسطره، ولا HTML يُحقن — النصّ يبقى نصّاً.
                    */}
                    <p className="admin-comment__body">{row.content}</p>

                    <div className="admin-table__actions">
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={busyId !== null}
                        onClick={() => void approve(row)}
                      >
                        {busyId === row.id ? "جارٍ…" : "نشر"}
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </DashboardResourceState>
      </Card>
    </Container>
  );
}
