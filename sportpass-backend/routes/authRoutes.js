const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const db = require("../db");
const upload = require("../middleware/upload");
const {
  SESSION_TOKEN_TYPE,
  requireAuth,
  requireAdmin,
  requireStudent,
  isHeadAdminEmail,
} = require("../middleware/auth");

const settings = require("../lib/settings");
const mailer = require("../lib/mailer");
const crypto = require("crypto");

const router = express.Router();

// School student ID numbers: exactly 9 digits, e.g. 202310259.
const STUDENT_ID_RE = /^\d{9}$/;

/* ---- Email verification ------------------------------------------------
 * A 6-digit code is emailed to the student and expires after 10 minutes.
 * Only students who register while verification is on must verify before
 * logging in (verify_required = 1). Students registered earlier can still
 * log in and verify from My Profile. */
const verificationOn = () =>
  Boolean(settings.get("email_verification_enabled")) && mailer.isConfigured();

const codeHash = (userId, code) =>
  crypto
    .createHash("sha256")
    .update(`${userId}:${String(code).trim()}:${process.env.JWT_SECRET || ""}`)
    .digest("hex");

// Makes a new code, saves its hash and emails it. cb(err, { tooSoon }).
function issueCode(userId, email, cb) {
  db.query(
    "SELECT verify_sent_at > DATE_SUB(NOW(), INTERVAL 60 SECOND) AS too_soon FROM users WHERE user_id = ?",
    [userId],
    (err, rows) => {
      if (err) return cb(err);
      if (rows && rows[0] && Number(rows[0].too_soon) === 1) return cb(null, { tooSoon: true });
      const code = String(crypto.randomInt(0, 1000000)).padStart(6, "0");
      db.query(
        `UPDATE users SET verify_code_hash = ?, verify_expires = DATE_ADD(NOW(), INTERVAL 10 MINUTE),
           verify_attempts = 0, verify_sent_at = NOW() WHERE user_id = ?`,
        [codeHash(userId, code), userId],
        (uErr) => {
          if (uErr) return cb(uErr);
          mailer
            .sendMail({
              to: email,
              subject: `Your SPORTPASS verification code: ${code}`,
              text:
                `Your SPORTPASS verification code is ${code}.\n\n` +
                "Enter it in SPORTPASS to verify your email. The code expires in 10 minutes.\n\n" +
                "If you didn't ask for this, you can ignore this email.",
            })
            .then(() => cb(null, {}))
            .catch((mErr) => cb(mErr));
        }
      );
    }
  );
}

// Checks a code for a user row (user_id, email_verified, verify_code_hash,
// verify_expires_passed, verify_attempts). cb(err, { ok, message }).
function checkCode(user, code, cb) {
  if (Number(user.email_verified) === 1) return cb(null, { ok: true, already: true });
  if (!/^\d{6}$/.test(String(code || "").trim())) {
    return cb(null, { ok: false, message: "Enter the 6-digit code from your email." });
  }
  if (!user.verify_code_hash || Number(user.expired) === 1) {
    return cb(null, { ok: false, message: "This code has expired. Ask for a new code." });
  }
  if (Number(user.verify_attempts) >= 5) {
    return cb(null, { ok: false, message: "Too many wrong tries. Ask for a new code." });
  }
  if (codeHash(user.user_id, code) !== user.verify_code_hash) {
    return db.query(
      "UPDATE users SET verify_attempts = verify_attempts + 1 WHERE user_id = ?",
      [user.user_id],
      (err) => cb(err, { ok: false, message: "That code is not correct." })
    );
  }
  db.query(
    `UPDATE users SET email_verified = 1, verify_required = 0, verify_code_hash = NULL,
       verify_expires = NULL, verify_attempts = 0 WHERE user_id = ?`,
    [user.user_id],
    (err) => cb(err, { ok: true })
  );
}

const VERIFY_FIELDS = `user_id, email, role, email_verified, verify_required, verify_code_hash,
  verify_attempts, (verify_expires IS NULL OR verify_expires < NOW()) AS expired`;

