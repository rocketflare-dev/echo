/** A list held here shown a page at a time, for `PaginationControls`. */
export function pageOf<T>(all: readonly T[], wanted: number, pageSize: number) {
  const totalPages = Math.max(1, Math.ceil(all.length / pageSize))
  const page = Math.min(wanted, totalPages)
  return {
    items: all.slice((page - 1) * pageSize, page * pageSize),
    pagination: { page, pageSize, total: all.length, totalPages },
  }
}
