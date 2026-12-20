import { Inbox } from "lucide-react";
import type { ReactNode } from "react";

export function EmptyState({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#D0D5DD] bg-white px-6 py-14 text-center">
      <div className="grid size-11 place-items-center rounded-full bg-[#F5F3FF] text-[#6D28D9]">
        <Inbox className="size-5" />
      </div>
      <h3 className="mt-4 text-base font-semibold text-[#12141A]">{title}</h3>
      <p className="mt-1 max-w-md text-sm leading-6 text-[#667085]">{body}</p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function LoadingBlock({ label = "Loading financial data…" }: { label?: string }) {
  return (
    <div className="grid gap-3" aria-live="polite">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 6 }, (_, index) => (
          <div key={index} className="h-[118px] animate-pulse rounded-xl border border-[#E6E8EF] bg-white" />
        ))}
      </div>
      <p className="dash-muted">{label}</p>
    </div>
  );
}

export function ErrorNote({ message }: { message: string }) {
  return <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{message}</div>;
}

export function Pagination({
  page,
  pageCount,
  total,
  onPage,
}: {
  page: number;
  pageCount: number;
  total: number;
  onPage: (page: number) => void;
}) {
  if (total === 0) return null;
  return (
    <div className="flex items-center justify-between gap-3 pt-3 text-sm text-[#667085]">
      <span>
        {total} record{total === 1 ? "" : "s"}
      </span>
      <div className="flex items-center gap-2">
        <button type="button" className="rounded-lg border border-[#D0D5DD] bg-white px-3 py-1.5 disabled:opacity-40" disabled={page === 0} onClick={() => onPage(page - 1)}>
          Previous
        </button>
        <span>
          {page + 1} / {pageCount}
        </span>
        <button
          type="button"
          className="rounded-lg border border-[#D0D5DD] bg-white px-3 py-1.5 disabled:opacity-40"
          disabled={page + 1 >= pageCount}
          onClick={() => onPage(page + 1)}
        >
          Next
        </button>
      </div>
    </div>
  );
}