// Lets the registration form tell a student right away whether their
// student ID is valid and not yet registered. Says only yes/no.
router.get("/check-student-id/:student_id", (req, res) => {
  const id = String(req.params.student_id || "").trim();
  if (!STUDENT_ID_RE.test(id)) {
    return res.json({ valid: false, available: false, message: "Student ID must be exactly 9 digits, like 202310259." });
  }
  db.query("SELECT 1 FROM students WHERE student_id = ? LIMIT 1", [id], (err, rows) => {
    if (err) return res.status(500).json({ message: "Could not check the student ID right now." });
    const taken = Array.isArray(rows) && rows.length > 0;
    res.json({
      valid: true,
      available: !taken,
      message: taken ? "This student ID is already registered. If it's yours, log in instead, or contact an administrator." : "Student ID is available.",
    });
  });
});

router.post("/register", upload.singlePhoto("profile_photo"), async (req, res) => {
  const {
    student_id,
    first_name,
    last_name,
    email,
    password,
    year_level,
    gender,
    section,
    contact,
  } = req.body;

  // SPORTPASS is for BSIT students only.
  const course = "BSIT";

  const profile_photo = req.file ? upload.photoName(req.file) : null;
  const photo_data = req.file ? req.file.buffer : null;
  const photo_type = req.file ? req.file.mimetype : null;

  if (
    !student_id || !first_name || !last_name || !email || !password || !year_level ||
    !gender || !contact
  ) {
    return res.status(400).json({ message: "Please fill in all required fields." });
  }

  if (!req.file) {
    return res.status(400).json({ message: "Please upload a profile photo." });
  }

  // School student ID numbers are exactly 9 digits, e.g. 202310259.
  if (!STUDENT_ID_RE.test(String(student_id).trim())) {
    return res.status(400).json({ message: "Student ID must be exactly 9 digits, like 202310259." });
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email).trim())) {
    return res.status(400).json({ message: "Please enter a valid email address." });
  }

  // Only school email addresses can register (default @cec.edu.ph).
  const schoolDomain = (process.env.SCHOOL_EMAIL_DOMAIN || "cec.edu.ph").toLowerCase();
  if (!String(email).trim().toLowerCase().endsWith(`@${schoolDomain}`)) {
    return res.status(400).json({ message: `Use your school email address (ending in @${schoolDomain}).` });
  }

  // Standard password rules (same as the registration form).
  const pw = String(password);
  if (pw.length < 8 || pw.length > 64 || !/[A-Z]/.test(pw) || !/[a-z]/.test(pw) ||
      !/\d/.test(pw) || !/[^A-Za-z0-9\s]/.test(pw) || /\s/.test(pw)) {
    return res.status(400).json({
      message: "Password must be 8+ characters with an uppercase letter, a lowercase letter, a number and a special character, and no spaces.",
    });
  }

  try {
    const hashedPassword = await bcrypt.hash(password, 10);

    // Registration writes two tables, so it uses one pooled connection
    // for the whole transaction and releases it when the response is sent.
    db.getConnection((connErr, conn) => {
      if (connErr) {
        return res.status(500).json({ message: "Database connection error" });
      }

      let released = false;
      const release = () => {
        if (!released) {
          released = true;
          conn.release();
        }
      };
      res.on("finish", release);
      res.on("close", release);

      conn.beginTransaction((transactionErr) => {
        if (transactionErr) {
          return res.status(500).json({ message: "Transaction error" });
        }

        const userSql = `
          INSERT INTO users (email, password, role)
          VALUES (?, ?, 'student')
        `;

        conn.query(userSql, [email, hashedPassword], (userErr, userResult) => {
          if (userErr) {
            return conn.rollback(() => {
              if (userErr.code === "ER_DUP_ENTRY") {
                return res.status(400).json({ message: "An account with this email already exists. Log in instead, or ask an administrator to reset your password." });
              }
              return res.status(500).json({ message: "User insert error" });
            });
          }

          const userId = userResult.insertId;

          const studentSql = `
            INSERT INTO students
            (student_id, user_id, first_name, last_name, contact, department, course, year_level, gender, section, profile_photo, photo_data, photo_type)
            VALUES (?, ?, ?, ?, ?, 'Computer Studies Department', ?, ?, ?, ?, ?, ?, ?)
          `;

          conn.query(
            studentSql,
          [
            student_id,
            userId,
            first_name,
            last_name,
            contact || null,
            course || null,
            year_level,
            gender,
            section || null,
            profile_photo,
            photo_data,
            photo_type,
          ],
            (studentErr) => {
              if (studentErr) {
                return conn.rollback(() => {
                  if (studentErr.code === "ER_DUP_ENTRY") {
                    return res.status(400).json({ message: "This student ID already has an account. If it isn't yours, contact an administrator." });
                  }
                  return res.status(500).json({ message: "Student insert error" });
                });
              }

              conn.commit((commitErr) => {
                if (commitErr) {
                  return conn.rollback(() => {
                    return res.status(500).json({ message: "Commit error" });
                  });
                }

                if (!verificationOn()) {
                  return res.status(201).json({ message: "Registration successful" });
                }

                // Verification is on: the student verifies before the first login.
                db.query("UPDATE users SET verify_required = 1 WHERE user_id = ?", [userId], () => {
                  issueCode(userId, email, (codeErr) => {
                    if (codeErr) console.log("Verification email failed:", codeErr.message);
                    res.status(201).json({
                      message: codeErr
                        ? "Registration successful, but we couldn't send the verification code. Log in and tap Resend code."
                        : `Registration successful. We sent a 6-digit code to ${email}. Log in and enter it to verify your email.`,
                      verification_required: true,
                      email,
                      email_sent: !codeErr,
                    });
                  });
                });
              });
            }
          );
        });
      });
    });
  } catch (error) {
    res.status(500).json({ message: "Server error" });
  }
});

