import { useEffect, useState } from "react";
import { ShieldCheck, UserPlus, ArrowUpCircle, Trash2, Eye, EyeOff } from "lucide-react";
import { apiFetch } from "../lib/api";
import { confirmDialog } from "../lib/dialog";

// Officers are admin accounts: they log in to the admin side of SPORTPASS.
interface Officer {
  user_id: number;
  email: string;
  created_at: string;
  student_id: string | null;
  first_name: string | null;
  last_name: string | null;
  is_self: boolean;
  is_head?: boolean;
}

type Msg = { ok: boolean; text: string } | null;

const inputStyle = {
  background: "var(--input-background)",
  borderColor: "var(--border)",
  color: "var(--foreground)",
};
const card = { background: "var(--card)", borderColor: "var(--border)" };

function Message({ msg }: { msg: Msg }) {
  if (!msg) return null;
  return (
    <p className="text-sm mt-3" style={{ color: msg.ok ? "#059669" : "#EF4444" }}>
      {msg.text}
    </p>
  );
}

export function Officers() {
  const [officers, setOfficers] = useState<Officer[]>([]);
  const [loading, setLoading] = useState(true);
  const [listMsg, setListMsg] = useState<Msg>(null);
  const [denied, setDenied] = useState(false);

  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [createMsg, setCreateMsg] = useState<Msg>(null);
  const [creating, setCreating] = useState(false);

  const [promoteEmail, setPromoteEmail] = useState("");
  const [promoteMsg, setPromoteMsg] = useState<Msg>(null);
  const [promoting, setPromoting] = useState(false);

  const load = async () => {
    try {
      const res = await apiFetch("/api/officers");
      const data = await res.json();
      if (res.status === 403) {
        setDenied(true);
        return;
      }
      if (!res.ok) throw new Error(data.message);
      setOfficers(data);
    } catch (e: any) {
      setListMsg({ ok: false, text: e?.message || "Cannot load officers." });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const send = async (path: string, method: string, body?: object) => {
    const res = await apiFetch(path, {
      method,
      headers: { "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, text: data.message || (res.ok ? "Done." : "Something went wrong.") };
  };

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setCreateMsg(null);
    try {
      const r = await send("/api/officers", "POST", { email: newEmail, password: newPassword });
      setCreateMsg(r);
      if (r.ok) {
        setNewEmail("");
        setNewPassword("");
        load();
      }
    } catch {
      setCreateMsg({ ok: false, text: "Cannot connect to server." });
    } finally {
      setCreating(false);
    }
  };

  const promote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!(await confirmDialog({
      title: "Make this account an officer?",
      message: `${promoteEmail} will open the admin side and can manage students, activities, attendance and fines. If it's a student account, it loses the student pages (own QR, activity scanner) until officer access is removed.`,
      confirmText: "Make Officer",
      tone: "warning",
    }))) return;
    setPromoting(true);
    setPromoteMsg(null);
    try {
      const r = await send("/api/officers/promote", "POST", { email: promoteEmail });
      setPromoteMsg(r);
      if (r.ok) {
        setPromoteEmail("");
        load();
      }
    } catch {
      setPromoteMsg({ ok: false, text: "Cannot connect to server." });
    } finally {
      setPromoting(false);
    }
  };

  const remove = async (o: Officer) => {
    const what = o.student_id
      ? `${o.email} will go back to being a student.`
      : `The officer account ${o.email} will be deleted. This can't be undone.`;
    if (!(await confirmDialog({ title: "Remove officer access?", message: what, confirmText: "Remove", tone: "danger" }))) return;
    try {
      const r = await send(`/api/officers/${o.user_id}/remove`, "PUT");
      setListMsg(r);
      if (r.ok) load();
    } catch {
      setListMsg({ ok: false, text: "Cannot connect to server." });
    }
  };

  if (denied) {
    return (
      <div className="rounded-2xl p-5 border" style={card}>
        <div className="flex items-center gap-2 mb-2">
          <ShieldCheck size={16} style={{ color: "var(--primary)" }} />
          <h3 className="font-heading font-bold text-foreground">Officers</h3>
        </div>
        <p className="text-sm text-muted-foreground">
          Only the head administrator can manage officer accounts.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-heading font-bold text-foreground text-xl">Officers</h2>
        <p className="text-muted-foreground text-sm">
          Officers log in to the admin side: they scan attendance, run activities and manage fines.
        </p>
      </div>

      {/* Current officers */}
      <div className="rounded-2xl p-5 border" style={card}>
        <div className="flex items-center gap-2 mb-3">
          <ShieldCheck size={16} style={{ color: "var(--primary)" }} />
          <h3 className="font-heading font-bold text-foreground">Current officers</h3>
        </div>
        {loading ? (
          <p className="text-sm text-muted-foreground">Loading...</p>
        ) : (
          <div className="divide-y" style={{ borderColor: "var(--border)" }}>
            {officers.map((o) => (
              <div key={o.user_id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground truncate">
                    {o.first_name ? `${o.first_name} ${o.last_name}` : o.email}
                    {o.is_self && <span className="ml-2 text-xs text-muted-foreground">(you)</span>}
                  </p>
                  <p className="text-xs text-muted-foreground truncate">
                    {o.email}
                    {o.student_id ? ` · Student ${o.student_id}` : " · Officer-only account"}
                  </p>
                </div>
                {!o.is_self && !o.is_head && (
                  <button
                    type="button"
                    onClick={() => remove(o)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-sm font-semibold border hover:opacity-90 self-start sm:self-auto"
                    style={{ borderColor: "#FCA5A5", color: "#DC2626" }}
                  >
                    <Trash2 size={14} /> Remove
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
        <Message msg={listMsg} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Create a new officer account */}
        <form onSubmit={create} className="rounded-2xl p-5 border" style={card}>
          <div className="flex items-center gap-2 mb-1">
            <UserPlus size={16} style={{ color: "var(--primary)" }} />
            <h3 className="font-heading font-bold text-foreground">Create a new officer account</h3>
          </div>
          <p className="text-xs text-muted-foreground mb-4">
            A separate login for officer work. The officer can keep their own student account.
          </p>
          <label htmlFor="off-email" className="text-sm font-semibold text-foreground mb-1.5 block">Email</label>
          <input id="off-email" type="email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)}
            placeholder="officer1@cec.edu.ph" className="w-full px-4 py-2.5 rounded-xl border text-sm outline-none mb-3" style={inputStyle} />
          <label htmlFor="off-pw" className="text-sm font-semibold text-foreground mb-1.5 block">Temporary password</label>
          <div className="relative">
            <input id="off-pw" type={showPw ? "text" : "password"} autoComplete="new-password" value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)} maxLength={64}
              className="w-full px-4 py-2.5 pr-11 rounded-xl border text-sm outline-none" style={inputStyle} />
            <button type="button" onClick={() => setShowPw((v) => !v)} aria-label={showPw ? "Hide password" : "Show password"}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground">
              {showPw ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
          <p className="text-xs text-muted-foreground mt-1.5">
            8+ characters with uppercase, lowercase, a number and a symbol. Ask the officer to change it after logging in.
          </p>
          <button type="submit" disabled={creating || !newEmail || !newPassword}
            className="mt-4 px-5 py-2.5 rounded-xl text-white text-sm font-bold hover:opacity-90 disabled:opacity-60"
            style={{ background: "var(--primary)" }}>
            {creating ? "Creating..." : "Create Officer"}
          </button>
          <Message msg={createMsg} />
        </form>

        {/* Promote an existing account */}
        <form onSubmit={promote} className="rounded-2xl p-5 border" style={card}>
          <div className="flex items-center gap-2 mb-1">
            <ArrowUpCircle size={16} style={{ color: "var(--primary)" }} />
            <h3 className="font-heading font-bold text-foreground">Make an existing account an officer</h3>
          </div>
          <p className="text-xs text-muted-foreground mb-4">
            For an officer who already registered. They keep their password and must log out and log in again.
          </p>
          <label htmlFor="off-promote" className="text-sm font-semibold text-foreground mb-1.5 block">Account email</label>
          <input id="off-promote" type="email" value={promoteEmail} onChange={(e) => setPromoteEmail(e.target.value)}
            placeholder="juan.delacruz@cec.edu.ph" className="w-full px-4 py-2.5 rounded-xl border text-sm outline-none" style={inputStyle} />
          <button type="submit" disabled={promoting || !promoteEmail}
            className="mt-4 px-5 py-2.5 rounded-xl text-white text-sm font-bold hover:opacity-90 disabled:opacity-60"
            style={{ background: "var(--primary)" }}>
            {promoting ? "Saving..." : "Make Officer"}
          </button>
          <Message msg={promoteMsg} />
        </form>
      </div>
    </div>
  );
}
