// Imports Canvas courses into the tables the PlugLytics metrics read.
// Canvas is only read. Each course is fetched first and then saved in one
// transaction, so a failed download never leaves a half-imported course.
// Re-running updates the same rows. See docs/pilot/lms-integration.md.
const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const { ensureCanvasColumns } = require("../canvasMetrics");

const OPEN_END = "2099-12-31"; // Canvas terms may have no end date.
const STATUS = { active: "active", completed: "completed", inactive: "dropped", deleted: "dropped" };
const EXAM_GROUP = /\b(exam|exams|midterms?|finals?)\b/i;

const iso = (value) => (value ? `${new Date(value).toISOString().slice(0, 19)}Z` : null);
const day = (value) => (value ? new Date(value).toISOString().slice(0, 10) : null);

function ensureTables(db) {
  ensureCanvasColumns(db);
  // Which local row belongs to which Canvas record.
  db.exec(`CREATE TABLE IF NOT EXISTS canvas_ids (
    origin TEXT NOT NULL,
    kind TEXT NOT NULL,
    canvas_id TEXT NOT NULL,
    local_id INTEGER NOT NULL,
    PRIMARY KEY (origin, kind, canvas_id)
  )`);
}

function assignmentKind(assignment, groupName) {
  if (EXAM_GROUP.test(groupName || "")) return "exam";
  const quiz = assignment.is_quiz_assignment || assignment.is_quiz_lti_assignment
    || (assignment.submission_types || []).includes("online_quiz");
  return quiz ? "quiz" : "assignment";
}

// Returns the row to store, or null when there is nothing to record yet
// (not submitted, not missing, not excused).
function mapSubmission(submission) {
  const excused = submission.excused === true;
  const scored = submission.score != null;
  const missing = submission.missing === true || submission.late_policy_status === "missing";
  // On-paper work has a score but no submission time.
  const turnedIn = Boolean(submission.submitted_at) || (scored && !missing);
  if (!turnedIn && !missing && !excused) return null;
  const late = submission.late === true || submission.late_policy_status === "late";
  // After a resubmission Canvas keeps the old grade, but the work needs grading again.
  const graded = submission.workflow_state === "graded" && submission.grade_matches_current_submission !== false;
  return {
    score: submission.score ?? null,
    submittedAt: iso(submission.submitted_at),
    status: missing || !turnedIn ? "missing" : late ? "late" : "submitted",
    excused: excused ? 1 : 0,
    secondsLate: late ? Math.round(submission.seconds_late || 0) : 0,
    pointsDeducted: submission.points_deducted || 0,
    gradedAt: graded ? iso(submission.graded_at) : null,
    postedAt: iso(submission.posted_at),
  };
}

// Combines hourly page views and single participations into one row per hour (UTC).
function mapActivity(activity) {
  const hours = new Map();
  const add = (time, key, amount) => {
    const hour = `${new Date(time).toISOString().slice(0, 13)}:00:00Z`;
    if (!hours.has(hour)) hours.set(hour, { hour, pageViews: 0, participations: 0 });
    hours.get(hour)[key] += amount;
  };
  for (const [time, views] of Object.entries(activity.page_views || {})) add(time, "pageViews", views);
  for (const item of activity.participations || []) add(item.created_at, "participations", 1);
  return [...hours.values()];
}

async function fetchCourse(client, id) {
  const path = `/courses/${encodeURIComponent(id)}`;
  const states = ["active", "completed", "inactive", "deleted"].map((state) => `state[]=${state}`).join("&");
  const course = await client.get(`${path}?include[]=term`);
  const sections = await client.list(`${path}/sections?per_page=100`);
  const teachers = await client.list(`${path}/enrollments?type[]=TeacherEnrollment&per_page=100`);
  const enrollments = await client.list(`${path}/enrollments?type[]=StudentEnrollment&${states}&per_page=100`);
  const groups = await client.list(`${path}/assignment_groups?include[]=assignments&per_page=100`);
  const submissions = await client.list(`${path}/students/submissions?student_ids[]=all&per_page=100`);

  // Page views are optional: a school can turn Canvas analytics off.
  const activity = new Map();
  let activityError = null;
  const studentIds = new Set(enrollments.filter((row) => ["active", "completed"].includes(row.enrollment_state)).map((row) => row.user_id));
  for (const userId of studentIds) {
    try {
      activity.set(userId, await client.get(`${path}/analytics/users/${userId}/activity`));
    } catch (error) {
      if (![401, 403, 404].includes(error.status)) throw error;
      activityError = error.message;
      if (!activity.size) break;
    }
  }
  return { course, sections, teachers, enrollments, groups, submissions, activity, activityError };
}

