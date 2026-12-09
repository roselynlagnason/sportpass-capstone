const express = require("express");
const db = require("../db");
const settings = require("../lib/settings");
const { requireAdmin } = require("../middleware/auth");
const mailer = require("../lib/mailer");

const router = express.Router();

/* Any logged-in user: the current settings (students need the event name
 * and reward rules). database=false means the defaults are being used
 * because the settings table couldn't be read. */
router.get("/", (req, res) => {
  settings.load(db, (err) => {
    res.json({ settings: settings.all(), database: !err, email_configured: mailer.isConfigured() });
  });
});

/* ADMIN: save settings */
router.put("/", requireAdmin, (req, res) => {
  const { values, error } = settings.validate(req.body);
  if (error) return res.status(400).json({ message: error });

  const keys = Object.keys(values);
  if (keys.length === 0) return res.status(400).json({ message: "Nothing to save." });

  const sql = `
    INSERT INTO system_settings (setting_key, setting_value)
    VALUES ${keys.map(() => "(?, ?)").join(", ")}
    ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)
  `;
  const params = keys.flatMap((k) => [k, String(values[k])]);

  db.query(sql, params, (err) => {
    if (err) {
      console.error(err);
      return res.status(500).json({ message: "Failed to save settings." });
    }
    settings.load(db, () => {
      res.json({ message: "Settings saved.", settings: settings.all() });
    });
  });
});

/* ADMIN: send a test email to check that the sender email works. */
router.post("/test-email", requireAdmin, (req, res) => {
  const to = String(req.body.to || "").trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
    return res.status(400).json({ message: "Enter the email address to send the test to." });
  }
  if (!mailer.isConfigured()) {
    return res.status(400).json({ message: "The sender email is not set up on the server yet." });
  }
  mailer
    .sendMail({
      to,
      subject: "SPORTPASS test email",
      text: "This is a test email from SPORTPASS. If you can read this, email sending works.",
    })
    .then(() => res.json({ message: `Test email sent to ${to}. Check the inbox (and the spam folder).` }))
    .catch((err) => {
      console.log("Test email failed:", err.message);
      res.status(502).json({ message: `The test email could not be sent: ${err.message}` });
    });
});

module.exports = router;
