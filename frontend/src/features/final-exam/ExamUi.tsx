import type { ComponentProps, ReactNode } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export const gridFields = "grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-3";
export const disclosureClass =
  "flex cursor-pointer items-center gap-2 py-2 text-sm font-medium [&::-webkit-details-marker]:hidden before:content-['▸'] [details[open]>&]:before:content-['▾']";
const controlClass =
  "min-h-9 w-full min-w-0 rounded-md border border-input bg-background px-2.5 py-1.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40 disabled:opacity-50";

export function ExamHeader({
  title,
  meta,
  children,
}: {
  title: string;
  meta?: string;
  children?: ReactNode;
}) {
  return (
    <header className="flex min-w-0 flex-wrap items-start justify-between gap-2 border-b pb-3">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold tracking-tight wrap-anywhere">
          {title}
        </h1>
        {meta && (
          <p className="mt-0.5 text-sm wrap-anywhere text-muted-foreground">
            {meta}
          </p>
        )}
      </div>
      {children && (
        <div className="flex flex-wrap items-center gap-2">{children}</div>
      )}
    </header>
  );
}

export function ExamLoading({ label }: { label: string }) {
  return (
    <div className="flex flex-col gap-2" role="status" aria-label={label}>
      <Skeleton className="h-8 w-44" />
      <Skeleton className="h-24 w-full max-w-2xl" />
    </div>
  );
}

export function ActionLink({
  to,
  children,
  primary,
}: {
  to: string;
  children: ReactNode;
  primary?: boolean;
}) {
  return (
    <Button size="sm" variant={primary ? "default" : "outline"} asChild>
      <Link to={to}>{children}</Link>
    </Button>
  );
}

export function ExamSection({
  title,
  children,
  action,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <section className="flex min-w-0 flex-col gap-2 border-t pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
      {label}
      {children}
    </label>
  );
}
export function TextField({
  label,
  ...props
}: ComponentProps<typeof Input> & { label: string }) {
  return (
    <Field label={label}>
      <Input {...props} />
    </Field>
  );
}
export function Pick({
  label,
  className,
  children,
  ...props
}: ComponentProps<"select"> & { label: string }) {
  return (
    <Field label={label}>
      <select {...props} className={cn(controlClass, className)}>
        {children}
      </select>
    </Field>
  );
}
export function TextArea({ className, ...props }: ComponentProps<"textarea">) {
  return <textarea {...props} className={cn(controlClass, className)} />;
}
export function CheckField({ children, ...props }: ComponentProps<"input">) {
  return (
    <label className="flex w-fit items-center gap-2 text-sm">
      <input
        type="checkbox"
        className="size-4 shrink-0 accent-primary"
        {...props}
      />
      {children}
    </label>
  );
}
export function Message({
  children,
  error,
}: {
  children: ReactNode;
  error?: boolean;
}) {
  return (
    <p
      role={error ? "alert" : undefined}
      className={cn(
        "text-sm wrap-anywhere",
        error ? "text-destructive" : "text-muted-foreground",
      )}
    >
      {children}
    </p>
  );
}

const levels = [
  "New to topic",
  "Very weak",
  "Some familiarity",
  "Can explain basics",
  "Can solve typical problems",
  "Confident",
];

export function LevelOptions() {
  return (
    <>
      <option value="">Unspecified</option>
      {levels.map((label, index) => (
        <option value={index} key={label}>
          {index} · {label}
        </option>
      ))}
    </>
  );
}