function saveCourse(db, origin, data) {
  const findId = db.prepare("SELECT local_id FROM canvas_ids WHERE origin = ? AND kind = ? AND canvas_id = ?");
  const saveId = db.prepare("INSERT INTO canvas_ids (origin, kind, canvas_id, local_id) VALUES (?, ?, ?, ?)");
  const localId = (kind, id) => findId.get(origin, kind, String(id))?.local_id;
  const remember = (kind, id, local) => { saveId.run(origin, kind, String(id), local); return Number(local); };
  const warnings = [];
  const counts = { sections: 0, students: 0, assignments: 0, submissions: 0, activityHours: 0 };
  const { course } = data;

  // Program is not in Canvas, so imported students share one clearly named placeholder.
  db.prepare("INSERT OR IGNORE INTO specializations (name, code) VALUES ('Canvas import', 'CANVAS')").run();
  db.prepare(`INSERT OR IGNORE INTO programs (specialization_id, name, code)
    SELECT id, 'Canvas import (program not set)', 'CANVAS' FROM specializations WHERE code = 'CANVAS'`).run();
  const programId = db.prepare("SELECT id FROM programs WHERE code = 'CANVAS'").get().id;

  // --- Term ---
  const term = course.term || { id: course.enrollment_term_id || "none", name: "No term" };
  const start = day(term.start_at || course.start_at || course.created_at) || day(new Date());
  const end = day(term.end_at || course.end_at) || OPEN_END;
  const today = day(new Date());
  const current = start <= today && today <= end ? 1 : 0;
  let termId = localId("term", term.id);
  if (termId) {
    // A term without its own dates keeps the widest range of its courses.
    db.prepare("UPDATE terms SET start_date = MIN(start_date, ?), end_date = CASE WHEN ? THEN ? ELSE MAX(end_date, ?) END WHERE id = ?")
      .run(start, term.end_at ? 1 : 0, end, end, termId);
  } else {
    const taken = db.prepare("SELECT 1 FROM terms WHERE name = ?").get(term.name);
    termId = remember("term", term.id, db.prepare("INSERT INTO terms (name, code, start_date, end_date, is_current) VALUES (?, ?, ?, ?, ?)")
      .run(taken ? `${term.name} (Canvas ${term.id})` : term.name, `canvas-${term.id}`, start, end, current).lastInsertRowid);
  }

  // --- People ---
  const user = (person, role) => {
    const known = localId("user", person.id);
    const name = person.name || `Canvas user ${person.id}`;
    if (known) {
      if (db.prepare("SELECT role FROM users WHERE id = ?").get(known).role !== role) return null;
      db.prepare("UPDATE users SET name = ? WHERE id = ?").run(name, known);
      return known;
    }
    const address = [person.email, person.login_id].find((value) => /^\S+@\S+\.\S+$/.test(value || ""));
    const email = address ? address.toLowerCase() : `canvas-${person.id}@canvas.invalid`;
    const existing = db.prepare("SELECT id, role FROM users WHERE lower(email) = ?").get(email);
    if (existing) return existing.role === role ? remember("user", person.id, existing.id) : null;
    // Nobody knows this password: imported people sign in by opening PlugLytics from Canvas.
    const password = bcrypt.hashSync(crypto.randomBytes(24).toString("hex"), 4);
    return remember("user", person.id, db.prepare("INSERT INTO users (email, password_hash, role, name) VALUES (?, ?, ?, ?)")
      .run(email, password, role, name).lastInsertRowid);
  };
  const profile = (table, userId) => db.prepare(`SELECT id FROM ${table} WHERE user_id = ?`).get(userId)?.id;
  const instructor = (person) => {
    const userId = user(person, "instructor");
    if (!userId) return null;
    if (!profile("instructors", userId)) {
      db.prepare("INSERT INTO instructors (id, user_id, department) VALUES (?, ?, 'Canvas import')").run(userId, userId);
    }
    return profile("instructors", userId);
  };
  const student = (person) => {
    const userId = user(person, "student");
    if (!userId) return null;
    if (!profile("students", userId)) {
      const number = person.sis_user_id && !db.prepare("SELECT 1 FROM students WHERE student_number = ?").get(person.sis_user_id)
        ? person.sis_user_id : `CANVAS-${userId}`;
      // Year level is not in Canvas either; 1 is a placeholder until the registrar supplies it.
      db.prepare("INSERT INTO students (id, user_id, program_id, year_level, student_number) VALUES (?, ?, ?, 1, ?)")
        .run(userId, userId, programId, number);
    }
    return profile("students", userId);
  };

  // --- Course and sections ---
  let courseId = localId("course", course.id);
  if (courseId) db.prepare("UPDATE courses SET title = ? WHERE id = ?").run(course.name, courseId);
  else {
    const code = course.course_code || `CANVAS-${course.id}`;
    const taken = db.prepare("SELECT 1 FROM courses WHERE code = ?").get(code);
    courseId = remember("course", course.id, db.prepare("INSERT INTO courses (program_id, code, title) VALUES (?, ?, ?)")
      .run(programId, taken ? `${code} (${course.id})` : code, course.name).lastInsertRowid);
  }
  const teacherIds = new Map();
  for (const row of data.teachers) {
    const id = row.user && instructor(row.user);
    if (id && !teacherIds.has(row.course_section_id)) teacherIds.set(row.course_section_id, id);
    if (id && !teacherIds.has("any")) teacherIds.set("any", id);
  }
  if (!teacherIds.size) throw new Error(`Canvas course ${course.id} has no teacher that can be imported`);
  const sectionIds = new Map();
  for (const section of data.sections) {
    const teacher = teacherIds.get(section.id) || teacherIds.get("any");
    let id = localId("section", section.id);
    if (id) db.prepare("UPDATE sections SET name = ?, instructor_id = ?, term_id = ? WHERE id = ?").run(section.name, teacher, termId, id);
    else {
      id = remember("section", section.id, db.prepare("INSERT INTO sections (course_id, term_id, instructor_id, name) VALUES (?, ?, ?, ?)")
        .run(courseId, termId, teacher, section.name).lastInsertRowid);
    }
    sectionIds.set(section.id, id);
    counts.sections++;
  }

  // --- Enrollments. A student in several sections counts once, in the most current one. ---
  const order = ["active", "completed", "inactive", "deleted"];
  const saveEnrollment = db.prepare(`
    INSERT INTO enrollments (student_id, section_id, status, enrolled_at, final_grade, current_score, final_score, total_activity_time, last_activity_at)
    VALUES (@studentId, @sectionId, @status, @enrolledAt, @finalGrade, @currentScore, @finalScore, @seconds, @lastActivityAt)
    ON CONFLICT(student_id, section_id) DO UPDATE SET status = excluded.status, final_grade = excluded.final_grade,
      current_score = excluded.current_score, final_score = excluded.final_score,
      total_activity_time = excluded.total_activity_time, last_activity_at = excluded.last_activity_at
  `);
  const placed = new Map(); // Canvas user ID -> where the student was saved
  const sorted = data.enrollments.filter((row) => STATUS[row.enrollment_state] && row.user && sectionIds.has(row.course_section_id))
    .sort((a, b) => order.indexOf(a.enrollment_state) - order.indexOf(b.enrollment_state));
  for (const row of sorted) {
    const sectionId = sectionIds.get(row.course_section_id);
    if (placed.has(row.user_id)) {
      const other = placed.get(row.user_id);
      if (other && other.sectionId !== sectionId) {
        db.prepare("UPDATE enrollments SET status = 'dropped' WHERE student_id = ? AND section_id = ?").run(other.studentId, sectionId);
      }
      continue;
    }
    const studentId = student(row.user);
    if (!studentId) {
      placed.set(row.user_id, null);
      warnings.push(`Canvas user ${row.user_id} already has a PlugLytics account with another role and was skipped`);
      continue;
    }
    const status = STATUS[row.enrollment_state];
    const finalScore = row.grades?.final_score ?? null;
    saveEnrollment.run({
      studentId, sectionId, status, finalScore,
      enrolledAt: iso(row.created_at) || iso(new Date()),
      finalGrade: status === "completed" ? finalScore : null,
      currentScore: row.grades?.current_score ?? null,
      seconds: row.total_activity_time ?? null,
      lastActivityAt: iso(row.last_activity_at),
    });
    placed.set(row.user_id, { studentId, sectionId });
    counts.students++;
  }

  // --- Assignments. Canvas has them per course, PlugLytics per section. ---
  const assignmentIds = new Map();
  const removeAssignment = (id) => {
    db.prepare("DELETE FROM quiz_responses WHERE question_id IN (SELECT id FROM quiz_questions WHERE assignment_id = ?)").run(id);
    for (const table of ["quiz_questions", "submissions"]) db.prepare(`DELETE FROM ${table} WHERE assignment_id = ?`).run(id);
    db.prepare("DELETE FROM assignments WHERE id = ?").run(id);
    db.prepare("DELETE FROM canvas_ids WHERE kind = 'assignment' AND local_id = ?").run(id);
  };
  const usedAssignments = new Set();
  for (const group of data.groups) {
    for (const item of group.assignments || []) {
      if (item.published === false || (item.submission_types || []).includes("not_graded")) continue;
      // Work without a due date is shown as due when the course ends.
      const dueAt = iso(item.due_at || item.lock_at || course.end_at) || `${end}T23:59:00Z`;
      const values = [item.name, assignmentKind(item, group.name), item.points_possible || 0, dueAt];
      for (const [canvasSection, sectionId] of sectionIds) {
        const key = `${item.id}:${canvasSection}`;
        let id = localId("assignment", key);
        if (id) db.prepare("UPDATE assignments SET title = ?, kind = ?, max_score = ?, due_at = ? WHERE id = ?").run(...values, id);
        else id = remember("assignment", key, db.prepare("INSERT INTO assignments (title, kind, max_score, due_at, section_id) VALUES (?, ?, ?, ?, ?)").run(...values, sectionId).lastInsertRowid);
        assignmentIds.set(`${item.id}:${sectionId}`, id);
        usedAssignments.add(id);
      }
      counts.assignments++;
    }
  }
  // Deleted or unpublished in Canvas since the last import.
  for (const sectionId of sectionIds.values()) {
    for (const { id } of db.prepare(`SELECT a.id FROM assignments a JOIN canvas_ids x ON x.kind = 'assignment' AND x.local_id = a.id
      WHERE a.section_id = ? AND x.origin = ?`).all(sectionId, origin)) {
      if (!usedAssignments.has(id)) removeAssignment(id);
    }
  }

  // --- Submissions ---
  const clearSubmission = db.prepare("DELETE FROM submissions WHERE assignment_id = ? AND student_id = ?");
  const addSubmission = db.prepare(`
    INSERT INTO submissions (assignment_id, student_id, score, submitted_at, status, excused, seconds_late, points_deducted, graded_at, posted_at)
    VALUES (@assignmentId, @studentId, @score, @submittedAt, @status, @excused, @secondsLate, @pointsDeducted, @gradedAt, @postedAt)
  `);
  for (const row of data.submissions) {
    const place = placed.get(row.user_id);
    const assignmentId = place && assignmentIds.get(`${row.assignment_id}:${place.sectionId}`);
    if (!assignmentId) continue;
    clearSubmission.run(assignmentId, place.studentId);
    const mapped = mapSubmission(row);
    if (!mapped) continue;
    addSubmission.run({ assignmentId, studentId: place.studentId, ...mapped });
    counts.submissions++;
  }

  // --- Activity ---
  const addActivity = db.prepare(`INSERT INTO activity_logs (student_id, section_id, action, page_views, participations, occurred_at)
    VALUES (?, ?, 'canvas_activity', ?, ?, ?)`);
  for (const [userId, activity] of data.activity) {
    const place = placed.get(userId);
    if (!place) continue;
    db.prepare("DELETE FROM activity_logs WHERE student_id = ? AND section_id = ? AND action = 'canvas_activity'").run(place.studentId, place.sectionId);
    for (const row of mapActivity(activity)) {
      addActivity.run(place.studentId, place.sectionId, row.pageViews, row.participations, row.hour);
      counts.activityHours++;
    }
  }
  if (data.activityError) warnings.push(`Page views are incomplete: ${data.activityError}`);
  return { course: course.name, counts, warnings };
}

