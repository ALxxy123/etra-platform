export type LabPage<T> = {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};
export function Pagination({
  page,
  totalPages,
  total,
  onPage,
  busy = false,
}: {
  page: number;
  totalPages: number;
  total: number;
  onPage: (page: number) => void;
  busy?: boolean;
}) {
  return (
    <nav className="gl-pagination" aria-label="صفحات اللابات">
      <button disabled={busy || page <= 1} onClick={() => onPage(page - 1)}>
        السابق
      </button>
      <span role="status">
        صفحة {page} من {Math.max(1, totalPages)} · {total} عنصرًا
      </span>
      <button
        disabled={busy || page >= totalPages}
        onClick={() => onPage(page + 1)}
      >
        التالي
      </button>
    </nav>
  );
}
