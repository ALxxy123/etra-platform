export type DatedCatalogueItem = {
  id: string
  createdAt?: string | null
}

/**
 * مصدر آخر تفاعل.
 *
 * يفصل ما يستحق تمرير الشريط إليه عمّا لا يستحقّه: التركيز بلوحة المفاتيح
 * والتثبيت بالنقر **يجب** أن يُحضِرا البطاقة إلى المشهد — أمّا مرور المؤشّر
 * فلا، لأن تمرير الشريط تحت مؤشّرٍ ثابت يُخرج البطاقة من تحته ويُدخل
 * جارتها، فيقع `pointerenter` جديد يمرّر مرّة أخرى — تذبذبٌ لا يقف.
 */
export type CatalogueSource = 'pointer' | 'keyboard'

export type CatalogueInteractionState = {
  pinnedId: string | null
  previewId: string | null
  /** مصدر آخر تفعيل — `null` حين لا شيء مفعَّل. */
  source: CatalogueSource | null
}

export type CatalogueInteractionEvent =
  | { type: 'pin'; id: string }
  | { type: 'preview'; id: string | null; source?: CatalogueSource }
  | { type: 'clear' }
  /**
   * مواءمة الحالة مع ما بقي معروضاً بعد تصفية.
   *
   * حدثٌ واحد لا ثلاثة: كان الخطّاف يرسل `clear` ثم `pin` ثم `preview`
   * ليُعيد بناء الحالة المصالَحة — ثلاث دورات تصيير حيث تكفي واحدة، وحالتان
   * وسيطتان تريان المستخدم انهياراً ثم عودة.
   */
  | { type: 'reconcile'; visibleIds: ReadonlySet<string> }

export const EMPTY_CATALOGUE_INTERACTION: CatalogueInteractionState = {
  pinnedId: null,
  previewId: null,
  source: null,
}

/** يختار أحدث سجل بتاريخ حقيقي؛ ترتيب العرض ليس بديلاً عن التاريخ. */
export function newestPublishedId(
  items: DatedCatalogueItem[],
): string | null {
  let newest: { id: string; time: number } | null = null

  for (const item of items) {
    if (!item.createdAt) continue
    const time = Date.parse(item.createdAt)
    if (!Number.isFinite(time)) continue

    if (
      !newest ||
      time > newest.time ||
      (time === newest.time && item.id > newest.id)
    ) {
      newest = { id: item.id, time }
    }
  }

  return newest?.id ?? null
}

export function catalogueInteractionReducer(
  state: CatalogueInteractionState,
  event: CatalogueInteractionEvent,
): CatalogueInteractionState {
  if (event.type === 'clear') return EMPTY_CATALOGUE_INTERACTION

  if (event.type === 'reconcile') {
    const next = reconcileCatalogueState(state, event.visibleIds)
    // بلا تغيّر: نفس المرجع، فلا إعادة تصيير لقائمة لم يتغيّر فيها شيء.
    return next.pinnedId === state.pinnedId &&
      next.previewId === state.previewId
      ? state
      : next
  }

  if (event.type === 'preview') {
    // نفس البطاقة بنفس المصدر: لا حالة جديدة، فلا إعادة تصيير.
    // مرور المؤشّر يطلق `pointerenter` مراراً على أبناء البطاقة الواحدة.
    if (state.previewId === event.id && state.source === (event.source ?? null))
      return state
    return {
      ...state,
      previewId: event.id,
      source: event.id ? (event.source ?? 'pointer') : null,
    }
  }

  return {
    pinnedId: state.pinnedId === event.id ? null : event.id,
    previewId: null,
    // التثبيت قرارٌ صريح، فيستحق إحضار البطاقة إلى المشهد كالتركيز تماماً.
    source: state.pinnedId === event.id ? null : 'keyboard',
  }
}

export function reconcileCatalogueState(
  state: CatalogueInteractionState,
  visibleIds: ReadonlySet<string>,
): CatalogueInteractionState {
  const pinnedId =
    state.pinnedId && visibleIds.has(state.pinnedId) ? state.pinnedId : null
  const previewId =
    state.previewId && visibleIds.has(state.previewId) ? state.previewId : null

  return {
    pinnedId,
    previewId,
    source: pinnedId || previewId ? state.source : null,
  }
}

/** الروابط والأزرار تنفّذ فعلها ولا تغيّر تثبيت البطاقة المحيطة. */
export function isInteractiveCatalogueTarget(
  target: EventTarget | null,
): boolean {
  const candidate = target as (EventTarget & {
    closest?: (selectors: string) => Element | null
  }) | null

  return Boolean(
    candidate?.closest?.(
      'a, button, input, select, textarea, [role="button"]',
    ),
  )
}