router.post("/login", (req, res) => {
  const { email, password } = req.body;

  const sql = `
    SELECT 
      users.user_id,
      users.email,
      users.password,
      users.role,
      users.email_verified,
      users.verify_required,
      students.student_id,
      students.first_name,
      students.last_name,
      students.contact,
      students.department,
      students.course,
      students.year_level,
      students.gender,
      students.section,
      students.profile_photo
    FROM users
    LEFT JOIN students ON users.user_id = students.user_id
    WHERE users.email = ?
  `;

  db.query(sql, [email], async (err, results) => {
    if (err) {
      console.error("LOGIN DATABASE ERROR:", err.code || "", err.message);
      return res.status(500).json({
        message:
          err.code === "ECONNREFUSED" || err.code === "ETIMEDOUT" || err.code === "ENOTFOUND"
            ? "The server can't reach the database. Is MySQL running?"
            : "Database error",
      });
    }

    if (results.length === 0) {
      return res.status(400).json({ message: "Incorrect email or password." });
    }

    const user = results[0];

    const isMatch = await bcrypt.compare(password, user.password);

    if (!isMatch) {
      return res.status(400).json({ message: "Incorrect email or password." });
    }

    // Students who registered while verification was on must verify first.
    if (verificationOn() && Number(user.verify_required) === 1 && Number(user.email_verified) !== 1) {
      return res.status(403).json({
        message: "Please verify your email first. Enter the 6-digit code we sent to your email.",
        needs_verification: true,
        email: user.email,
      });
    }

    const token = jwt.sign(
      {
        type: SESSION_TOKEN_TYPE,
        user_id: user.user_id,
        role: user.role,
        student_id: user.student_id || null,
      },
      process.env.JWT_SECRET,
      { expiresIn: "1d" }
    );

    res.json({
      message: "Login successful",
      token,
      user: {
        user_id: user.user_id,
        email: user.email,
        role: user.role,
        email_verified: Number(user.email_verified) === 1,
        is_head_admin: user.role === "admin" && isHeadAdminEmail(user.email),
        student_id: user.student_id,
        first_name: user.first_name,
        last_name: user.last_name,
        full_name:
          user.first_name && user.last_name
            ? `${user.first_name} ${user.last_name}`
            : "Administrator",
        contact: user.contact,
        department: user.department,
        course: user.course,
        year_level: user.year_level,
        gender: user.gender,
        section: user.section,
        profile_photo: user.profile_photo,
      },
    });
  });
});

