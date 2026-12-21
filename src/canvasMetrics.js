// Rules shared by the metrics that follow the Canvas LMS data model.
// See docs/pilot/lms-integration.md for the Canvas field behind each column.

// Canvas columns added to tables that older databases already have.
// Keep in sync with src/schema.sql, which new databases are created from.
const CANVAS_COLUMNS = {
  enrollments: {
    current_score: "REAL",
    final_score: "REAL",
    total_activity_time: "INTEGER",
    last_activity_at: "TEXT",
  },
  submissions: {
    excused: "INTEGER NOT NULL DEFAULT 0 CHECK(excused IN (0,1))",
    seconds_late: "INTEGER NOT NULL DEFAULT 0",
    points_deducted: "REAL NOT NULL DEFAULT 0",
    graded_at: "TEXT",
    posted_at: "TEXT",
  },
  activity_logs: {
    page_views: "INTEGER NOT NULL DEFAULT 0",
    participations: "INTEGER NOT NULL DEFAULT 0",
  },
};

// Adds any missing Canvas columns in place. Never deletes data; safe to re-run.
function ensureCanvasColumns(db) {
  const added = [];
  db.transaction(() => {
    for (const [table, columns] of Object.entries(CANVAS_COLUMNS)) {
      const existing = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name));
      for (const [name, definition] of Object.entries(columns)) {
        if (existing.has(name)) continue;
        db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);
        added.push(`${table}.${name}`);
      }
    }
    // Scores stored before these columns existed were already visible to students.
    for (const name of ["graded_at", "posted_at"]) {
      if (added.includes(`submissions.${name}`)) {
        db.exec(`UPDATE submissions SET ${name} = COALESCE(submitted_at, CURRENT_TIMESTAMP) WHERE score IS NOT NULL`);
      }
    }
  })();
  return added;
}

// Follow-up thresholds. TODO: confirm with the pilot school (docs/pilot/definitions.md).
const RISK = { missing: 2, attendancePercent: 75, currentScore: 60, inactiveDays: 7 };

// Whole days since the student's last Canvas activity, counted up to today or the
// end of the term, whichever is first. Expects the aliases e (enrollments) and t (terms).
const DAYS_INACTIVE_SQL = `CAST(MAX(0, MIN(julianday('now'), julianday(t.end_date, '+1 day'))
  - julianday(e.last_activity_at)) AS INTEGER)`;

// Canvas reports no last activity and zero time for a student who never opened the
// course. Both being NULL only means the activity data has not been imported.
const NEVER_OPENED_SQL = `CASE WHEN e.last_activity_at IS NULL AND e.total_activity_time = 0
  AND t.start_date <= date('now') THEN 1 ELSE 0 END`;

// Signals for work and attendance, which count for any enrollment.
function workReasons({ missing, attendancePercent }) {
  const reasons = [];
  if (missing >= RISK.missing) reasons.push(`${missing} missing submissions`);
  if (attendancePercent != null && attendancePercent < RISK.attendancePercent) {
    reasons.push(`Attendance is ${attendancePercent}%`);
  }
  return reasons;
}

// Signals from the Canvas enrollment. They only make sense while a course is running.
function enrollmentReasons({ status, currentScore, daysInactive, neverOpened }) {
  if (status !== "active") return [];
  const reasons = [];
  if (currentScore != null && currentScore < RISK.currentScore) reasons.push(`Current score is ${currentScore}%`);
  if (neverOpened) reasons.push("Has not opened the course in Canvas");
  else if (daysInactive != null && daysInactive >= RISK.inactiveDays) {
    reasons.push(`No Canvas activity for ${daysInactive} days`);
  }
  return reasons;
}

module.exports = {
  CANVAS_COLUMNS, RISK, DAYS_INACTIVE_SQL, NEVER_OPENED_SQL,
  ensureCanvasColumns, workReasons, enrollmentReasons,
};
