import { useState } from "react";
import { BookOpen, ChevronDown, ChevronUp } from "lucide-react";
import { getSettings } from "../lib/settings";

// A short guide on the dashboard. Open the first time; the student or
// officer can hide it, and this browser remembers the choice.
type Guide = { title: string; steps: string[] };

// The point values come from Settings, so the guide always matches them.
function studentGuides(): Guide[] {
  const s = getSettings();
  const join = Number(s.default_participation_points) || 0;
  const finish = Number(s.default_accomplishment_points) || 0;
  return [
    ...STUDENT_BASE,
    {
      title: "Participation and accomplishment points",
      steps: [
        `Participation points (usually ${join}): for joining an activity. Scan the activity's Participation QR when you take part.`,
        `Accomplishment points (usually ${finish}): for completing the activity or winning. Scan the Accomplishment QR when the officer shows it at the end.`,
        "Your total points = participation + accomplishment points from all activities.",
        "Your total decides your rank and your rewards. The exact points can differ per activity.",
      ],
    },
  ];
}

const STUDENT_BASE: Guide[] = [
  {
    title: "Attendance (time-in and time-out)",
    steps: [
      "On a sportfest day, open My QR Code.",
      "Show your QR code to an officer when you arrive (time-in) and again before you leave (time-out).",
      "Time-in and time-out are only scanned at set times. Check the announcement for each sportfest day; if you arrive after time-in closes, you can't time in.",
      "The code changes every few minutes, so show it live. A screenshot won't work.",
      "Each missed time-in or time-out is a ₱30 fine, and missing the whole day is ₱60.",
    ],
  },
  {
    title: "Activities (scanning)",
    steps: [
      "Time in first. You only earn points on a day you timed in.",
      "Open Activity Scanner, tap Start Scanning and point your camera at the QR code the officer shows.",
      "Each activity has two QR codes: Participation and Accomplishment (see below).",
      "No internet? Your scan is saved on your phone and sent automatically later.",
    ],
  },
  {
    title: "Your progress",
    steps: [
      "Your points, rank and completed activities show here and in your Sportfest Passport.",
      "See your fines and payments in My Fines, and announcements in Notifications.",
    ],
  },
];

const OFFICER: Guide[] = [
  {
    title: "Before the sportfest",
    steps: [
      "Add the sportfest dates in Sportfest Days.",
      "Create each activity in Activity Management on one of those dates.",
    ],
  },
  {
    title: "Attendance",
    steps: [
      "Open Attendance Monitoring and choose today's sportfest day.",
      "Scan each student's QR code: the first scan is time-in, the second is time-out.",
      "Scanning works without internet; the scans are sent automatically later.",
    ],
  },
  {
    title: "Activities and fines",
    steps: [
      "In Activity Management, open an activity's QR codes and show them to the students.",
      "Fines are computed automatically once the day is closed or over.",
      "In Fine Monitoring, use Mark as Paid for a full payment or Record Payment for part of it.",
    ],
  },
];

const KEY = "sportpass_guide_hidden";

export function HowToUse({ role }: { role: "student" | "admin" }) {
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(`${KEY}_${role}`) !== "1";
    } catch {
      return true;
    }
  });

  const toggle = () => {
    const next = !open;
    setOpen(next);
    try {
      localStorage.setItem(`${KEY}_${role}`, next ? "0" : "1");
    } catch {
      /* private mode */
    }
  };

  const guides = role === "student" ? studentGuides() : OFFICER;

  return (
    <div className="rounded-2xl border" style={{ background: "var(--card)", borderColor: "var(--border)" }}>
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className="w-full flex items-center gap-3 px-5 py-4 text-left"
      >
        <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ background: "#2563EB18", color: "#2563EB" }}>
          <BookOpen size={16} />
        </div>
        <div className="flex-1">
          <h3 className="font-heading font-bold text-foreground">How it works</h3>
          {!open && <p className="text-xs text-muted-foreground">Tap to show the quick guide</p>}
        </div>
        <span className="flex items-center gap-1 text-xs font-semibold" style={{ color: "var(--primary)" }}>
          {open ? <>Hide <ChevronUp size={14} /></> : <>Show <ChevronDown size={14} /></>}
        </span>
      </button>

      {open && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 px-5 pb-5">
          {guides.map((g) => (
            <div key={g.title} className="rounded-xl p-4" style={{ background: "var(--muted)" }}>
              <p className="text-sm font-bold text-foreground mb-2">{g.title}</p>
              <ol className="space-y-1.5">
                {g.steps.map((s, i) => (
                  <li key={i} className="flex gap-2 text-xs text-muted-foreground">
                    <span className="font-bold flex-shrink-0" style={{ color: "var(--primary)" }}>{i + 1}.</span>
                    <span>{s}</span>
                  </li>
                ))}
              </ol>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
