import { type ReactNode } from "react";
import { cn, colorClasses, type ColorToken } from "../lib/utils";

/** A quiet status label. The tone is the state's, never decoration. */
export function Pill({ tone, children, className, title }: { tone: ColorToken; children: ReactNode; className?: string; title?: string }) {
  const c = colorClasses(tone);
  return (
    <span title={title} className={cn("inline-flex h-5 shrink-0 items-center rounded-full px-2 text-[0.75rem] font-medium leading-5", c.bg, c.text, className)}>
      {children}
    </span>
  );
}

/** Sticky page toolbar: the title left (with a quiet detail), actions right. */
export function PageHeader({ title, meta, children }: { title: ReactNode; meta?: ReactNode; children?: ReactNode }) {
  return (
    <header className="flex min-h-14 shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border px-4 py-2.5 md:px-6">
      <div className="flex min-w-0 items-baseline gap-2.5">
        <h1 className="truncate text-[1.375rem] font-semibold tracking-[-0.01em]">{title}</h1>
        {meta !== undefined && <span className="tabular truncate text-[0.8125rem] text-muted-foreground">{meta}</span>}
      </div>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </header>
  );
}

/** Borderless empty state: one line and at most one action. */
export function EmptyState({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-12 text-center">
      <p className="max-w-md text-muted-foreground">{title}</p>
      {action}
    </div>
  );
}

/** A section heading inside a page. */
export function SectionTitle({ children, action, hint }: { children: ReactNode; action?: ReactNode; hint?: ReactNode }) {
  return (
    <div className="flex items-end justify-between gap-3">
      <div>
        <h2 className="text-sm font-medium">{children}</h2>
        {hint && <p className="mt-0.5 text-[0.8125rem] text-muted-foreground">{hint}</p>}
      </div>
      {action}
    </div>
  );
}

/** The scrolling body of a page. */
export function PageBody({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("flex min-h-0 flex-1 flex-col gap-8 overflow-y-auto px-4 py-6 md:px-6", className)}>{children}</div>;
}

/** A plain data table: the header row, then rows. Columns size to their content. */
export function DataTable({ head, children }: { head: ReactNode[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <table className="w-full text-sm">
        <thead className="bg-muted/50 text-left text-[0.8125rem] text-muted-foreground">
          <tr>{head.map((h, i) => <th key={i} className="whitespace-nowrap px-3 py-2 font-medium">{h}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-border">{children}</tbody>
      </table>
    </div>
  );
}

export const Td = ({ children, className }: { children?: ReactNode; className?: string }) => <td className={cn("px-3 py-2 align-top", className)}>{children}</td>;

/** One number with its label. */
export function Stat({ label, value, detail }: { label: string; value: ReactNode; detail?: ReactNode }) {
  return (
    <div className="flex min-w-36 flex-col gap-1 rounded-lg border border-border px-4 py-3">
      <span className="text-[0.8125rem] text-muted-foreground">{label}</span>
      <span className="tabular text-2xl font-semibold tracking-[-0.01em]">{value}</span>
      {detail && <span className="text-[0.8125rem] text-muted-foreground">{detail}</span>}
    </div>
  );
}

export const pct = (n: number, of: number) => (of ? `${Math.round((n / of) * 100)}%` : "–");
export const when = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "–");

export const KIND_LABEL: Record<string, string> = { category: "Category words", buyer: "Buyer words", branded: "Branded" };
export const KIND_TONE: Record<string, ColorToken> = { category: "c2", buyer: "c5", branded: "slate" };
