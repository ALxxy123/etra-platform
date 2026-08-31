export type ResourceState<T> =
  | { status: 'loading'; data: T; error: null; errorStatus: null }
  | { status: 'success'; data: T; error: null; errorStatus: null }
  | { status: 'empty'; data: T; error: null; errorStatus: null }
  | { status: 'error'; data: T; error: string; errorStatus: number | null }
  | { status: 'unauthorized'; data: T; error: string; errorStatus: 401 }
  | { status: 'forbidden'; data: T; error: string; errorStatus: 403 }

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

/**
 * يبني حالة نجاح من الجسم الوارد من الخادم، بتحويل اختياري قبله.
 *
 * `select` وُجد لمسارات الخادم المُرقَّمة: هي تُعيد `{ items, … }` بينما
 * تتعامل الشاشة مع مصفوفة. وضْعُ التحويل هنا — لا في كل شاشة — يعني أنه
 * لا يُنسى في واحدة، وأنه يُختبر كدالّة نقيّة بلا تركيب React.
 */
export function resourceFromRaw<T>(
  raw: unknown,
  isEmpty: (value: T) => boolean,
  select?: (raw: unknown) => T,
): ResourceState<T> {
  return resourceSuccess(select ? select(raw) : (raw as T), isEmpty)
}

export function resourceFailure<T>(
  data: T,
  error: string,
  errorStatus: number | null = null,
): ResourceState<T> {
  if (errorStatus === 401) {
    return { status: 'unauthorized', data, error, errorStatus }
  }
  if (errorStatus === 403) {
    return { status: 'forbidden', data, error, errorStatus }
  }
  return { status: 'error', data, error, errorStatus }
}