router.get("/students", requireAuth, requireAdmin, (req, res) => {
  const sql = `
    SELECT
      students.student_id,
      students.first_name,
      students.last_name,
      students.contact,
      students.department,
      students.course,
      students.year_level,
      students.gender,
      students.section,
      students.profile_photo,
      users.email,
      users.created_at,
      COALESCE(pts.total_points, 0) AS total_points,
      COALESCE(att.days_attended, 0) AS days_attended,
      (SELECT COUNT(*) FROM sportfest_days WHERE sportfest_date <= CURDATE()) AS days_held
    FROM students
    JOIN users ON students.user_id = users.user_id
    LEFT JOIN (
      SELECT student_id, SUM(participation_points + accomplishment_points) AS total_points
      FROM participation_records
      GROUP BY student_id
    ) pts ON pts.student_id = students.student_id
    LEFT JOIN (
      SELECT student_id, COUNT(*) AS days_attended
      FROM daily_attendance
      WHERE time_in IS NOT NULL
      GROUP BY student_id
    ) att ON att.student_id = students.student_id
    ORDER BY students.last_name, students.first_name
  `;

  db.query(sql, (err, results) => {
    if (err) {
      return res.status(500).json({ message: "Database error" });
    }

    res.json(results);
  });
});

/* ADMIN: Edit a student's details (not the student ID or password). */
router.put("/students/:student_id", requireAuth, requireAdmin, (req, res) => {
  const { student_id } = req.params;
  const { first_name, last_name, email, contact, year_level, gender, section } =
    req.body;

  if (!first_name || !last_name || !email || !year_level) {
    return res.status(400).json({
      message: "First name, last name, email and year level are required.",
    });
  }

  const sql = `
    UPDATE students s
    JOIN users u ON s.user_id = u.user_id
    SET
      s.first_name = ?,
      s.last_name = ?,
      s.contact = ?,
      s.year_level = ?,
      s.gender = ?,
      s.section = ?,
      u.email = ?
    WHERE s.student_id = ?
  `;

  db.query(
    sql,
    [
      first_name.trim(),
      last_name.trim(),
      contact || null,
      year_level,
      gender || null,
      section || null,
      email.trim(),
      student_id,
    ],
    (err, result) => {
      if (err) {
        if (err.code === "ER_DUP_ENTRY") {
          return res.status(400).json({ message: "That email is already used by another account." });
        }
        console.error(err);
        return res.status(500).json({ message: "Failed to update student." });
      }

      if (result.affectedRows === 0) {
        return res.status(404).json({ message: "Student not found." });
      }

      res.json({ message: "Student updated successfully." });
    }
  );
});

/* ADMIN: Reset a student's password. Returns a temporary password for the
 * admin to give to the student, who should change it after logging in. */
router.put("/students/:student_id/reset-password", requireAuth, requireAdmin, async (req, res) => {
  const crypto = require("crypto");
  // No look-alike characters (0/O, 1/l/I) so it's easy to read out.
  const alphabet = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const temporary = Array.from(crypto.randomBytes(10), (b) => alphabet[b % alphabet.length]).join("");

  try {
    const hashed = await bcrypt.hash(temporary, 10);
    db.query(
      `UPDATE users u JOIN students s ON s.user_id = u.user_id
       SET u.password = ? WHERE s.student_id = ?`,
      [hashed, req.params.student_id],
      (err, result) => {
        if (err) {
          console.error(err);
          return res.status(500).json({ message: "Failed to reset password." });
        }
        if (result.affectedRows === 0) {
          return res.status(404).json({ message: "Student not found." });
        }
        res.json({
          message: "Password reset. Give the student this temporary password.",
          temporary_password: temporary,
        });
      }
    );
  } catch {
    res.status(500).json({ message: "Failed to reset password." });
  }
});

/* ADMIN: Delete a student and their login account.
 * Refused if the student already has attendance, participation or fine
 * records, so the sportfest history stays complete. */
