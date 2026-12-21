const fs = require("fs");
const path = require("path");
const Database = require("better-sqlite3");
const { canvasClient, canvasSettings, nextLink } = require("../src/canvas/client");
const { importCourses, startCanvasSync, mapSubmission, mapActivity, assignmentKind } = require("../src/canvas/importer");

const ORIGIN = "https://school.example";
const schema = fs.readFileSync(path.join(__dirname, "../src/schema.sql"), "utf8");
const student = (id, extra = {}) => ({
  user_id: id, course_section_id: 11, enrollment_state: "active", created_at: "2026-01-05T00:00:00Z",
  last_activity_at: "2026-02-01T10:00:00Z", total_activity_time: 3600,
  grades: { current_score: 88.5, final_score: 70 },
  user: { id, name: `Learner ${id}`, email: `learner${id}@school.example` }, ...extra,
});
const submission = (user, assignment, extra = {}) => ({
  user_id: user, assignment_id: assignment, score: null, submitted_at: null, graded_at: null, posted_at: null,
  late: false, missing: false, excused: false, seconds_late: 0, points_deducted: null, workflow_state: "unsubmitted", ...extra,
});

// A small Canvas: lists are served one row per page, so paging is always used.
function fakeCanvas() {
  const p = "/api/v1/courses/7";
  const data = {
    [p]: { id: 7, name: "Biology 101", course_code: "BIO101", term: { id: 3, name: "Term 3", start_at: "2026-01-01T00:00:00Z", end_at: null } },
    [`${p}/sections`]: [{ id: 11, name: "BIO A" }, { id: 12, name: "BIO B" }],
    teachers: [{ course_section_id: 11, user: { id: 1, name: "Teacher One", email: "teacher@school.example" } }],
    students: [student(21), student(22, { total_activity_time: 0, last_activity_at: null }), student(22, { course_section_id: 12 }), student(23, { enrollment_state: "inactive" })],
    [`${p}/assignment_groups`]: [
      { name: "Homework", assignments: [
        { id: 31, name: "Lab", points_possible: 20, due_at: "2026-01-20T23:59:00Z", published: true, submission_types: ["online_upload"] },
        { id: 32, name: "Draft", points_possible: 5, due_at: null, published: false, submission_types: ["online_upload"] },
      ] },
      { name: "Final Exam", assignments: [{ id: 33, name: "Final", points_possible: 100, due_at: null, published: true, submission_types: ["on_paper"] }] },
    ],
    [`${p}/students/submissions`]: [
      submission(21, 31, { score: 18, submitted_at: "2026-01-21T23:59:00Z", graded_at: "2026-01-23T00:00:00Z", posted_at: "2026-01-23T00:00:00Z", late: true, seconds_late: 86400, points_deducted: 1, workflow_state: "graded" }),
      submission(22, 31, { missing: true }), submission(21, 33),
    ],
    [`${p}/analytics/users/21/activity`]: { page_views: { "2026-02-01T10:00:00-00:00": 12 }, participations: [{ created_at: "2026-02-01T18:30:00+08:00" }] },
    [`${p}/analytics/users/22/activity`]: { page_views: {}, participations: [] },
  };
  const requests = [];
  const fetchImpl = async (input, options) => {
    const url = new URL(input);
    requests.push({ url, options });
    let key = url.pathname;
    if (key.endsWith("/enrollments")) key = url.searchParams.get("type[]") === "TeacherEnrollment" ? "teachers" : "students";
    const body = data[key];
    if (body === undefined || body instanceof Error) return { ok: false, status: body ? 500 : 404, text: async () => "", headers: new Headers() };
    if (!Array.isArray(body)) return { ok: true, json: async () => body, headers: new Headers() };
    const page = Number(url.searchParams.get("page") || 1);
    const next = new URL(url);
    next.searchParams.set("page", page + 1);
    return { ok: true, json: async () => body.slice(page - 1, page), headers: new Headers(page < body.length ? { link: `<${url}>; rel="current", <${next}>; rel="next"` } : {}) };
  };
  return { data, requests, p, client: canvasClient({ baseUrl: ORIGIN, token: "secret" }, { fetchImpl, wait: async () => {} }) };
}

