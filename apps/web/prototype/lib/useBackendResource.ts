import { useCallback, useEffect, useState } from 'react'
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
  const [retryKey, setRetryKey] = useState(0)
  const [state, setState] = useState<ResourceState<T>>(() => resourceLoading(initial))
  const retry = useCallback(() => setRetryKey((key) => key + 1), [])

  useEffect(() => {
    let cancelled = false
    if (!path) {
      setState(resourceSuccess(initial, isEmpty))
      return () => {
        cancelled = true
      }
    }

    setState(resourceLoading(initial))
    backendGet<T>(path, auth)
      .then((data) => {
        if (!cancelled) setState(resourceSuccess(data, isEmpty))
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setState(
            resourceFailure(
              initial,
              backendErrorMessage(error, errorMessage),
              error instanceof BackendError ? error.status : null,
            ),
          )
        }
      })

    return () => {
      cancelled = true
    }
  }, [auth, errorMessage, initial, isEmpty, path, retryKey])

  return { ...state, retry }
}