router.delete("/students/:student_id", requireAuth, requireAdmin, (req, res) => {
  const { student_id } = req.params;

  const historySql = `
    SELECT
      (SELECT COUNT(*) FROM attendance WHERE student_id = ?) +
      (SELECT COUNT(*) FROM daily_attendance WHERE student_id = ?) +
      (SELECT COUNT(*) FROM participation_records WHERE student_id = ?) +
      (SELECT COUNT(*) FROM manual_fines WHERE student_id = ?) AS records
  `;

  db.query(historySql, [student_id, student_id, student_id, student_id], (histErr, histRows) => {
    if (histErr) {
      console.error(histErr);
      return res.status(500).json({ message: "Database error." });
    }

    if (Number(histRows[0].records) > 0) {
      return res.status(400).json({
        message:
          "This student already has attendance, points or fines recorded, so they can't be deleted. Edit their details instead.",
      });
    }

    db.getConnection((connErr, conn) => {
      if (connErr) return res.status(500).json({ message: "Database connection error." });

      const fail = (message) =>
        conn.rollback(() => {
          conn.release();
          res.status(500).json({ message });
        });

      conn.beginTransaction((txErr) => {
        if (txErr) {
          conn.release();
          return res.status(500).json({ message: "Transaction error." });
        }

        conn.query(
          "SELECT user_id FROM students WHERE student_id = ?",
          [student_id],
          (findErr, rows) => {
            if (findErr) return fail("Failed to delete student.");
            if (rows.length === 0) {
              return conn.rollback(() => {
                conn.release();
                res.status(404).json({ message: "Student not found." });
              });
            }

            const userId = rows[0].user_id;

            conn.query("DELETE FROM notification_reads WHERE student_id = ?", [student_id], () => {
              conn.query("DELETE FROM students WHERE student_id = ?", [student_id], (delErr) => {
                if (delErr) {
                  console.error(delErr);
                  return fail("Failed to delete student.");
                }

                conn.query("DELETE FROM users WHERE user_id = ?", [userId], (userErr) => {
                  if (userErr) {
                    console.error(userErr);
                    return fail("Failed to delete the student's account.");
                  }

                  conn.commit((commitErr) => {
                    if (commitErr) return fail("Failed to delete student.");
                    conn.release();
                    res.json({ message: "Student deleted." });
                  });
                });
              });
            });
          }
        );
      });
    });
  });
});

/* Any logged-in user: change their own password. */
router.post("/change-password", requireAuth, (req, res) => {
  const { current_password, new_password } = req.body;

  if (!current_password || !new_password) {
    return res.status(400).json({ message: "Enter your current and new password." });
  }
  const npw = String(new_password);
  if (npw.length < 8 || npw.length > 64 || !/[A-Z]/.test(npw) || !/[a-z]/.test(npw) ||
      !/\d/.test(npw) || !/[^A-Za-z0-9\s]/.test(npw) || /\s/.test(npw)) {
    return res.status(400).json({
      message: "The new password must be 8+ characters with an uppercase letter, a lowercase letter, a number and a special character, and no spaces.",
    });
  }

  db.query("SELECT password FROM users WHERE user_id = ?", [req.user.user_id], async (err, rows) => {
    if (err) return res.status(500).json({ message: "Database error" });
    if (rows.length === 0) return res.status(404).json({ message: "Account not found." });

    const ok = await bcrypt.compare(current_password, rows[0].password);
    if (!ok) return res.status(400).json({ message: "Your current password is incorrect." });

    const hashed = await bcrypt.hash(new_password, 10);
    db.query("UPDATE users SET password = ? WHERE user_id = ?", [hashed, req.user.user_id], (updErr) => {
      if (updErr) return res.status(500).json({ message: "Failed to change password." });
      res.json({ message: "Password changed." });
    });
  });
});

/* ---- Email verification endpoints ---------------------------------------- */

// From the login page (no session yet): verify with the email and the code.
router.post("/verify-email", (req, res) => {
  const email = String(req.body.email || "").trim();
  db.query(`SELECT ${VERIFY_FIELDS} FROM users WHERE email = ? LIMIT 1`, [email], (err, rows) => {
    if (err) return res.status(500).json({ message: "Database error" });
    if (!rows || rows.length === 0) return res.status(400).json({ message: "That code is not correct." });
    checkCode(rows[0], req.body.code, (cErr, result) => {
      if (cErr) return res.status(500).json({ message: "Database error" });
      if (!result.ok) return res.status(400).json({ message: result.message });
      res.json({ message: "Your email is verified. You can now log in." });
    });
  });
});

