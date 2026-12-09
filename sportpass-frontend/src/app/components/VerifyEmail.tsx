import { useEffect, useState } from "react";
import { MailCheck } from "lucide-react";
import { apiFetch } from "../lib/api";

type Result = { ok: boolean; message: string };

async function post(path: string, body: object): Promise<Result> {
  try {
    const res = await apiFetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, message: data.message || (res.ok ? "Done." : "Something went wrong.") };
  } catch {
    return { ok: false, message: "Can't reach the server. Check your internet connection." };
  }
}

// The 6-digit code box. `email` = login page (no session yet);
// no email = a logged-in student verifying from My Profile.
export function VerifyCodeBox({
  email,
  codeAlreadySent,
  onVerified,
}: {
  email?: string;
  codeAlreadySent?: boolean;
  onVerified: () => void;
}) {
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(!!codeAlreadySent);
  const [msg, setMsg] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(0);

  useEffect(() => {
    if (wait <= 0) return;
    const t = window.setTimeout(() => setWait((w) => w - 1), 1000);
    return () => window.clearTimeout(t);
  }, [wait]);

  const send = async () => {
    setBusy(true);
    const r = email
      ? await post("/api/auth/resend-code", { email })
      : await post("/api/auth/me/send-verification", {});
    setBusy(false);
    setMsg(r);
    if (r.ok) {
      setSent(true);
      setWait(60);
    }
  };

  const verify = async () => {
    setBusy(true);
    const r = email
      ? await post("/api/auth/verify-email", { email, code: code.trim() })
      : await post("/api/auth/me/verify-email", { code: code.trim() });
    setBusy(false);
    setMsg(r);
    if (r.ok) onVerified();
  };

  return (
    <div className="space-y-3">
      {sent && (
        <div className="flex gap-2">
          <input
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={code}
            onChange={(e) => {
              setCode(e.target.value.replace(/\D/g, ""));
              setMsg(null);
            }}
            placeholder="6-digit code"
            aria-label="Verification code"
            className="flex-1 min-w-0 px-4 py-2.5 rounded-xl border text-sm outline-none tracking-widest"
            style={{ background: "var(--input-background)", borderColor: "var(--border)", color: "var(--foreground)" }}
          />
          <button
            type="button"
            onClick={verify}
            disabled={busy || code.length !== 6}
            className="px-4 py-2.5 rounded-xl text-sm font-bold text-white disabled:opacity-50"
            style={{ background: "var(--primary)" }}
          >
            Verify
          </button>
        </div>
      )}

      <button
        type="button"
        onClick={send}
        disabled={busy || wait > 0}
        className="text-sm font-semibold disabled:opacity-50"
        style={{ color: "var(--primary)" }}
      >
        {wait > 0 ? `Resend code in ${wait}s` : sent ? "Resend code" : "Send me a code"}
      </button>

      {msg && (
        <p className="text-sm" style={{ color: msg.ok ? "#059669" : "#DC2626" }} role="status">
          {msg.message}
        </p>
      )}
    </div>
  );
}

// My Profile card: shown while the email is not verified and the
// administrators have turned verification on.
export function VerifyEmailCard() {
  const [status, setStatus] = useState<{ email: string; email_verified: boolean; verification_available: boolean } | null>(null);

  const load = async () => {
    try {
      const res = await apiFetch("/api/auth/me/email-status");
      if (res.ok) setStatus(await res.json());
    } catch {
      /* offline: show nothing */
    }
  };

  useEffect(() => {
    load();
    window.addEventListener("sportpass-user-changed", load);
    return () => window.removeEventListener("sportpass-user-changed", load);
  }, []);

  if (!status || status.email_verified || !status.verification_available) return null;

  return (
    <div className="rounded-2xl p-5 border" style={{ background: "#FFFBEB", borderColor: "#FDE68A" }}>
      <div className="flex items-center gap-2 mb-1">
        <MailCheck size={18} style={{ color: "#B45309" }} />
        <h3 className="font-heading font-bold" style={{ color: "#92400E" }}>Verify your email</h3>
      </div>
      <p className="text-sm mb-4" style={{ color: "#92400E" }}>
        Confirm that {status.email} is yours. We'll email you a 6-digit code.
      </p>
      <VerifyCodeBox
        onVerified={() => {
          try {
            const u = JSON.parse(localStorage.getItem("user") || "{}");
            localStorage.setItem("user", JSON.stringify({ ...u, email_verified: true }));
          } catch {
            /* private mode */
          }
          setStatus({ ...status, email_verified: true });
        }}
      />
    </div>
  );
}
