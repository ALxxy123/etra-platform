export type DatedCatalogueItem = {
  id: string
  createdAt?: string | null
}

export type CatalogueInteractionState = {
  pinnedId: string | null
  previewId: string | null
}

export type CatalogueInteractionEvent =
  | { type: 'pin'; id: string }
  | { type: 'preview'; id: string | null }
  | { type: 'clear' }

export const EMPTY_CATALOGUE_INTERACTION: CatalogueInteractionState = {
  pinnedId: null,
  previewId: null,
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
  if (event.type === 'preview') return { ...state, previewId: event.id }

  return {
    pinnedId: state.pinnedId === event.id ? null : event.id,
    previewId: null,
  }
}

export function reconcileCatalogueState(
  state: CatalogueInteractionState,
  visibleIds: ReadonlySet<string>,
): CatalogueInteractionState {
  return {
    pinnedId:
      state.pinnedId && visibleIds.has(state.pinnedId)
        ? state.pinnedId
        : null,
    previewId:
      state.previewId && visibleIds.has(state.previewId)
        ? state.previewId
        : null,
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
