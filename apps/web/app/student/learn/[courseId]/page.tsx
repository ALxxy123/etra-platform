'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import {
  fetchCourseProgress,
  fetchCourseStructure,
  updateLessonProgress,
  type LessonNode,
} from '../../../../lib/queries';
import { Icon } from '../../../../prototype/components/Icon/Icon';

export default function CoursePlayerPage() {
  const params = useParams<{ courseId: string }>();
  const courseId = params.courseId;
  const qc = useQueryClient();
  const [activeLesson, setActiveLesson] = useState<LessonNode | null>(null);

  const structure = useQuery({
    queryKey: ['course-structure', courseId],
    queryFn: () => fetchCourseStructure(courseId),
  });
  const progress = useQuery({
    queryKey: ['course-progress', courseId],
    queryFn: () => fetchCourseProgress(courseId),
  });

  // اختر أول درس تلقائياً
  useEffect(() => {
    if (!activeLesson && structure.data) {
      const first = structure.data.modules[0]?.lessons[0];
      if (first) setActiveLesson(first);
    }
  }, [structure.data, activeLesson]);

  const complete = useMutation({
    mutationFn: (lesson: LessonNode) =>
      updateLessonProgress({
        lessonId: lesson.id,
        watchedSeconds: lesson.durationSeconds,
        completed: true,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['course-progress', courseId] });
      qc.invalidateQueries({ queryKey: ['my-courses'] });
    },
  });

  const doneIds = new Set(
    (progress.data?.lessonProgress ?? [])
      .filter((p) => p.status === 'COMPLETED')
      .map((p) => p.lessonId),
  );

  if (structure.isLoading) {
    return <p style={{ color: 'var(--text-muted)' }}>جارٍ التحميل…</p>;
  }
  if (structure.isError) {
    return (
      <p style={{ color: 'var(--color-error)' }}>
        تعذّر فتح الدورة — تأكد أنك مسجّل بها.
      </p>
    );
  }

  return (
    <div style={{ display: 'flex', gap: 20, alignItems: 'flex-start' }}>
      {/* المحتوى الرئيسي */}
      <div style={{ flex: 1, minWidth: 0 }}>
        <h1 style={{ fontSize: 'var(--fs-h3)', marginTop: 0 }}>
          {structure.data?.title}
        </h1>
        <div
          style={{
            height: 8,
            borderRadius: 999,
            background: 'var(--border-default)',
            overflow: 'hidden',
            marginBottom: 16,
          }}
        >
          <div
            style={{
              width: `${progress.data?.progressPercent ?? 0}%`,
              height: '100%',
              background: 'var(--color-gradient)',
            }}
          />
        </div>

        {activeLesson ? (
          <>
            <div
              style={{
                aspectRatio: '16 / 9',
                background: '#000',
                borderRadius: 'var(--radius-card)',
                display: 'grid',
                placeItems: 'center',
                color: '#fff',
                overflow: 'hidden',
              }}
            >
              {activeLesson.videoUrl ? (
                <iframe
                  src={activeLesson.videoUrl}
                  style={{ width: '100%', height: '100%', border: 0 }}
                  allowFullScreen
                  title={activeLesson.title}
                />
              ) : (
                <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Icon name="play" size={20} /> {activeLesson.title}
                </span>
              )}
            </div>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginTop: 16,
              }}
            >
              <h2 style={{ fontSize: 'var(--fs-h4)', margin: 0 }}>
                {activeLesson.title}
              </h2>
              <button
                onClick={() => complete.mutate(activeLesson)}
                disabled={complete.isPending || doneIds.has(activeLesson.id)}
                style={{
                  border: 'none',
                  borderRadius: 'var(--radius-button)',
                  background: doneIds.has(activeLesson.id)
                    ? 'var(--color-success)'
                    : 'var(--color-gradient)',
                  color: '#fff',
                  padding: '8px 18px',
                  cursor: doneIds.has(activeLesson.id) ? 'default' : 'pointer',
                  fontWeight: 600,
                }}
              >
                {doneIds.has(activeLesson.id) ? (
                  <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    <Icon name="check" size={16} /> مكتمل
                  </span>
                ) : (
                  'تعليم كمكتمل'
                )}
              </button>
            </div>
          </>
        ) : (
          <p style={{ color: 'var(--text-muted)' }}>لا توجد دروس في هذه الدورة.</p>
        )}
      </div>

      {/* قائمة الدروس */}
      <aside
        style={{
          width: 280,
          background: 'var(--bg-card)',
          borderRadius: 'var(--radius-card)',
          boxShadow: 'var(--shadow-card)',
          padding: '1rem',
          maxHeight: '80vh',
          overflowY: 'auto',
        }}
      >
        {structure.data?.modules.map((m) => (
          <div key={m.id} style={{ marginBottom: 16 }}>
            <div style={{ fontWeight: 700, marginBottom: 8 }}>{m.title}</div>
            {m.lessons.map((l) => {
              const active = activeLesson?.id === l.id;
              const done = doneIds.has(l.id);
              return (
                <button
                  key={l.id}
                  onClick={() => setActiveLesson(l)}
                  style={{
                    display: 'flex',
                    width: '100%',
                    gap: 8,
                    textAlign: 'start',
                    padding: '8px 10px',
                    borderRadius: 'var(--radius-button)',
                    border: 'none',
                    cursor: 'pointer',
                    background: active ? 'var(--bg-tag-purple)' : 'transparent',
                    color: 'var(--text-secondary)',
                    fontSize: 'var(--fs-small)',
                  }}
                >
                  <span style={{ color: done ? 'var(--color-success)' : 'var(--text-muted)', display: 'flex', alignItems: 'center' }}>
                    <Icon name={done ? 'check-circle' : 'play'} size={16} />
                  </span>
                  <span>{l.title}</span>
                </button>
              );
            })}
          </div>
        ))}
      </aside>
    </div>
  );
}
