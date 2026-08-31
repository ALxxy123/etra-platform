import { useCallback, useEffect, useRef, useState } from 'react'
import { BackendError, backendErrorMessage, backendGet } from './backendClient'
import {
  resourceFailure,
  resourceFromRaw,
  resourceLoading,
  resourceSuccess,
  type ResourceState,
} from './backendResource'

export function useBackendResource<T>(params: {
  path: string | null
  initial: T
  auth?: boolean
  isEmpty: (value: T) => boolean
  /**
   * تحويل نقيّ للجسم الوارد قبل تسليمه للشاشة — لمسارات الخادم المُرقَّمة.
   * المنطق نفسه في `resourceFromRaw`، وهناك تُختبر.
   */
  select?: (raw: unknown) => T
  errorMessage: string
}): ResourceState<T> & { retry: () => void } {
  const { path, initial, auth = true, isEmpty, select, errorMessage } = params
  const initialRef = useRef(initial)
  const isEmptyRef = useRef(isEmpty)
  const selectRef = useRef(select)
  const errorMessageRef = useRef(errorMessage)
  initialRef.current = initial
  isEmptyRef.current = isEmpty
  selectRef.current = select
  errorMessageRef.current = errorMessage
  const [retryKey, setRetryKey] = useState(0)
  const [state, setState] = useState<ResourceState<T>>(() =>
    resourceLoading(initial),
  )
  const retry = useCallback(() => setRetryKey((key) => key + 1), [])

  useEffect(() => {
    let cancelled = false
    if (!path) {
      setState(resourceSuccess(initialRef.current, isEmptyRef.current))
      return () => {
        cancelled = true
      }
    }

    setState(resourceLoading(initialRef.current))
    backendGet<unknown>(path, auth)
      .then((raw) => {
        if (!cancelled) {
          setState(resourceFromRaw(raw, isEmptyRef.current, selectRef.current))
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setState(
            resourceFailure(
              initialRef.current,
              backendErrorMessage(error, errorMessageRef.current),
              error instanceof BackendError ? error.status : null,
            ),
          )
        }
      })

    return () => {
      cancelled = true
    }
  }, [auth, path, retryKey])

  return { ...state, retry }
}
