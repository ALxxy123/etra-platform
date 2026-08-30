import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  type FocusEvent as ReactFocusEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react'
import {
  EMPTY_CATALOGUE_INTERACTION,
  catalogueInteractionReducer,
  isInteractiveCatalogueTarget,
  reconcileCatalogueState,
} from './productCatalogue'

export function useInteractiveCatalogue(visibleIds: string[]) {
  const rootRef = useRef<HTMLDivElement>(null)
  const [state, dispatch] = useReducer(
    catalogueInteractionReducer,
    EMPTY_CATALOGUE_INTERACTION,
  )
  const visibleKey = visibleIds.join('\u0000')
  const visible = useMemo(
    () => new Set(visibleKey ? visibleKey.split('\u0000') : []),
    [visibleKey],
  )

  useEffect(() => {
    const next = reconcileCatalogueState(state, visible)
    if (
      next.pinnedId !== state.pinnedId ||
      next.previewId !== state.previewId
    ) {
      dispatch({ type: 'clear' })
      if (next.pinnedId) dispatch({ type: 'pin', id: next.pinnedId })
      if (next.previewId) dispatch({ type: 'preview', id: next.previewId })
    }
  }, [state, visible])

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (
        rootRef.current &&
        !rootRef.current.contains(event.target as Node | null)
      ) {
        dispatch({ type: 'clear' })
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') dispatch({ type: 'clear' })
    }
    const onResize = () => dispatch({ type: 'preview', id: null })

    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    window.addEventListener('resize', onResize)

    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('resize', onResize)
    }
  }, [])

  const cardProps = useCallback(
    (id: string) => ({
      isExpanded:
        state.pinnedId === id ||
        (state.pinnedId === null && state.previewId === id),
      isPinned: state.pinnedId === id,
      onPointerEnter: () => dispatch({ type: 'preview', id }),
      onPointerLeave: () => dispatch({ type: 'preview', id: null }),
      onFocus: () => dispatch({ type: 'preview', id }),
      onBlur: (event: ReactFocusEvent<HTMLElement>) => {
        if (
          !event.currentTarget.contains(event.relatedTarget as Node | null)
        ) {
          dispatch({ type: 'preview', id: null })
        }
      },
      onCardClick: (event: ReactMouseEvent<HTMLElement>) => {
        if (!isInteractiveCatalogueTarget(event.target)) {
          dispatch({ type: 'pin', id })
        }
      },
      onToggle: () => dispatch({ type: 'pin', id }),
    }),
    [state],
  )

  return {
    rootRef,
    pinnedId: state.pinnedId,
    previewId: state.previewId,
    cardProps,
  }
}
