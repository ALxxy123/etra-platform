import { useEffect, useState } from "react";
import { Button } from "../Button/Button";
import { backendGet } from "../../lib/backendClient";
import { useLiveClassroomAvailable } from "../../lib/liveClassroom";

export function LiveClassroomEntry({
  sessionId,
  role = "student",
}: {
  sessionId: string;
  role?: "student" | "mentor" | "admin";
}) {
  const enabled = useLiveClassroomAvailable();
  return enabled ? (
    <Button
      size="sm"
      variant="secondary"
      to={`/${role}/classroom/${sessionId}`}
    >
      الفصل المباشر
    </Button>
  ) : null;
}

export function AdminClassroomSessions({ courseId }: { courseId: string }) {
  const enabled = useLiveClassroomAvailable();
  const [sessions, setSessions] = useState<{ id: string; title: string }[]>([]);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    void backendGet<{ id: string; title: string }[]>(
      `/sessions/course/${courseId}`,
    )
      .then((rows) => {
        if (active) setSessions(rows);
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
    };
  }, [courseId, enabled]);
  if (!enabled) return null;
  return (
    <section aria-label="الفصول المباشرة">
      <h2>الفصول المباشرة</h2>
      {error ? (
        <p role="alert">تعذّر تحميل الفصول. أعد تحميل الصفحة للمحاولة.</p>
      ) : null}
      <ul>
        {sessions.map((session) => (
          <li key={session.id}>
            {session.title}{" "}
            <LiveClassroomEntry sessionId={session.id} role="admin" />
          </li>
        ))}
      </ul>
    </section>
  );
}