// From the login page: send a new code. Says the same thing whether or
// not the email exists, so it can't be used to find accounts.
router.post("/resend-code", (req, res) => {
  if (!verificationOn()) return res.status(400).json({ message: "Email verification is not turned on." });
  const email = String(req.body.email || "").trim();
  const generic = { message: "If that account needs verifying, a new code has been sent. Check your inbox and spam folder." };
  db.query(`SELECT ${VERIFY_FIELDS} FROM users WHERE email = ? LIMIT 1`, [email], (err, rows) => {
    if (err) return res.status(500).json({ message: "Database error" });
    const user = rows && rows[0];
    if (!user || Number(user.email_verified) === 1) return res.json(generic);
    issueCode(user.user_id, user.email, (iErr, info) => {
      if (iErr) {
        console.log("Verification email failed:", iErr.message);
        return res.status(502).json({ message: "We couldn't send the code right now. Try again in a few minutes." });
      }
      if (info.tooSoon) return res.status(429).json({ message: "Please wait a minute before asking for another code." });
      res.json(generic);
    });
  });
});

// Logged-in students (e.g. registered before verification): status, send, verify.
router.get("/me/email-status", requireAuth, requireStudent, (req, res) => {
  db.query("SELECT email, email_verified FROM users WHERE user_id = ?", [req.user.user_id], (err, rows) => {
    if (err || !rows || rows.length === 0) return res.status(500).json({ message: "Database error" });
    res.json({
      email: rows[0].email,
      email_verified: Number(rows[0].email_verified) === 1,
      verification_available: verificationOn(),
    });
  });
});

router.post("/me/send-verification", requireAuth, requireStudent, (req, res) => {
  if (!verificationOn()) return res.status(400).json({ message: "Email verification is not turned on." });
  db.query("SELECT email, email_verified FROM users WHERE user_id = ?", [req.user.user_id], (err, rows) => {
    if (err || !rows || rows.length === 0) return res.status(500).json({ message: "Database error" });
    if (Number(rows[0].email_verified) === 1) return res.json({ message: "Your email is already verified." });
    issueCode(req.user.user_id, rows[0].email, (iErr, info) => {
      if (iErr) {
        console.log("Verification email failed:", iErr.message);
        return res.status(502).json({ message: "We couldn't send the code right now. Try again in a few minutes." });
      }
      if (info.tooSoon) return res.status(429).json({ message: "Please wait a minute before asking for another code." });
      res.json({ message: `We sent a 6-digit code to ${rows[0].email}. Check your inbox and spam folder.` });
    });
  });
});

router.post("/me/verify-email", requireAuth, requireStudent, (req, res) => {
  db.query(`SELECT ${VERIFY_FIELDS} FROM users WHERE user_id = ? LIMIT 1`, [req.user.user_id], (err, rows) => {
    if (err || !rows || rows.length === 0) return res.status(500).json({ message: "Database error" });
    checkCode(rows[0], req.body.code, (cErr, result) => {
      if (cErr) return res.status(500).json({ message: "Database error" });
      if (!result.ok) return res.status(400).json({ message: result.message });
      res.json({ message: "Your email is verified.", email_verified: true });
    });
  });
});

/* Students: update their own email, contact number and profile photo.
 * Name, student ID and year level stay as registered (administrators edit those). */
