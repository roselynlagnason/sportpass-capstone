// The four scanning times: time-in from/to and time-out from/to.
export type ScanWindows = { inStart: string; inEnd: string; outStart: string; outEnd: string };

export const EMPTY_WINDOWS: ScanWindows = { inStart: "", inEnd: "", outStart: "", outEnd: "" };

const style = {
  background: "var(--input-background)",
  borderColor: "var(--border)",
  color: "var(--foreground)",
};

export function ScanWindowsFields({
  value,
  onChange,
  idPrefix,
}: {
  value: ScanWindows;
  onChange: (v: ScanWindows) => void;
  idPrefix: string;
}) {
  const field = (key: keyof ScanWindows, label: string) => (
    <div>
      <label htmlFor={`${idPrefix}-${key}`} className="text-xs text-muted-foreground mb-1 block">{label}</label>
      <input
        id={`${idPrefix}-${key}`}
        type="time"
        value={value[key]}
        onChange={(e) => onChange({ ...value, [key]: e.target.value })}
        className="w-full px-3 py-2 rounded-xl border text-sm outline-none"
        style={style}
      />
    </div>
  );
  return (
    <div className="space-y-2">
      <p className="text-sm font-semibold text-foreground">Time-in scanning</p>
      <div className="grid grid-cols-2 gap-2">
        {field("inStart", "From")}
        {field("inEnd", "To")}
      </div>
      <p className="text-sm font-semibold text-foreground pt-1">Time-out scanning</p>
      <div className="grid grid-cols-2 gap-2">
        {field("outStart", "From")}
        {field("outEnd", "To")}
      </div>
    </div>
  );
}

// "" -> null for the server.
export const windowsBody = (w: ScanWindows) => ({
  time_in_start: w.inStart || null,
  time_in_end: w.inEnd || null,
  time_out_start: w.outStart || null,
  time_out_end: w.outEnd || null,
});

export const windowsSet = (w: ScanWindows) => Boolean(w.inStart && w.inEnd && w.outStart && w.outEnd);