describe("Canvas import", () => {
  let db;
  let canvas;
  beforeEach(() => { db = new Database(":memory:"); db.exec(schema); canvas = fakeCanvas(); });
  afterEach(() => db.close());
  const all = (sql) => db.prepare(sql).all();

  test("saves the Canvas values the metrics read, following every page", async () => {
    const [result] = await importCourses(db, canvas.client, ["7"]);
    expect(result).toMatchObject({ ok: true, warnings: [], counts: { sections: 2, students: 3, assignments: 2, submissions: 2, activityHours: 1 } });
    expect(all("SELECT u.name, e.status, e.current_score, e.final_score, e.total_activity_time, e.last_activity_at FROM enrollments e JOIN students s ON s.id = e.student_id JOIN users u ON u.id = s.user_id ORDER BY u.name")).toEqual([
      { name: "Learner 21", status: "active", current_score: 88.5, final_score: 70, total_activity_time: 3600, last_activity_at: "2026-02-01T10:00:00Z" },
      { name: "Learner 22", status: "active", current_score: 88.5, final_score: 70, total_activity_time: 0, last_activity_at: null },
      { name: "Learner 23", status: "dropped", current_score: 88.5, final_score: 70, total_activity_time: 3600, last_activity_at: "2026-02-01T10:00:00Z" },
    ]);
    expect(all("SELECT a.title, a.kind, s.score, s.status, s.seconds_late, s.points_deducted, s.graded_at, s.posted_at FROM submissions s JOIN assignments a ON a.id = s.assignment_id ORDER BY s.status")).toEqual([
      { title: "Lab", kind: "assignment", score: 18, status: "late", seconds_late: 86400, points_deducted: 1, graded_at: "2026-01-23T00:00:00Z", posted_at: "2026-01-23T00:00:00Z" },
      { title: "Lab", kind: "assignment", score: null, status: "missing", seconds_late: 0, points_deducted: 0, graded_at: null, posted_at: null },
    ]);
    expect(all("SELECT page_views, participations, occurred_at FROM activity_logs")).toEqual([{ page_views: 12, participations: 1, occurred_at: "2026-02-01T10:00:00Z" }]);
    expect(all("SELECT DISTINCT title, kind FROM assignments ORDER BY title")).toEqual([{ title: "Final", kind: "exam" }, { title: "Lab", kind: "assignment" }]);
    expect(canvas.requests.every(({ url, options }) => url.origin === ORIGIN && options.method === undefined)).toBe(true);
  });

  test("running again updates rows, and removes deleted work, without duplicates", async () => {
    await importCourses(db, canvas.client, ["7"]);
    const count = () => ["users", "students", "terms", "courses", "sections", "enrollments", "submissions", "activity_logs"]
      .map((table) => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n);
    const before = count();
    canvas.data.students[0].grades.current_score = 91;
    canvas.data[`${canvas.p}/assignment_groups`].pop();
    expect((await importCourses(db, canvas.client, ["7"]))[0].ok).toBe(true);
    expect(count()).toEqual(before);
    expect(all("SELECT MAX(current_score) AS top FROM enrollments")[0].top).toBe(91);
    expect(all("SELECT DISTINCT title FROM assignments")).toEqual([{ title: "Lab" }]);
  });

  test("a failed download saves nothing", async () => {
    canvas.data[`${canvas.p}/students/submissions`] = new Error("down");
    expect((await importCourses(db, canvas.client, ["7"]))[0]).toMatchObject({ ok: false, error: expect.stringContaining("HTTP 500") });
    expect(all("SELECT id FROM courses")).toEqual([]);
  });

  test("still imports grades when the school has analytics turned off", async () => {
    delete canvas.data[`${canvas.p}/analytics/users/21/activity`];
    const [result] = await importCourses(db, canvas.client, ["7"]);
    expect(result.ok).toBe(true);
    expect(result.warnings[0]).toContain("Page views are incomplete");
  });

  test("never takes over an existing account with another role", async () => {
    db.prepare("INSERT INTO users (email, password_hash, role, name) VALUES ('learner21@school.example', 'x', 'admin', 'Boss')").run();
    const [result] = await importCourses(db, canvas.client, ["7"]);
    expect(result.warnings[0]).toContain("another role");
    expect(all("SELECT role, name FROM users WHERE email = 'learner21@school.example'")).toEqual([{ role: "admin", name: "Boss" }]);
  });

  test("the daily sync runs only when connected, and never on Vercel", async () => {
    const createClient = jest.fn(() => canvas.client);
    const settings = canvasSettings({ CANVAS_BASE_URL: ORIGIN, CANVAS_API_TOKEN: "secret", CANVAS_COURSE_IDS: "7" });
    expect(startCanvasSync(db, { settings: { ...settings, courseIds: [] }, createClient, env: {} })).toBeNull();
    expect(startCanvasSync(db, { settings, createClient, env: { VERCEL: "1" } })).toBeNull();
    const log = { log: jest.fn(), warn: jest.fn(), error: jest.fn() };
    const sync = startCanvasSync(db, { settings, createClient, env: {}, log });
    await sync.first;
    sync.stop();
    expect(log.error).not.toHaveBeenCalled();
    expect(all("SELECT code FROM courses")).toEqual([{ code: "BIO101" }]);
  });
});