async function importCourses(db, client, courseIds) {
  if (!courseIds.length) throw new Error("List the Canvas course IDs to import (CANVAS_COURSE_IDS or on the command line).");
  ensureTables(db);
  const results = [];
  for (const id of courseIds) {
    try {
      const data = await fetchCourse(client, id);
      results.push({ id, ok: true, ...db.transaction(() => saveCourse(db, client.origin, data))() });
    } catch (error) {
      results.push({ id, ok: false, error: error.message });
    }
  }
  return results;
}

// Keeps a connected server up to date: once at start, then every 24 hours.
// Off unless the Canvas address, token and course IDs are all set. Not used on
// Vercel, where the database is temporary and background work does not run.
function startCanvasSync(db, { settings, createClient, env = process.env, log = console } = {}) {
  if (env.VERCEL || !settings.baseUrl || !settings.token || !settings.courseIds.length) return null;
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      for (const row of await importCourses(db, createClient(settings), settings.courseIds)) {
        if (row.ok) log.log(`Canvas course ${row.id} imported: ${JSON.stringify(row.counts)}`);
        else log.error(`Canvas course ${row.id} was not imported: ${row.error}`);
        for (const warning of row.warnings || []) log.warn(warning);
      }
    } catch (error) {
      log.error(`Canvas import failed: ${error.message}`);
    } finally { running = false; }
  };
  const timer = setInterval(run, 24 * 60 * 60 * 1000);
  timer.unref();
  return { first: run(), stop: () => clearInterval(timer) };
}

module.exports = { importCourses, startCanvasSync, mapSubmission, mapActivity, assignmentKind };
