import { useEffect, useState } from "react";
import { ArrowUpCircle, RotateCcw } from "lucide-react";
import { apiFetch } from "../lib/api";
import { alertDialog, confirmDialog } from "../lib/dialog";

// Head administrator only: move every student up one year level at the
// start of a school year, with an undo for the last promotion.
const STEPS = [
  { from: "1st Year", to: "2nd Year" },
  { from: "2nd Year", to: "3rd Year" },
  { from: "3rd Year", to: "4th Year" },
];

interface Preview {
  counts: Record<string, number>;
  last: { at: string; moved: number } | null;
}

export function YearPromotion() {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      const res = await apiFetch("/api/year-levels/preview");
      const data = await res.json();
      if (!res.ok) throw new Error(data.message);
      setPreview(data);
      setError("");
    } catch (e: any) {
      setError(e?.message || "Cannot load the year levels.");
    }
  };

  useEffect(() => {
    load();
  }, []);

  const count = (y: string) => preview?.counts?.[y] || 0;
  const toMove = STEPS.reduce((s, st) => s + count(st.from), 0);

  const promote = async () => {
    const ok = await confirmDialog({
      title: "Promote all students?",
      message: `${toMove} student${toMove === 1 ? "" : "s"} will move up one year level (1st to 2nd, 2nd to 3rd, 3rd to 4th). 4th Year students stay 4th Year. Points, attendance and fines are not changed.`,
      confirmText: "Promote",
      tone: "warning",
    });
    if (!ok) return;
    setBusy(true);
    try {
      const res = await apiFetch("/api/year-levels/promote", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      await alertDialog(data.message || (res.ok ? "Done." : "Could not promote the students."), {
        tone: res.ok ? "success" : "error",
      });
    } catch {
      await alertDialog("Cannot connect to server.", { tone: "error" });
    } finally {
      setBusy(false);
      load();
    }
  };

  const undo = async () => {
    const ok = await confirmDialog({
      title: "Undo the last promotion?",
      message: "Students moved by the last promotion go back to their previous year level. Students whose year level was edited since then are left as they are.",
      confirmText: "Undo",
      tone: "danger",
    });
    if (!ok) return;
    setBusy(true);
    try {
      const res = await apiFetch("/api/year-levels/undo", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      await alertDialog(data.message || (res.ok ? "Done." : "Could not undo the promotion."), {
        tone: res.ok ? "success" : "error",
      });
    } catch {
      await alertDialog("Cannot connect to server.", { tone: "error" });
    } finally {
      setBusy(false);
      load();
    }
  };

  if (error) return <p className="text-sm" style={{ color: "#EF4444" }}>{error}</p>;
  if (!preview) return <p className="text-sm text-muted-foreground">Loading...</p>;

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Use this at the start of a new school year. Every student moves up one year level at the same time; 4th Year students stay 4th Year (remove graduates in Student Management).
      </p>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {STEPS.map((s) => (
          <div key={s.from} className="flex items-center justify-between rounded-xl px-4 py-3" style={{ background: "var(--muted)" }}>
            <span className="text-sm text-foreground">{s.from} → {s.to}</span>
            <span className="text-sm font-bold text-foreground">{count(s.from)}</span>
          </div>
        ))}
        <div className="flex items-center justify-between rounded-xl px-4 py-3" style={{ background: "var(--muted)" }}>
          <span className="text-sm text-muted-foreground">4th Year (stays)</span>
          <span className="text-sm font-bold text-muted-foreground">{count("4th Year")}</span>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        <button
          type="button"
          onClick={promote}
          disabled={busy || toMove === 0}
          className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold text-white disabled:opacity-50"
          style={{ background: "var(--primary)" }}
        >
          <ArrowUpCircle size={16} /> Promote {toMove} student{toMove === 1 ? "" : "s"}
        </button>

        {preview.last && (
          <button
            type="button"
            onClick={undo}
            disabled={busy}
            className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border text-sm font-semibold disabled:opacity-50"
            style={{ borderColor: "var(--border)", color: "var(--foreground)" }}
          >
            <RotateCcw size={16} /> Undo last promotion
          </button>
        )}
      </div>

      {preview.last && (
        <p className="text-xs text-muted-foreground">
          Last promotion: {new Date(preview.last.at).toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short" })} · {preview.last.moved} student{preview.last.moved === 1 ? "" : "s"} moved.
        </p>
      )}
    </div>
  );
}