router.put("/me/profile", requireAuth, requireStudent, upload.singlePhoto("profile_photo"), (req, res) => {
  const email = req.body.email !== undefined ? String(req.body.email).trim().toLowerCase() : null;
  const contact = req.body.contact !== undefined ? String(req.body.contact).replace(/[\s-]/g, "") : null;

  if (email === null && contact === null && !req.file) {
    return res.status(400).json({ message: "Nothing to update." });
  }
  if (email !== null) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ message: "Please enter a valid email address." });
    }
    const schoolDomain = (process.env.SCHOOL_EMAIL_DOMAIN || "cec.edu.ph").toLowerCase();
    if (!email.endsWith(`@${schoolDomain}`)) {
      return res.status(400).json({ message: `Use your school email address (ending in @${schoolDomain}).` });
    }
  }
  if (contact !== null && !/^(09|\+639)\d{9}$/.test(contact)) {
    return res.status(400).json({ message: "Enter an 11-digit mobile number, like 09171234567." });
  }

  const userId = req.user.user_id;
  const studentId = req.user.student_id;

  const updateStudent = () => {
    const sets = [];
    const params = [];
    if (contact !== null) { sets.push("contact = ?"); params.push(contact); }
    let photoName = null;
    if (req.file) {
      photoName = upload.photoName(req.file);
      sets.push("profile_photo = ?", "photo_data = ?", "photo_type = ?");
      params.push(photoName, req.file.buffer, req.file.mimetype);
    }
    const done = () => {
      const updated = {};
      if (email !== null) {
        updated.email = email;
        updated.email_verified = false;
      }
      if (contact !== null) updated.contact = contact;
      if (photoName) updated.profile_photo = photoName;
      res.json({ message: "Profile updated.", user: updated });
    };
    if (sets.length === 0) return done();
    params.push(studentId, userId);
    db.query(
      `UPDATE students SET ${sets.join(", ")} WHERE student_id = ? AND user_id = ?`,
      params,
      (err) => {
        if (err) return res.status(500).json({ message: "Could not update your profile." });
        done();
      }
    );
  };

  if (email === null) return updateStudent();

  db.query(
    "SELECT user_id FROM users WHERE email = ? AND user_id <> ? LIMIT 1",
    [email, userId],
    (err, rows) => {
      if (err) return res.status(500).json({ message: "Database error" });
      if (rows.length > 0) {
        return res.status(409).json({ message: "Another account already uses this email." });
      }
      db.query("UPDATE users SET email = ?, email_verified = 0 WHERE user_id = ?", [email, userId], (updErr) => {
        if (updErr) {
          if (updErr.code === "ER_DUP_ENTRY") {
            return res.status(409).json({ message: "Another account already uses this email." });
          }
          return res.status(500).json({ message: "Could not update your email." });
        }
        updateStudent();
      });
    }
  );
});

// The QR is always made for the logged-in student. Any student_id sent in
// the request body is ignored, so nobody can make a QR for someone else.
router.post("/student-qr-token", requireAuth, requireStudent, (req, res) => {
  const { user_id, student_id } = req.user;

  db.query(
    "SELECT first_name, last_name FROM students WHERE student_id = ? AND user_id = ?",
    [student_id, user_id],
    (err, rows) => {
      if (err) return res.status(500).json({ message: "Database error" });
      if (rows.length === 0) {
        return res.status(404).json({ message: "Student record not found." });
      }

      const full_name = `${rows[0].first_name} ${rows[0].last_name}`;
      const STUDENT_QR_TTL_SECONDS =
        Number(settings.get("student_qr_ttl_seconds")) || 300;

      const qrToken = jwt.sign(
        {
          type: "SPORTPASS_ATTENDANCE_QR",
          student_id,
          full_name,
        },
        process.env.JWT_SECRET,
        { expiresIn: STUDENT_QR_TTL_SECONDS }
      );

      // Offline pass: the phone keeps this one and shows it if it loses
      // internet. It works until the end of today only.
      const endOfToday = new Date();
      endOfToday.setHours(23, 59, 59, 0);
      const offlineToken = jwt.sign(
        {
          type: "SPORTPASS_ATTENDANCE_QR",
          student_id,
          full_name,
          offline_pass: true,
          exp: Math.floor(endOfToday.getTime() / 1000),
        },
        process.env.JWT_SECRET
      );

      res.json({
        token: qrToken,
        expires_in: STUDENT_QR_TTL_SECONDS,
        offline_token: offlineToken,
        offline_expires_at: endOfToday.toISOString(),
      });
    }
  );
});


module.exports = router;