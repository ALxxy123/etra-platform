import { useCallback, useEffect, useRef, useState } from 'react'
import { BackendError, backendErrorMessage, backendGet } from './backendClient'
import {
  resourceFailure,
  resourceLoading,
  resourceSuccess,
  type ResourceState,
} from './backendResource'

export function useBackendResource<T>(params: {
  path: string | null
  initial: T
  auth?: boolean
  isEmpty: (value: T) => boolean
  errorMessage: string
}): ResourceState<T> & { retry: () => void } {
  const { path, initial, auth = true, isEmpty, errorMessage } = params
  const initialRef = useRef(initial)
  const isEmptyRef = useRef(isEmpty)
  const errorMessageRef = useRef(errorMessage)
  initialRef.current = initial
  isEmptyRef.current = isEmpty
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
    backendGet<T>(path, auth)
      .then((data) => {
        if (!cancelled) setState(resourceSuccess(data, isEmptyRef.current))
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
