export type ResourceState<T> =
  | { status: 'loading'; data: T; error: null }
  | { status: 'success'; data: T; error: null }
  | { status: 'empty'; data: T; error: null }
  | { status: 'error'; data: T; error: string }

export function resourceLoading<T>(data: T): ResourceState<T> {
  return { status: 'loading', data, error: null }
}

export function resourceSuccess<T>(
  data: T,
  isEmpty: (value: T) => boolean,
): ResourceState<T> {
  return isEmpty(data)
    ? { status: 'empty', data, error: null }
    : { status: 'success', data, error: null }
}

export function resourceFailure<T>(data: T, error: string): ResourceState<T> {
  return { status: 'error', data, error }
}
