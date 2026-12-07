export const ITEMS_PAGE_SIZE = 10;

export type PageState = {
  currentPage: number;
  pageCount: number;
  hasPrevious: boolean;
  hasNext: boolean;
  previousOffset: number;
  nextOffset: number;
  startItem: number;
  endItem: number;
};

export function pageState(offset: number, limit: number, total: number, visibleCount: number): PageState {
  const safeLimit = Math.max(1, limit);
  const safeOffset = Math.max(0, offset);
  const safeTotal = Math.max(0, total);
  const pageCount = Math.max(1, Math.ceil(safeTotal / safeLimit));
  const currentPage = Math.min(pageCount, Math.floor(safeOffset / safeLimit) + 1);
  const hasPrevious = safeOffset > 0;
  const hasNext = safeOffset + safeLimit < safeTotal;
  const previousOffset = Math.max(0, safeOffset - safeLimit);
  const nextOffset = hasNext ? safeOffset + safeLimit : safeOffset;
  const startItem = visibleCount > 0 ? safeOffset + 1 : 0;
  const endItem = visibleCount > 0 ? safeOffset + visibleCount : 0;

  return {
    currentPage,
    pageCount,
    hasPrevious,
    hasNext,
    previousOffset,
    nextOffset,
    startItem,
    endItem,
  };
}
