import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  ArrowUpToLine,
  ChevronDown,
  ChevronUp,
  GripVertical,
  RotateCcw,
} from "lucide-react";
import { Badge } from "../components/Badge/Badge";
import { Button } from "../components/Button/Button";
import { Modal } from "../components/Modal/Modal";
import {
  backendDelete,
  backendErrorMessage,
  backendGet,
  backendPut,
} from "../lib/backendClient";
import { bootcampCover } from "../lib/bootcampMedia";
import {
  bootcampBadge,
  formatBootcampDate,
  type Bootcamp,
} from "../lib/bootcamps";
import {
  QUICK_SORTS,
  dropIndex,
  moveItem,
  orderChanged,
  quickSort,
  type QuickSort,
} from "../lib/catalogOrder";
import { formatArNumber } from "../lib/formatAr";
import "./adminBootcampCatalogOrder.css";

const ORDER_PATH = "/courses/bootcamps/admin/catalog-order";
/** المسافة من حافّة القائمة التي يبدأ عندها التمرير التلقائي أثناء السحب. */
const EDGE = 56;
const PREVIEW_COUNT = 4;

type DragState = {
  id: string;
  pointerId: number;
  startY: number;
  lastY: number;
  startTop: number;
  startScroll: number;
  height: number;
};

const ids = (rows: readonly Bootcamp[]) => rows.map((b) => b.course.id);

const reducedMotion = () =>
  typeof window !== "undefined" &&
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/**
 * ترتيب المعسكرات في واجهة العرض — نافذة يفتحها الأدمن من «إدارة المعسكرات».
 *
 * تقرأ القائمة **العامة** نفسها التي يراها الزائر (`GET /courses/bootcamps`)
 * لا قائمة الأدمن: ما يُرتَّب هنا هو بالضبط ما يظهر في الرئيسية و`/bootcamps`
 * وصفحات الشركاء، بلا مسودّات ولا مؤرشفات تُربك الترتيب.
 *
 * التغيير مسودّة حتى «حفظ»: السحب والأسهم والترتيب السريع لا تلمس الخادم.
 * والسحب بمؤشّر موحّد (فأرة ولمس وقلم) لا بـHTML5 drag الذي لا يعمل باللمس.
 */
