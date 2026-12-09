const express = require("express");
const bcrypt = require("bcryptjs");
const db = require("../db");
const { isHeadAdminEmail } = require("../middleware/auth");

/*
 * Officers = admin accounts. Only admins can open these routes (see server.js).
 *  - GET    /api/officers                 list every admin account
 *  - POST   /api/officers                 create a new officer account (email + password)
 *  - POST   /api/officers/promote         make an existing account (e.g. a student) an officer
 *  - PUT    /api/officers/:user_id/remove take officer access away
 *
 * Only the head administrator (HEAD_ADMIN_EMAIL, default admin@sportpass.local)
 * can use these routes. Other officers get 403, so they can't add or remove
 * officers, and nobody can remove the head administrator.
 *
 * Safety rules: you can't remove yourself, and there is always at least one admin left.
 * A removed officer who has a student profile goes back to being a student;
 * an officer-only account (no student profile) is deleted.
 */
const router = express.Router();

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Checked against the database on every request, so a removed or renamed
// account loses access right away.
router.use((req, res, next) => {
  db.query(
    "SELECT email FROM users WHERE user_id = ? AND role = 'admin' LIMIT 1",
    [req.user.user_id],
    (err, rows) => {
      if (err) return res.status(500).json({ message: "Database error" });
      if (rows.length === 0 || !isHeadAdminEmail(rows[0].email)) {
        return res
          .status(403)
          .json({ message: "Only the head administrator can manage officer accounts." });
      }
      next();
    }
  );
});

// Same rules as student registration.
function passwordProblem(pw) {
  const p = String(pw || "");
  if (p.length < 8 || p.length > 64 || !/[A-Z]/.test(p) || !/[a-z]/.test(p) ||
      !/\d/.test(p) || !/[^A-Za-z0-9\s]/.test(p) || /\s/.test(p)) {
    return "Password must be 8+ characters with an uppercase letter, a lowercase letter, a number and a special character, and no spaces.";
  }
  return null;
}

router.get("/", (req, res) => {
  const sql = `
    SELECT u.user_id, u.email, u.created_at,
           s.student_id, s.first_name, s.last_name
    FROM users u
    LEFT JOIN students s ON s.user_id = u.user_id
    WHERE u.role = 'admin'
    ORDER BY u.created_at ASC, u.user_id ASC
  `;
  db.query(sql, (err, rows) => {
    if (err) return res.status(500).json({ message: "Database error" });
    res.json(
      rows.map((r) => ({
        ...r,
        is_self: r.user_id === req.user.user_id,
        is_head: isHeadAdminEmail(r.email),
      }))
    );
  });
});

router.post("/", async (req, res) => {
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = req.body.password;

  if (!EMAIL_RE.test(email)) return res.status(400).json({ message: "Enter a valid email address." });
  const problem = passwordProblem(password);
  if (problem) return res.status(400).json({ message: problem });

  db.query("SELECT user_id, role FROM users WHERE email = ? LIMIT 1", [email], async (err, rows) => {
    if (err) return res.status(500).json({ message: "Database error" });
    if (rows.length > 0) {
      return res.status(409).json({
        message: rows[0].role === "admin"
          ? "This email is already an officer."
          : "This email already has a student account. Use \"Make an existing account an officer\" instead.",
      });
    }
    try {
      const hashed = await bcrypt.hash(String(password), 10);
      db.query(
        "INSERT INTO users (email, password, role) VALUES (?, ?, 'admin')",
        [email, hashed],
        (insErr) => {
          if (insErr) return res.status(500).json({ message: "Could not create the officer account." });
          res.status(201).json({ message: `Officer account created for ${email}.` });
        }
      );
    } catch {
      res.status(500).json({ message: "Could not create the officer account." });
    }
  });
});

router.post("/promote", (req, res) => {
  const email = String(req.body.email || "").trim().toLowerCase();
  if (!EMAIL_RE.test(email)) return res.status(400).json({ message: "Enter a valid email address." });

  db.query("SELECT user_id, role FROM users WHERE email = ? LIMIT 1", [email], (err, rows) => {
    if (err) return res.status(500).json({ message: "Database error" });
    if (rows.length === 0) return res.status(404).json({ message: "No account uses that email. Ask the officer to register first, or create a new officer account." });
    if (rows[0].role === "admin") return res.status(409).json({ message: "This account is already an officer." });

    db.query("UPDATE users SET role = 'admin' WHERE user_id = ?", [rows[0].user_id], (updErr) => {
      if (updErr) return res.status(500).json({ message: "Could not update the account." });
      res.json({ message: `${email} is now an officer. They must log out and log in again.` });
    });
  });
});

router.put("/:user_id/remove", (req, res) => {
  const userId = Number(req.params.user_id);
  if (!Number.isInteger(userId)) return res.status(400).json({ message: "Invalid account." });
  if (userId === req.user.user_id) return res.status(400).json({ message: "You can't remove your own officer access." });

  db.query("SELECT COUNT(*) AS admins FROM users WHERE role = 'admin'", (cErr, cRows) => {
    if (cErr) return res.status(500).json({ message: "Database error" });
    if (Number(cRows[0].admins) <= 1) return res.status(400).json({ message: "There must always be at least one officer." });

    const sql = `
      SELECT u.user_id, u.email, s.student_id
      FROM users u LEFT JOIN students s ON s.user_id = u.user_id
      WHERE u.user_id = ? AND u.role = 'admin' LIMIT 1
    `;
    db.query(sql, [userId], (err, rows) => {
      if (err) return res.status(500).json({ message: "Database error" });
      if (rows.length === 0) return res.status(404).json({ message: "Officer not found." });

      const officer = rows[0];
      if (isHeadAdminEmail(officer.email)) {
        return res.status(400).json({ message: "The head administrator can't be removed." });
      }
      if (officer.student_id) {
        db.query("UPDATE users SET role = 'student' WHERE user_id = ?", [userId], (updErr) => {
          if (updErr) return res.status(500).json({ message: "Could not update the account." });
          res.json({ message: `${officer.email} is a student again.` });
        });
      } else {
        db.query("DELETE FROM users WHERE user_id = ? AND role = 'admin'", [userId], (delErr) => {
          if (delErr) return res.status(500).json({ message: "Could not remove the officer account." });
          res.json({ message: `Officer account ${officer.email} was deleted.` });
        });
      }
    });
  });
});

module.exports = router;
