const Database = require("better-sqlite3");
const request = require("supertest");
const app = require("../src/app");
const db = require("../src/db");
const { CANVAS_COLUMNS, ensureCanvasColumns, enrollmentReasons, workReasons } = require("../src/canvasMetrics");

async function login(email) {
  const response = await request(app).post("/api/v1/auth/login").send({ email, password: "Demo123!" });
  return response.body.data.token;
}
const get = (path, token) => request(app).get(`/api/v1${path}`).set("Authorization", `Bearer ${token}`);

// Runs a change to the seeded data, then puts the original row back.
async function withRow(table, id, changes, run) {
  const original = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id);
  const write = (values) => db.prepare(
    `UPDATE ${table} SET ${Object.keys(changes).map((key) => `${key} = @${key}`).join(", ")} WHERE id = @id`
  ).run({ ...Object.fromEntries(Object.keys(changes).map((key) => [key, values[key]])), id });
  write(changes);
  try { return await run(); } finally { write(original); }
}

describe("Canvas metric rules", () => {
  test("flags follow the thresholds", () => {
    expect(workReasons({ missing: 1, attendancePercent: 75 })).toEqual([]);
    expect(workReasons({ missing: 2, attendancePercent: 74.9 })).toEqual(["2 missing submissions", "Attendance is 74.9%"]);
    expect(workReasons({ missing: 0, attendancePercent: null })).toEqual([]);
    expect(enrollmentReasons({ status: "active", currentScore: 60, daysInactive: 6, neverOpened: 0 })).toEqual([]);
    expect(enrollmentReasons({ status: "active", currentScore: 59.9, daysInactive: 7, neverOpened: 0 }))
      .toEqual(["Current score is 59.9%", "No Canvas activity for 7 days"]);
    expect(enrollmentReasons({ status: "active", currentScore: null, daysInactive: null, neverOpened: 1 }))
      .toEqual(["Has not opened the course in Canvas"]);
  });

  test("score and activity do not flag a finished course or missing Canvas data", () => {
    expect(enrollmentReasons({ status: "completed", currentScore: 10, daysInactive: 400, neverOpened: 1 })).toEqual([]);
    expect(enrollmentReasons({ status: "active", currentScore: null, daysInactive: null, neverOpened: 0 })).toEqual([]);
  });

  test("older databases gain the Canvas columns without losing data", () => {
    const old = new Database(":memory:");
    old.exec(`
      CREATE TABLE enrollments (id INTEGER PRIMARY KEY, status TEXT);
      CREATE TABLE activity_logs (id INTEGER PRIMARY KEY, minutes INTEGER);
      CREATE TABLE submissions (id INTEGER PRIMARY KEY, score REAL, submitted_at TEXT);
      INSERT INTO submissions VALUES (1, 40, '2025-01-01T00:00:00Z'), (2, NULL, NULL);
    `);
    const total = Object.values(CANVAS_COLUMNS).flatMap(Object.keys).length;
    expect(ensureCanvasColumns(old)).toHaveLength(total);
    expect(ensureCanvasColumns(old)).toEqual([]);
    expect(old.prepare("SELECT score, excused, posted_at FROM submissions ORDER BY id").all()).toEqual([
      { score: 40, excused: 0, posted_at: "2025-01-01T00:00:00Z" },
      { score: null, excused: 0, posted_at: null },
    ]);
    old.close();
  });
});

