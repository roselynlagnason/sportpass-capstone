import { useRef, useState } from "react";
import { Camera, Pencil, X } from "lucide-react";
import { apiFetch, API_BASE } from "../lib/api";

// Students edit their own email, contact number and profile photo.
// Name, student ID and year level can only be changed by an administrator.
const SCHOOL_DOMAIN = "cec.edu.ph";
const PH_MOBILE_RE = /^(09|\+639)\d{9}$/;
const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];

const inputStyle = {
  background: "var(--input-background)",
  borderColor: "var(--border)",
  color: "var(--foreground)",
};

interface EditableUser {
  email: string;
  contact?: string;
  profile_photo?: string | null;
  first_name?: string;
  last_name?: string;
}

export function EditProfileButton({
  user,
  onSaved,
}: {
  user: EditableUser;
  onSaved: (changes: Partial<EditableUser>) => void;
}) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState(user.email || "");
  const [contact, setContact] = useState(user.contact || "");
  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const currentPhoto = user.profile_photo ? `${API_BASE}/uploads/${user.profile_photo}` : null;

  const openForm = () => {
    setEmail(user.email || "");
    setContact(user.contact || "");
    setPhoto(null);
    setPreview(null);
    setError("");
    setOpen(true);
  };

  const pickPhoto = (file: File | undefined) => {
    setError("");
    if (!file) return;
    if (!PHOTO_TYPES.includes(file.type)) {
      setError("The photo must be a JPG, PNG or WebP image.");
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setError("The photo must be 2 MB or smaller.");
      return;
    }
    setPhoto(file);
    setPreview(URL.createObjectURL(file));
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    const cleanEmail = email.trim().toLowerCase();
    const cleanContact = contact.replace(/[\s-]/g, "");

    if (!cleanEmail.endsWith(`@${SCHOOL_DOMAIN}`)) {
      setError(`Use your school email address (ending in @${SCHOOL_DOMAIN}).`);
      return;
    }
    if (!PH_MOBILE_RE.test(cleanContact)) {
      setError("Enter an 11-digit mobile number, like 09171234567.");
      return;
    }

    const form = new FormData();
    if (cleanEmail !== (user.email || "").toLowerCase()) form.append("email", cleanEmail);
    if (cleanContact !== (user.contact || "")) form.append("contact", cleanContact);
    if (photo) form.append("profile_photo", photo);
    if ([...form.keys()].length === 0) {
      setOpen(false);
      return;
    }

    try {
      setSaving(true);
      const res = await apiFetch("/api/auth/me/profile", { method: "PUT", body: form });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.message || "Could not update your profile.");
        return;
      }
      onSaved(data.user || {});
      setOpen(false);
    } catch {
      setError("Cannot connect to server.");
    } finally {
      setSaving(false);
    }
  };

  const shown = preview || currentPhoto;

  return (
    <>
      <button
        type="button"
        onClick={openForm}
        className="w-full mt-2 flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border text-sm font-semibold"
        style={{ borderColor: "var(--border)", color: "var(--primary)" }}
      >
        <Pencil size={15} /> Edit Profile
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: "rgba(0,0,0,0.5)" }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-profile-title"
        >
          <form
            onSubmit={save}
            className="w-full max-w-md rounded-2xl p-6 border max-h-[90vh] overflow-y-auto"
            style={{ background: "var(--card)", borderColor: "var(--border)" }}
          >
            <div className="flex items-center mb-1">
              <h3 id="edit-profile-title" className="font-heading font-bold text-foreground">Edit Profile</h3>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="ml-auto text-muted-foreground hover:text-foreground">
                <X size={18} />
              </button>
            </div>
            <p className="text-xs text-muted-foreground mb-5">
              Your name, Student ID and year level can only be changed by an administrator.
            </p>

            <div className="flex flex-col items-center mb-5">
              <div className="w-24 h-24 rounded-full overflow-hidden flex items-center justify-center text-white text-2xl font-bold" style={{ background: "var(--accent)" }}>
                {shown ? (
                  <img src={shown} alt="Profile photo" className="w-full h-full object-cover" />
                ) : (
                  `${user.first_name?.[0] || ""}${user.last_name?.[0] || ""}`.toUpperCase() || "ST"
                )}
              </div>
              <input
                ref={fileRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => pickPhoto(e.target.files?.[0])}
              />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="mt-3 flex items-center gap-2 text-sm font-semibold"
                style={{ color: "var(--primary)" }}
              >
                <Camera size={15} /> Change photo
              </button>
              <p className="text-xs text-muted-foreground mt-1">JPG, PNG or WebP, up to 2 MB</p>
            </div>

            <div className="space-y-3">
              <div>
                <label htmlFor="edit-email" className="text-sm font-semibold text-foreground mb-1.5 block">School email</label>
                <input id="edit-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="w-full px-4 py-2.5 rounded-xl border text-sm outline-none" style={inputStyle} />
                <p className="text-xs text-muted-foreground mt-1">You will use this email to log in.</p>
              </div>
              <div>
                <label htmlFor="edit-contact" className="text-sm font-semibold text-foreground mb-1.5 block">Contact number</label>
                <input id="edit-contact" inputMode="tel" value={contact} onChange={(e) => setContact(e.target.value)} placeholder="09171234567" className="w-full px-4 py-2.5 rounded-xl border text-sm outline-none" style={inputStyle} />
              </div>
            </div>

            {error && <p className="text-sm mt-3" style={{ color: "#EF4444" }}>{error}</p>}

            <div className="flex gap-3 mt-5">
              <button type="button" onClick={() => setOpen(false)} className="flex-1 px-4 py-2.5 rounded-xl border text-sm font-semibold" style={{ borderColor: "var(--border)", color: "var(--foreground)" }}>
                Cancel
              </button>
              <button type="submit" disabled={saving} className="flex-1 px-4 py-2.5 rounded-xl text-sm font-semibold text-white disabled:opacity-60" style={{ background: "var(--primary)" }}>
                {saving ? "Saving..." : "Save Changes"}
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
