/** Who a job is assigned to: "MT", "EC". One look on every list of jobs. */
export function CodeChip({ code }: { code: string }) {
  return (
    <span className="inline-block shrink-0 rounded-md border border-brand-line bg-brand-soft px-1.5 py-0.5 text-[12px] font-bold leading-none tracking-wide text-brand">
      {code}
    </span>
  );
}