describe("student metrics", () => {
  let token;
  let studentId;
  let sample;

  beforeAll(async () => {
    token = await login("student@pluglytics.local");
    studentId = db.prepare("SELECT id FROM students WHERE student_number = 'STU-0001'").get().id;
    sample = db.prepare(`
      SELECT s.id, a.id AS assignmentId, a.section_id AS sectionId, c.code
      FROM submissions s JOIN assignments a ON a.id = s.assignment_id
      JOIN sections sec ON sec.id = a.section_id JOIN courses c ON c.id = sec.course_id
      WHERE s.student_id = ? AND s.score IS NOT NULL AND a.kind = 'exam' ORDER BY s.id LIMIT 1
    `).get(studentId);
  });

  const progress = async () => (await get(`/student/progress?course=${sample.code}`, token)).body.data[0];

  test("excused work leaves the progress total and is not overdue", async () => {
    const before = await progress();
    await withRow("submissions", sample.id, { excused: 1, submitted_at: null, status: "missing", score: null }, async () => {
      expect((await progress()).totalItems).toBe(before.totalItems - 1);
      const deadlines = await get(`/student/deadlines?course=${sample.code}&limit=100`, token);
      expect(deadlines.body.data.find((row) => row.assignmentId === sample.assignmentId).status).toBe("excused");
    });
  });

  test("a grade Canvas has not posted is never shown to the student", async () => {
    const grades = async () => (await get(`/student/grades?course=${sample.code}`, token)).body.data[0];
    expect((await grades()).examAverage).toEqual(expect.any(Number));
    await withRow("submissions", sample.id, { posted_at: null }, async () => {
      expect((await grades()).examAverage).toBeNull();
    });
  });

  test("grades and GPA use the Canvas current score", async () => {
    const enrollment = db.prepare("SELECT id FROM enrollments WHERE student_id = ? AND section_id = ?").get(studentId, sample.sectionId);
    await withRow("enrollments", enrollment.id, { current_score: 95 }, async () => {
      const response = await get(`/student/grades?course=${sample.code}`, token);
      expect(response.body.data[0]).toMatchObject({ currentScore: 95, gpa: 4 });
    });
  });

  test("the Canvas summary matches the stored Canvas data and shows every submission status", async () => {
    const { data } = (await get("/student/canvas-summary?term=2025-1", token)).body;
    expect(data).toHaveLength(5);
    for (const row of data) {
      const stored = db.prepare(`SELECT e.* FROM enrollments e JOIN sections sec ON sec.id = e.section_id
        JOIN courses c ON c.id = sec.course_id JOIN terms t ON t.id = sec.term_id
        WHERE e.student_id = ? AND c.code = ? AND t.code = '2025-1'`).get(studentId, row.courseCode);
      const work = db.prepare(`SELECT s.status, s.excused FROM submissions s JOIN assignments a ON a.id = s.assignment_id
        WHERE s.student_id = ? AND a.section_id = ?`).all(studentId, stored.section_id);
      const count = (status) => work.filter((item) => !item.excused && item.status === status).length;
      expect(row).toMatchObject({
        currentScore: stored.current_score, finalScore: stored.final_score, onTime: count("submitted"),
        late: count("late"), missing: count("missing"), excused: work.filter((item) => item.excused).length,
      });
    }
    for (const key of ["onTime", "late", "missing", "excused", "pageViews", "participations"]) {
      expect(data.reduce((total, row) => total + row[key], 0)).toBeGreaterThan(0);
    }
  });

  test("activity reports page views and participations for every course", async () => {
    const response = await get("/student/activity-summary", token);
    const expected = db.prepare("SELECT SUM(page_views) AS v, SUM(participations) AS p FROM activity_logs WHERE student_id = ?").get(studentId);
    const sum = (key) => response.body.data.reduce((total, row) => total + row[key], 0);
    expect(sum("pageViews")).toBe(expected.v);
    expect(sum("participations")).toBe(expected.p);
    expect(response.body.data[0]).not.toHaveProperty("minutesLearning");

    const empty = await get("/student/activity-summary?from=2023-08-15&to=2023-08-16", token);
    expect(empty.body.data.length).toBeGreaterThan(0);
    expect(empty.body.data.every((row) => row.pageViews === 0)).toBe(true);
  });

  test("an inactive, low-scoring active course appears in the check-in", async () => {
    const enrollment = db.prepare("SELECT id FROM enrollments WHERE student_id = ? AND section_id = ?").get(studentId, sample.sectionId);
    await withRow("enrollments", enrollment.id, { status: "active", current_score: 41, last_activity_at: "2023-09-01T00:00:00Z" }, async () => {
      const { reasons } = (await get("/student/risk", token)).body.data;
      expect(reasons).toContain(`${sample.code}: Current score is 41%`);
      expect(reasons.some((reason) => reason.startsWith(`${sample.code}: No Canvas activity for`))).toBe(true);
    });
  });
});

