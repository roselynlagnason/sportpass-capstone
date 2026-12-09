const express = require("express");
const db = require("../db");
const { requireAdmin, selfOrAdmin } = require("../middleware/auth");
const settings = require("../lib/settings");
const mailer = require("../lib/mailer");

// Emails a notification to every student, 50 addresses per email (BCC, so
// students don't see each other's addresses). Runs after the response.
function emailStudents(title, message) {
  db.query(
    "SELECT u.email FROM users u JOIN students s ON s.user_id = u.user_id WHERE u.role = 'student'",
    async (err, rows) => {
      if (err) return console.log("Notification email skipped:", err.message);
      const emails = (rows || []).map((r) => r.email).filter(Boolean);
      for (let i = 0; i < emails.length; i += 50) {
        try {
          await mailer.sendMail({
            bcc: emails.slice(i, i + 50),
            subject: `SPORTPASS: ${title}`,
            text: `${message}\n\nOpen SPORTPASS to see all notifications: https://sportpass.duckdns.org:9182`,
          });
        } catch (mErr) {
          console.log("Notification email failed:", mErr.message);
        }
      }
    }
  );
}

const router = express.Router();

router.get("/:student_id", selfOrAdmin("student_id"), (req, res) => {
  const { student_id } = req.params;

  const sql = `
    SELECT 
      n.*,
      CASE WHEN nr.read_id IS NULL THEN 0 ELSE 1 END AS is_read
    FROM notifications n
    LEFT JOIN notification_reads nr
      ON n.notification_id = nr.notification_id
      AND nr.student_id = ?
    WHERE n.recipient_role IN ('all', 'student')
    ORDER BY n.created_at DESC
  `;

  db.query(sql, [student_id], (err, rows) => {
    if (err) return res.status(500).json({ message: "Database error" });
    res.json(rows);
  });
});

router.get("/", requireAdmin, (req, res) => {
  const sql = `
    SELECT *
    FROM notifications
    ORDER BY created_at DESC
  `;

  db.query(sql, (err, rows) => {
    if (err) return res.status(500).json({ message: "Database error" });
    res.json(rows);
  });
});

router.post("/", requireAdmin, (req, res) => {
  const { type, recipient_role } = req.body;
  const title = String(req.body.title || "").trim();
  const message = String(req.body.message || "").trim();

  if (!title || !message) {
    return res.status(400).json({ message: "Title and message are required" });
  }
  if (title.length > 150) {
    return res.status(400).json({ message: "The title is too long (150 characters at most)." });
  }
  if (message.length > 2000) {
    return res.status(400).json({ message: "The message is too long (2,000 characters at most)." });
  }
  const types = ["activity", "reminder", "ranking", "alert", "system"];
  const roles = ["all", "student", "admin"];

  const sql = `
    INSERT INTO notifications
    (title, message, type, recipient_role, created_by)
    VALUES (?, ?, ?, ?, ?)
  `;

  db.query(
    sql,
    [
      title,
      message,
      types.includes(type) ? type : "system",
      roles.includes(recipient_role) ? recipient_role : "all",
      req.user ? req.user.user_id : null,
    ],
    (err) => {
      if (err) {
        return res.status(500).json({ message: "Failed to send notification" });
      }

      const role = roles.includes(recipient_role) ? recipient_role : "all";
      const wantsEmail =
        req.body.send_email === true &&
        role !== "admin" &&
        Boolean(settings.get("email_notifications_enabled")) &&
        mailer.isConfigured();

      if (wantsEmail) emailStudents(title, message);

      res.json({
        message: wantsEmail
          ? "Notification sent. It is also being emailed to the students."
          : "Notification sent successfully",
        emailed: wantsEmail,
      });
    }
  );
});

router.put("/read/:notification_id", (req, res) => {
  const { notification_id } = req.params;
  const student_id = req.user.student_id;

  if (!student_id) {
    return res.status(400).json({ message: "Student ID is required" });
  }

  const sql = `
    INSERT IGNORE INTO notification_reads
    (notification_id, student_id)
    VALUES (?, ?)
  `;

  db.query(sql, [notification_id, student_id], (err) => {
    if (err) return res.status(500).json({ message: "Failed to mark as read" });
    res.json({ message: "Marked as read" });
  });
});

router.put("/read-all/:student_id", selfOrAdmin("student_id"), (req, res) => {
  const { student_id } = req.params;

  const sql = `
    INSERT IGNORE INTO notification_reads
    (notification_id, student_id)
    SELECT notification_id, ?
    FROM notifications
    WHERE recipient_role IN ('all', 'student')
  `;

  db.query(sql, [student_id], (err) => {
    if (err) return res.status(500).json({ message: "Failed to mark all as read" });
    res.json({ message: "All notifications marked as read" });
  });
});

module.exports = router;