test("submission states follow Canvas", () => {
  expect(mapSubmission(submission(1, 1))).toBeNull();
  expect(mapSubmission(submission(1, 1, { excused: true }))).toMatchObject({ status: "missing", excused: 1 });
  expect(mapSubmission(submission(1, 1, { score: 9, workflow_state: "graded" }))).toMatchObject({ status: "submitted", submittedAt: null });
  expect(mapSubmission(submission(1, 1, { score: 0, missing: true }))).toMatchObject({ status: "missing", score: 0 });
  expect(mapSubmission(submission(1, 1, { score: 5, submitted_at: "2026-01-02T00:00:00Z", graded_at: "2026-01-01T00:00:00Z", workflow_state: "graded", grade_matches_current_submission: false })).gradedAt).toBeNull();
});

test("quizzes, exams and hours are recognised", () => {
  expect(assignmentKind({ submission_types: ["online_quiz"] }, "Work")).toBe("quiz");
  expect(assignmentKind({ submission_types: ["external_tool"], is_quiz_lti_assignment: true }, "Work")).toBe("quiz");
  expect(assignmentKind({ submission_types: ["online_quiz"] }, "Midterm")).toBe("exam");
  expect(mapActivity({ page_views: { "2026-01-01T08:00:00+08:00": 3 }, participations: [{ created_at: "2026-01-01T00:59:00Z" }] }))
    .toEqual([{ hour: "2026-01-01T00:00:00Z", pageViews: 3, participations: 1 }]);
});

test("the client retries when Canvas is busy and keeps the token on the Canvas site", async () => {
  const reply = (status, body = [], headers = {}) => ({ ok: status === 200, status, json: async () => body, text: async () => "Rate Limit Exceeded", headers: new Headers(headers) });
  const busy = jest.fn().mockResolvedValueOnce(reply(429)).mockResolvedValueOnce(reply(403)).mockResolvedValue(reply(200, [1]));
  const make = (fetchImpl) => canvasClient({ baseUrl: ORIGIN, token: "secret" }, { fetchImpl, wait: async () => {} });
  expect(await make(busy).list("/courses")).toEqual([1]);
  const evil = jest.fn().mockResolvedValue(reply(200, [1], { link: '<https://evil.example/x>; rel="next"' }));
  await expect(make(evil).list("/courses")).rejects.toThrow("another site");
  expect(evil).toHaveBeenCalledTimes(1);
  expect(nextLink('<https://a/b?x=1>; rel="last"')).toBeNull();
});
