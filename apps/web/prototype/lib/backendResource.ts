export type ResourceState<T> =
  | { status: 'loading'; data: T; error: null; errorStatus: null }
  | { status: 'success'; data: T; error: null; errorStatus: null }
  | { status: 'empty'; data: T; error: null; errorStatus: null }
  | { status: 'error'; data: T; error: string; errorStatus: number | null }

export function resourceLoading<T>(data: T): ResourceState<T> {
  return { status: 'loading', data, error: null, errorStatus: null }
}

export function resourceSuccess<T>(
  data: T,
  isEmpty: (value: T) => boolean,
): ResourceState<T> {
  return isEmpty(data)
    ? { status: 'empty', data, error: null, errorStatus: null }
    : { status: 'success', data, error: null, errorStatus: null }
}

export function resourceFailure<T>(
  data: T,
  error: string,
  errorStatus: number | null = null,
): ResourceState<T> {
  return { status: 'error', data, error, errorStatus }
}
