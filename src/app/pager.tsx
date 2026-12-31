"use client";

import { useState } from "react";

const PAGE_SIZE = 50;

export function usePager<Row>(rows: Row[]) {
  const [requested, setPage] = useState(0);
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const page = Math.min(requested, pageCount - 1);
  return { visible: rows.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE), page, pageCount, setPage };
}

export function Pager({ page, pageCount, onPage, busy }: { page: number; pageCount: number; onPage: (page: number) => void; busy?: boolean }) {
  if (pageCount <= 1) return null;
  return <nav className="flex items-center justify-center gap-3 py-3 text-xs" aria-label="صفحات الجدول">
    <button type="button" className="secondary-button" disabled={busy || page === 0} onClick={() => onPage(page - 1)}>السابق</button>
    <span>صفحة {page + 1} من {pageCount}</span>
    <button type="button" className="secondary-button" disabled={busy || page >= pageCount - 1} onClick={() => onPage(page + 1)}>التالي</button>
  </nav>;
}