describe("instructor metrics", () => {
  let token;
  let instructorId;
  beforeAll(async () => {
    token = await login("instructor@pluglytics.local");
    instructorId = db.prepare("SELECT i.id FROM instructors i JOIN users u ON u.id = i.user_id WHERE u.email = 'instructor@pluglytics.local'").get().id;
  });

  const submissions = () => db.prepare(`
    SELECT s.*, a.id AS assignmentId FROM submissions s
    JOIN assignments a ON a.id = s.assignment_id
    JOIN sections sec ON sec.id = a.section_id
    JOIN enrollments e ON e.section_id = sec.id AND e.student_id = s.student_id
    WHERE sec.instructor_id = ? AND e.status IN ('active','completed')
  `).all(instructorId);

  test("submission breakdown leaves excused work out of the rate", async () => {
    const { data } = (await get("/instructor/assignments", token)).body;
    const all = submissions();
    expect(data.reduce((total, row) => total + row.excused, 0)).toBeGreaterThan(0);
    for (const row of data) {
      const own = all.filter((item) => item.assignmentId === row.assignmentId);
      const counted = own.filter((item) => !item.excused);
      const late = counted.filter((item) => item.status === "late").length;
      const onTime = counted.filter((item) => item.status === "submitted").length;
      expect(row).toMatchObject({ onTime, late, submitted: onTime + late, excused: own.length - counted.length });
      if (!counted.length) expect(row.submissionRate).toBeNull();
      else expect(row.submissionRate).toBeCloseTo(((onTime + late) / counted.length) * 100, 0);
    }
  });

  test("grading status counts ungraded and unposted work in owned sections only", async () => {
    const { data } = (await get("/instructor/grading", token)).body;
    const turnedIn = submissions().filter((item) => item.submitted_at && !item.excused);
    const sum = (key) => data.reduce((total, row) => total + row[key], 0);
    expect(sum("submitted")).toBe(turnedIn.length);
    expect(sum("needsGrading")).toBe(turnedIn.filter((item) => !item.graded_at).length);
    expect(sum("needsGrading")).toBeGreaterThan(0);
    expect(sum("gradedNotPosted")).toBe(turnedIn.filter((item) => item.graded_at && !item.posted_at).length);
    expect((await get("/instructor/grading", await login("student@pluglytics.local"))).status).toBe(403);
  });

  test("follow-up list includes a student who stopped using Canvas", async () => {
    const enrollment = db.prepare(`
      SELECT e.id, u.name, c.code FROM enrollments e JOIN sections sec ON sec.id = e.section_id
      JOIN courses c ON c.id = sec.course_id JOIN students st ON st.id = e.student_id JOIN users u ON u.id = st.user_id
      WHERE sec.instructor_id = ? AND e.status = 'active' ORDER BY e.id LIMIT 1
    `).get(instructorId);
    await withRow("enrollments", enrollment.id, { last_activity_at: "2025-03-01T00:00:00Z", current_score: 90 }, async () => {
      const { data } = (await get("/instructor/at-risk", token)).body;
      const row = data.find((item) => item.studentName === enrollment.name && item.courseCode === enrollment.code);
      expect(row.reasons).toContain("No Canvas activity for 76 days");
    });
  });

  test("roster and engagement use Canvas fields", async () => {
    const section = db.prepare("SELECT id FROM sections WHERE instructor_id = ? ORDER BY id LIMIT 1").get(instructorId);
    const { students } = (await get(`/instructor/sections/${section.id}/roster`, token)).body.data;
    const scores = db.prepare(`SELECT u.name, e.current_score FROM enrollments e JOIN students st ON st.id = e.student_id
      JOIN users u ON u.id = st.user_id WHERE e.section_id = ?`).all(section.id);
    for (const student of students) {
      expect(student.currentGrade).toBe(scores.find((row) => row.name === student.studentName).current_score);
      expect(student).toHaveProperty("lastActivityAt");
    }
    const { data } = (await get("/instructor/engagement", token)).body;
    expect(data[0]).toEqual(expect.objectContaining({ pageViews: expect.any(Number), participations: expect.any(Number) }));
    expect(data[0]).not.toHaveProperty("minutes");
  });
});

describe("admin Canvas course activity", () => {
  test("reports per-student activity and withholds small courses", async () => {
    const token = await login("admin@pluglytics.local");
    const { data } = (await get("/admin/operations/canvas-activity?term=2025-1", token)).body;
    expect(data.length).toBeGreaterThan(0);
    expect(data.every((row) => row.students >= 5)).toBe(true);
    const row = data[0];
    const expected = db.prepare(`
      SELECT SUM(al.page_views) AS views FROM activity_logs al
      JOIN sections sec ON sec.id = al.section_id JOIN courses c ON c.id = sec.course_id JOIN terms t ON t.id = sec.term_id
      JOIN enrollments e ON e.section_id = sec.id AND e.student_id = al.student_id AND e.status IN ('active','completed')
      WHERE c.code = ? AND t.code = '2025-1'
    `).get(row.courseCode);
    expect(row.pageViewsPerStudent).toBeCloseTo(expected.views / row.students, 0);
    expect((await get("/admin/operations/canvas-activity", await login("instructor@pluglytics.local"))).status).toBe(403);
  });
});