export function BootcampCatalogOrderModal({
  open,
  onClose,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  onSaved?: (message: string) => void;
}) {
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const [loaded, setLoaded] = useState<Bootcamp[]>([]);
  const [draft, setDraft] = useState<Bootcamp[]>([]);
  const [busy, setBusy] = useState<"save" | "reset" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [announce, setAnnounce] = useState("");
  const [confirmReset, setConfirmReset] = useState(false);
  const [draggingId, setDraggingId] = useState<string | null>(null);

  const listRef = useRef<HTMLOListElement>(null);
  /** حاوية التمرير الوحيدة: جسم النافذة (وإلا الصفحة). */
  const getScroller = (): HTMLElement | null =>
    listRef.current?.closest<HTMLElement>(".etra-modal__body") ??
    (document.scrollingElement as HTMLElement | null);
  const rowRefs = useRef(new Map<string, HTMLLIElement>());
  const drag = useRef<DragState | null>(null);
  const flip = useRef<Map<string, number> | null>(null);
  const focusAfter = useRef<string | null>(null);
  const autoScroll = useRef<number | null>(null);
  /*
   * أحدث ترتيب مقروءاً من مرجع: حلقة التمرير التلقائي (`requestAnimationFrame`)
   * أُنشئت في رسمٍ سابق، فلو قرأت `draft` من إغلاقها لحرّكت ترتيباً قديماً.
   * ويُحدَّث فور النقل لا بعد الرسم، فلا يقع نقلان من الموضع نفسه.
   */
  const draftRef = useRef(draft);
  draftRef.current = draft;

  const accept = useCallback((rows: Bootcamp[]) => {
    setLoaded(rows);
    setDraft(rows);
    setStatus("ready");
  }, []);

  const load = useCallback(async () => {
    setStatus("loading");
    setError(null);
    try {
      accept(await backendGet<Bootcamp[]>("/courses/bootcamps", false));
    } catch (e) {
      setError(backendErrorMessage(e, "تعذّر تحميل المعسكرات المنشورة."));
      setStatus("error");
    }
  }, [accept]);

  useEffect(() => {
    if (!open) return;
    setNotice(null);
    setConfirmReset(false);
    void load();
  }, [open, load]);

  const dirty = orderChanged(ids(loaded), ids(draft));
  const hasManual = loaded.some(
    (b) => b.course.catalogPosition !== null && b.course.catalogPosition !== undefined,
  );
  const unplaced = hasManual
    ? loaded.filter(
        (b) => b.course.catalogPosition === null || b.course.catalogPosition === undefined,
      ).length
    : 0;

  /* ---- FLIP: الصفوف المُزاحة تنزلق إلى مكانها الجديد بدل أن تقفز ---- */
  const captureFlip = () => {
    const tops = new Map<string, number>();
    rowRefs.current.forEach((el, id) => tops.set(id, el.offsetTop));
    flip.current = tops;
  };

  const applyDragTransform = () => {
    const state = drag.current;
    const el = state ? rowRefs.current.get(state.id) : null;
    const scroller = getScroller();
    if (!state || !el || !scroller) return;
    const dy =
      state.lastY - state.startY + (scroller.scrollTop - state.startScroll);
    el.style.transform = `translate3d(0, ${dy - (el.offsetTop - state.startTop)}px, 0)`;
  };

  useLayoutEffect(() => {
    const before = flip.current;
    flip.current = null;
    if (before && !reducedMotion()) {
      rowRefs.current.forEach((el, id) => {
        if (id === drag.current?.id) return;
        const prev = before.get(id);
        if (prev === undefined) return;
        const delta = prev - el.offsetTop;
        if (delta === 0) return;
        el.animate(
          [{ transform: `translateY(${delta}px)` }, { transform: "none" }],
          { duration: 200, easing: "cubic-bezier(.2,.8,.2,1)" },
        );
      });
    }
    applyDragTransform();
    if (focusAfter.current) {
      const id = focusAfter.current;
      focusAfter.current = null;
      rowRefs.current
        .get(id)
        ?.querySelector<HTMLElement>("[data-order-handle]")
        ?.focus({ preventScroll: false });
    }
  }, [draft]);

  const move = (from: number, to: number, focusId?: string) => {
    if (from === to) return;
    const current = draftRef.current;
    const row = current[from];
    if (!row) return;
    captureFlip();
    const next = moveItem(current, from, to);
    const landed = next.findIndex((b) => b.course.id === row.course.id);
    if (focusId) focusAfter.current = focusId;
    draftRef.current = next;
    setDraft(next);
    setNotice(null);
    setAnnounce(
      `«${row.course.title}» في الموضع ${formatArNumber(landed + 1)} من ${formatArNumber(next.length)}`,
    );
  };

  /* ---- السحب بالمؤشّر ---- */
  const handleDragMove = () => {
    const state = drag.current;
    const scroller = getScroller();
    if (!state || !scroller) return;
    const current = draftRef.current;
    const from = current.findIndex((b) => b.course.id === state.id);
    const dy =
      state.lastY - state.startY + (scroller.scrollTop - state.startScroll);
    const center = state.startTop + dy + state.height / 2;
    const mids = current.map((b) => {
      const el = rowRefs.current.get(b.course.id);
      return el ? el.offsetTop + el.offsetHeight / 2 : 0;
    });
    const to = dropIndex(mids, from, center);
    if (to !== from) move(from, to);
    else applyDragTransform();
  };

  const stopAutoScroll = () => {
    if (autoScroll.current !== null) cancelAnimationFrame(autoScroll.current);
    autoScroll.current = null;
  };

  const tickAutoScroll = () => {
    const state = drag.current;
    const scroller = getScroller();
    if (!state || !scroller) return stopAutoScroll();
    const rect = scroller.getBoundingClientRect();
    let speed = 0;
    if (state.lastY < rect.top + EDGE)
      speed = -Math.ceil((rect.top + EDGE - state.lastY) / 4);
    else if (state.lastY > rect.bottom - EDGE)
      speed = Math.ceil((state.lastY - (rect.bottom - EDGE)) / 4);
    if (speed !== 0) {
      scroller.scrollTop += speed;
      handleDragMove();
    }
    autoScroll.current = requestAnimationFrame(tickAutoScroll);
  };

  useEffect(() => stopAutoScroll, []);

  const onHandlePointerDown = (
    event: ReactPointerEvent<HTMLButtonElement>,
    id: string,
  ) => {
    if (event.button !== 0 || busy) return;
    const row = rowRefs.current.get(id);
    const scroller = getScroller();
    if (!row || !scroller) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      id,
      pointerId: event.pointerId,
      startY: event.clientY,
      lastY: event.clientY,
      startTop: row.offsetTop,
      startScroll: scroller.scrollTop,
      height: row.offsetHeight,
    };
    setDraggingId(id);
    setNotice(null);
    stopAutoScroll();
    autoScroll.current = requestAnimationFrame(tickAutoScroll);
  };

  const onHandlePointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const state = drag.current;
    if (!state || state.pointerId !== event.pointerId) return;
    state.lastY = event.clientY;
    handleDragMove();
  };

  const endDrag = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const state = drag.current;
    if (!state || state.pointerId !== event.pointerId) return;
    stopAutoScroll();
    const el = rowRefs.current.get(state.id);
    drag.current = null;
    setDraggingId(null);
    if (el) {
      const settle = el.style.transform;
      el.style.transform = "";
      if (settle && !reducedMotion()) {
        el.animate([{ transform: settle }, { transform: "none" }], {
          duration: 160,
          easing: "cubic-bezier(.2,.8,.2,1)",
        });
      }
    }
  };

  const onHandleKeyDown = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    index: number,
    id: string,
  ) => {
    const targets: Record<string, number> = {
      ArrowUp: index - 1,
      ArrowDown: index + 1,
      Home: 0,
      End: draft.length - 1,
    };
    const to = targets[event.key];
    if (to === undefined) return;
    event.preventDefault();
    move(index, Math.max(0, Math.min(draft.length - 1, to)), id);
  };

  /* ---- الحفظ والاستعادة ---- */
  const save = async () => {
    setBusy("save");
    setError(null);
    try {
      const rows = await backendPut<Bootcamp[]>(ORDER_PATH, {
        ids: ids(draft),
      });
      accept(rows);
      const message = "حُفظ الترتيب — يراه الزوار الآن في الرئيسية وصفحة المعسكرات.";
      setNotice(message);
      onSaved?.(message);
    } catch (e) {
      setError(backendErrorMessage(e, "تعذّر حفظ الترتيب."));
    } finally {
      setBusy(null);
    }
  };

  const reset = async () => {
    if (!confirmReset) {
      setConfirmReset(true);
      return;
    }
    setBusy("reset");
    setError(null);
    try {
      accept(await backendDelete<Bootcamp[]>(ORDER_PATH));
      const message = "عادت المعسكرات إلى الترتيب التلقائي (الأقرب بداية أولاً).";
      setNotice(message);
      onSaved?.(message);
    } catch (e) {
      setError(backendErrorMessage(e, "تعذّر استعادة الترتيب التلقائي."));
    } finally {
      setBusy(null);
      setConfirmReset(false);
    }
  };

  const applyQuickSort = (kind: QuickSort) => {
    captureFlip();
    setDraft((rows) => quickSort(rows, kind));
    setNotice(null);
    const label = QUICK_SORTS.find(([k]) => k === kind)?.[1] ?? "";
    setAnnounce(`رُتّبت القائمة: ${label}. اضغط «حفظ الترتيب» لاعتمادها.`);
  };

  const footer =
    status === "ready" && draft.length > 1 ? (
      <div className="bco-footer">
        <Button
          variant="primary"
          onClick={() => void save()}
          disabled={!dirty || busy !== null}
        >
          {busy === "save" ? "جارٍ الحفظ…" : "حفظ الترتيب"}
        </Button>
        <Button
          variant="secondary"
          onClick={dirty ? () => setDraft(loaded) : onClose}
          disabled={busy !== null}
        >
          {dirty ? "تراجع عن التغييرات" : "إغلاق"}
        </Button>
        <span className="bco-footer__spacer" />
        {hasManual ? (
          <Button
            variant={confirmReset ? "danger" : "ghost"}
            onClick={() => void reset()}
            onBlur={() => setConfirmReset(false)}
            disabled={busy !== null}
          >
            <RotateCcw aria-hidden size={16} />
            {busy === "reset"
              ? "جارٍ الاستعادة…"
              : confirmReset
                ? "تأكيد: العودة للترتيب التلقائي"
                : "الترتيب التلقائي"}
          </Button>
        ) : null}
      </div>
    ) : undefined;

  return (
    <Modal
      open={open}
      onClose={busy ? () => undefined : onClose}
      title="ترتيب المعسكرات في الواجهة"
      size="lg"
      footer={footer}
    >
      <div className="bco" aria-busy={status === "loading" || busy !== null}>
        <p className="bco-intro">
          اسحب المعسكر من المقبض أو استخدم الأسهم — الأول هنا هو أول ما يراه
          الزائر في الرئيسية وصفحة المعسكرات وصفحات الشركاء. لا يتغيّر شيء
          حتى تضغط «حفظ الترتيب».
        </p>

        <p className="bco-sr" aria-live="polite">
          {announce}
        </p>
        {error ? (
          <div className="bco-alert bco-alert--error" role="alert">
            <span>{error}</span>
            {status === "ready" ? (
              <Button variant="ghost" size="sm" onClick={() => void load()}>
                تحديث القائمة
              </Button>
            ) : null}
          </div>
        ) : null}
        {notice ? (
          <div className="bco-alert bco-alert--success" role="status">
            {notice}
          </div>
        ) : null}

        {status === "loading" ? (
          <ol className="bco-list bco-list--skeleton" aria-hidden>
            {[0, 1, 2, 3].map((i) => (
              <li key={i} className="bco-row bco-row--skeleton" />
            ))}
          </ol>
        ) : status === "error" ? (
          <div className="bco-empty">
            <Button variant="secondary" onClick={() => void load()}>
              إعادة المحاولة
            </Button>
          </div>
        ) : draft.length === 0 ? (
          <div className="bco-empty">
            <strong>لا توجد معسكرات منشورة</strong>
            <span>انشر معسكراً أولاً، ثم رتّب ظهوره هنا.</span>
          </div>
        ) : (
          <>
            <section className="bco-preview" aria-label="معاينة بداية الشريط">
              <header>
                <span>هكذا يبدأ شريط المعسكرات</span>
                {dirty ? <Badge tone="warning">غير محفوظ</Badge> : null}
              </header>
              <ol>
                {draft.slice(0, PREVIEW_COUNT).map((bootcamp, index) => {
                  const cover = bootcampCover(bootcamp);
                  return (
                    <li key={bootcamp.course.id}>
                      <img src={cover.src} alt="" loading="lazy" />
                      <span className="bco-preview__num">
                        {formatArNumber(index + 1)}
                      </span>
                      <span className="bco-preview__title">
                        {bootcamp.course.title}
                      </span>
                    </li>
                  );
                })}
              </ol>
            </section>

            <div className="bco-toolbar">
              <span className="bco-toolbar__meta">
                {formatArNumber(draft.length)} معسكراً منشوراً
                {hasManual ? "" : " · الترتيب الحالي تلقائي"}
              </span>
              {draft.length > 2 ? (
                <label className="bco-quick">
                  <span>ترتيب سريع</span>
                  <select
                    value=""
                    disabled={busy !== null}
                    onChange={(e) => {
                      if (e.target.value)
                        applyQuickSort(e.target.value as QuickSort);
                    }}
                  >
                    <option value="">اختر…</option>
                    {QUICK_SORTS.map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
            </div>

            {unplaced > 0 ? (
              <p className="bco-hint">
                {formatArNumber(unplaced)} من المعسكرات نُشر بعد آخر ترتيب
                فظهر في آخر القائمة — ضعه في مكانه ثم احفظ.
              </p>
            ) : null}

            <div className="bco-scroller">
              <ol
                ref={listRef}
                className={`bco-list${draggingId ? " is-sorting" : ""}`}
                aria-label="ترتيب المعسكرات"
              >
                {draft.map((bootcamp, index) => {
                  const id = bootcamp.course.id;
                  const cover = bootcampCover(bootcamp);
                  const badge = bootcampBadge(bootcamp);
                  const isNewcomer =
                    hasManual &&
                    (bootcamp.course.catalogPosition === null ||
                      bootcamp.course.catalogPosition === undefined);
                  const original = loaded.findIndex((b) => b.course.id === id);
                  const moved = original !== index;
                  return (
                    <li
                      key={id}
                      ref={(el) => {
                        if (el) rowRefs.current.set(id, el);
                        else rowRefs.current.delete(id);
                      }}
                      className={`bco-row${draggingId === id ? " is-dragging" : ""}${
                        moved ? " is-moved" : ""
                      }`}
                    >
                      <button
                        type="button"
                        className="bco-handle"
                        data-order-handle
                        aria-label={`اسحب لتغيير موضع «${bootcamp.course.title}» — أو استخدم الأسهم`}
                        aria-roledescription="مقبض ترتيب"
                        onPointerDown={(e) => onHandlePointerDown(e, id)}
                        onPointerMove={onHandlePointerMove}
                        onPointerUp={endDrag}
                        onPointerCancel={endDrag}
                        onKeyDown={(e) => onHandleKeyDown(e, index, id)}
                        disabled={busy !== null}
                      >
                        <GripVertical aria-hidden size={18} />
                      </button>
                      <span className="bco-row__pos" aria-hidden>
                        {formatArNumber(index + 1)}
                      </span>
                      <img
                        className="bco-row__cover"
                        src={cover.src}
                        alt=""
                        loading="lazy"
                        draggable={false}
                      />
                      <div className="bco-row__body">
                        <strong>{bootcamp.course.title}</strong>
                        <span className="bco-row__meta">
                          {bootcamp.course.startsAt
                            ? `يبدأ ${formatBootcampDate(bootcamp.course.startsAt)}`
                            : "بلا موعد بداية"}
                          {" · "}
                          {formatArNumber(bootcamp.seatsTaken)} مقعداً مباعاً
                        </span>
                      </div>
                      <div className="bco-row__tags">
                        {isNewcomer ? <Badge tone="brand">جديد</Badge> : null}
                        {badge ? <Badge tone={badge.tone}>{badge.text}</Badge> : null}
                      </div>
                      <div
                        className="bco-row__actions"
                        role="group"
                        aria-label={`تحريك «${bootcamp.course.title}»`}
                      >
                        <button
                          type="button"
                          className="bco-icon"
                          aria-label="إلى الأعلى"
                          title="إلى الأعلى"
                          disabled={index === 0 || busy !== null}
                          onClick={() => move(index, 0)}
                        >
                          <ArrowUpToLine aria-hidden size={16} />
                        </button>
                        <button
                          type="button"
                          className="bco-icon"
                          aria-label="موضع للأعلى"
                          title="موضع للأعلى"
                          disabled={index === 0 || busy !== null}
                          onClick={() => move(index, index - 1)}
                        >
                          <ChevronUp aria-hidden size={18} />
                        </button>
                        <button
                          type="button"
                          className="bco-icon"
                          aria-label="موضع للأسفل"
                          title="موضع للأسفل"
                          disabled={index === draft.length - 1 || busy !== null}
                          onClick={() => move(index, index + 1)}
                        >
                          <ChevronDown aria-hidden size={18} />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
