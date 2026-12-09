const express = require("express");
const db = require("../db");
const { isHeadAdminEmail } = require("../middleware/auth");

/*
 * Moving every student up one year level at the start of a school year.
 * Only the head administrator can use these routes (see server.js for the
 * login and admin checks that run first).
 *
 *  - GET  /api/year-levels/preview  how many students are in each year level,
 *                                   and the last promotion (if it can be undone)
 *  - POST /api/year-levels/promote  1st -> 2nd, 2nd -> 3rd, 3rd -> 4th in one step.
 *                                   4th Year students stay 4th Year.
 *  - POST /api/year-levels/undo     moves back only the students the last
 *                                   promotion moved (and who were not edited since)
 *
 * Only the year level changes: points, attendance and fines are not touched.
 */
const router = express.Router();

const NEXT = { "1st Year": "2nd Year", "2nd Year": "3rd Year", "3rd Year": "4th Year" };
const LAST_KEY = "year_promotion_last";

// Checked against the database on every request.
router.use((req, res, next) => {
  db.query(
    "SELECT email FROM users WHERE user_id = ? AND role = 'admin' LIMIT 1",
    [req.user.user_id],
    (err, rows) => {
      if (err) return res.status(500).json({ message: "Database error" });
      if (rows.length === 0 || !isHeadAdminEmail(rows[0].email)) {
        return res
          .status(403)
          .json({ message: "Only the head administrator can promote year levels." });
      }
      next();
    }
  );
});

function readLast(conn, cb) {
  conn.query(
    `SELECT setting_value FROM system_settings WHERE setting_key = '${LAST_KEY}' LIMIT 1`,
    (err, rows) => {
      if (err) return cb(err);
      if (!rows || rows.length === 0) return cb(null, null);
      try {
        cb(null, JSON.parse(rows[0].setting_value));
      } catch {
        cb(null, null);
      }
    }
  );
}

router.get("/preview", (req, res) => {
  db.query(
    "SELECT year_level, COUNT(*) AS n FROM students GROUP BY year_level",
    (err, rows) => {
      if (err) return res.status(500).json({ message: "Database error" });
      const counts = {};
      (rows || []).forEach((r) => {
        counts[r.year_level || "No year level"] = Number(r.n);
      });
      readLast(db, (lErr, last) => {
        res.json({
          counts,
          last: last && !lErr ? { at: last.at, moved: (last.moved || []).length } : null,
        });
      });
    }
  );
});

// Runs fn(conn, finish) inside one transaction; finish(err, status, body).
function inTransaction(res, fn) {
  db.getConnection((connErr, conn) => {
    if (connErr) return res.status(500).json({ message: "Database connection error" });
    conn.beginTransaction((tErr) => {
      if (tErr) {
        conn.release();
        return res.status(500).json({ message: "Database error" });
      }
      fn(conn, (err, status, body) => {
        if (err || status >= 400) {
          return conn.rollback(() => {
            conn.release();
            res.status(err ? 500 : status).json(err ? { message: "Database error" } : body);
          });
        }
        conn.commit((cErr) => {
          if (cErr) {
            return conn.rollback(() => {
              conn.release();
              res.status(500).json({ message: "Database error" });
            });
          }
          conn.release();
          res.status(status).json(body);
        });
      });
    });
  });
}

router.post("/promote", (req, res) => {
  inTransaction(res, (conn, finish) => {
    conn.query(
      "SELECT student_id, year_level FROM students WHERE year_level IN ('1st Year', '2nd Year', '3rd Year') FOR UPDATE",
      (err, rows) => {
        if (err) return finish(err);
        if (!rows || rows.length === 0) {
          return finish(null, 400, { message: "There are no 1st, 2nd or 3rd Year students to promote." });
        }
        // One statement moves everyone at once, so nobody is promoted twice.
        conn.query(
          `UPDATE students SET year_level = CASE year_level
             WHEN '3rd Year' THEN '4th Year'
             WHEN '2nd Year' THEN '3rd Year'
             WHEN '1st Year' THEN '2nd Year'
             ELSE year_level END
           WHERE year_level IN ('1st Year', '2nd Year', '3rd Year')`,
          (uErr) => {
            if (uErr) return finish(uErr);
            const moved = rows.map((r) => [r.student_id, r.year_level]);
            const record = JSON.stringify({ at: new Date().toISOString(), moved });
            conn.query(
              "INSERT INTO system_settings (setting_key, setting_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)",
              [LAST_KEY, record],
              (sErr) => {
                if (sErr) return finish(sErr);
                const summary = {};
                rows.forEach((r) => {
                  const key = `${r.year_level} to ${NEXT[r.year_level]}`;
                  summary[key] = (summary[key] || 0) + 1;
                });
                finish(null, 200, {
                  message: `${rows.length} student${rows.length === 1 ? "" : "s"} moved up one year level.`,
                  moved: rows.length,
                  summary,
                });
              }
            );
          }
        );
      }
    );
  });
});

router.post("/undo", (req, res) => {
  inTransaction(res, (conn, finish) => {
    readLast(conn, (err, last) => {
      if (err) return finish(err);
      const moved = (last && last.moved) || [];
      if (moved.length === 0) {
        return finish(null, 400, { message: "There is no promotion to undo." });
      }
      // Group the students by the year level they came from.
      const groups = {};
      moved.forEach(([id, from]) => {
        if (NEXT[from]) (groups[from] = groups[from] || []).push(id);
      });
      const froms = Object.keys(groups);
      let restored = 0;
      const step = (i) => {
        if (i >= froms.length) {
          return conn.query(
            `DELETE FROM system_settings WHERE setting_key = '${LAST_KEY}'`,
            (dErr) => {
              if (dErr) return finish(dErr);
              finish(null, 200, {
                message: `${restored} student${restored === 1 ? "" : "s"} moved back to their previous year level.`,
                restored,
              });
            }
          );
        }
        const from = froms.at(i);
        const ids = groups[from];
        // Only students still at the promoted level go back (a later manual edit is kept).
        conn.query(
          "UPDATE students SET year_level = ? WHERE year_level = ? AND student_id IN (?)",
          [from, NEXT[from], ids],
          (uErr, result) => {
            if (uErr) return finish(uErr);
            restored += Number((result && result.affectedRows) || 0);
            step(i + 1);
          }
        );
      };
      step(0);
    });
  });
});

module.exports = router;
