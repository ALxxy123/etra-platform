/** نتيجة مقسّمة لصفحات — عقد موحّد لكل الـ list endpoints */
export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

/** معاملات الترقيم القياسية */
export interface PaginationParams {
  page: number;
  pageSize: number;
}

export function buildPaginatedResult<T>(
  items: T[],
  total: number,
  page: number,
  pageSize: number,
): PaginatedResult<T> {
  return { items, total, page, pageSize, totalPages: Math.ceil(total / pageSize) };
}
