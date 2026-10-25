import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { useBlocker } from "react-router-dom";
import { readBackendUser } from "../../lib/cartStorage";
import { DraftSession } from "./draftSession";
import { downloadFile } from "./LabWorkspace";
import { useLabConfirm } from "./LabConfirm";

export function useLabDraft<T>(
  scope: string,
  commit: (
    id: string,
    revision: number,
    value: T,
  ) => Promise<{ revision: number; value: T }>,
  validate: (raw: unknown) => raw is T,
  otherUnsavedWork = false,
) {
  const owner = readBackendUser()?.id ?? "";
  const session = useMemo(
    () =>
      new DraftSession<T>(
        owner,
        scope,
        () => sessionStorage,
        () => readBackendUser()?.id,
        async () => {
          throw Error("Draft session not initialized");
        },
        validate,
      ),
    [owner, scope, validate],
  );
  useEffect(() => session.setCommit(commit), [session, commit]);
  const state = useSyncExternalStore(
    session.subscribe,
    session.snapshot,
    session.snapshot,
  );
  useProtectedLabNavigation(
    state.dirty || state.saving || !!state.recovery || otherUnsavedWork,
  );
  useEffect(() => {
    if (!state.dirty || state.conflict || state.recovery) return;
    const timer = setTimeout(() => {
      void session.save().catch(() => {});
    }, 1400);
    return () => clearTimeout(timer);
  }, [session, state.version, state.dirty, state.conflict, state.recovery]);
  useEffect(() => {
    const retry = () => {
      if (!session.state.conflict) void session.save().catch(() => {});
    };
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [session]);
  return { ...state, session };
}

export function useProtectedLabNavigation(dirty: boolean, unloadDirty = dirty) {
  const confirm = useLabConfirm(),
    pending = useRef(""),
    current = useRef<ReturnType<typeof useBlocker> | undefined>(undefined);
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      dirty &&
      (currentLocation.pathname !== nextLocation.pathname ||
        currentLocation.search !== nextLocation.search),
  );
  useEffect(() => {
    current.current = blocker;
    if (blocker.state !== "blocked" || pending.current === blocker.location.key)
      return;
    const key = blocker.location.key;
    pending.current = key;
    void confirm(
      "لديك عمل لم يُحفظ على الخادم بعد. هل تغادر؟ اختر إلغاء للبقاء والحفظ أو تنزيل نسخة احتياطية أولًا. لا تعتمد على النسخة المحلية وحدها.",
    ).then((yes) => {
      const latest = current.current;
      pending.current = "";
      if (latest?.state === "blocked" && latest.location.key === key) {
        if (yes) latest.proceed();
        else latest.reset();
      }
    });
  }, [blocker, confirm]);
  useEffect(
    () => () => {
      current.current = undefined;
    },
    [],
  );
  useEffect(() => {
    const before = (e: BeforeUnloadEvent) => {
      if (unloadDirty) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", before);
    return () => window.removeEventListener("beforeunload", before);
  }, [unloadDirty]);
}

export function DraftRecovery<T>({
  draft,
}: {
  draft: ReturnType<typeof useLabDraft<T>>;
}) {
  const confirm = useLabConfirm();
  const r = draft.recovery;
  return (
    <>
      <p
        className={`gl-note gl-save-status${draft.error ? " gl-save-error" : ""}`}
        role="status"
      >
        {draft.saving
          ? "جارٍ الحفظ التلقائي…"
          : draft.conflict
            ? "تعارض نسخ — لم نستبدل عملك أو نسخة الخادم."
            : draft.error ||
              (draft.dirty
                ? "تعديلات قيد الحفظ التلقائي…"
                : draft.savedAt
                  ? "حُفظ العمل على الخادم ✓"
                  : "التعديلات تُحفظ تلقائيًا بعد التوقف عن الكتابة.")}
        {draft.storageError &&
          " التخزين المحلي غير متاح؛ لا تغادر قبل نجاح الحفظ أو تنزيل نسخة."}
        {draft.error && (
          <button
            disabled={draft.saving || draft.conflict}
            onClick={() => void draft.session.save().catch(() => {})}
          >
            إعادة محاولة الحفظ
          </button>
        )}
        {(draft.dirty || r) && (
          <button
            onClick={() =>
              downloadFile({
                name: "etra-draft-backup.json",
                content: JSON.stringify(r?.value ?? draft.value, null, 2),
              })
            }
          >
            تنزيل نسخة احتياطية
          </button>
        )}
      </p>
      {r && (
        <section
          className="gl-confirm"
          role="alert"
          aria-label="استعادة مسودة محلية"
        >
          <p>
            وجدنا مسودة محلية لحسابك من{" "}
            {new Date(r.updatedAt).toLocaleString("ar-SA")}.
            {r.revision !== draft.revision
              ? " نسخة الخادم مختلفة؛ نزّل المسودة وقارنها. لن نستبدل النسخة الأحدث تلقائيًا."
              : " يمكنك استعادتها ثم حفظها عبر الخادم."}
          </p>
          <button
            className="gl-primary"
            disabled={r.revision !== draft.revision}
            onClick={() => draft.session.restore()}
          >
            استعادة مسودتي
          </button>
          <button
            onClick={async () => {
              if (
                await confirm("تجاهل المسودة المحلية والاحتفاظ بنسخة الخادم؟")
              )
                draft.session.forgetRecovery();
            }}
          >
            الاحتفاظ بنسخة الخادم
          </button>
        </section>
      )}
    </>
  );
}
