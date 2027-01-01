const fs = require("fs");
const os = require("os");
const path = require("path");
const { seed, cleanup, writeClient, gradeFields, parseArgs, studentProfile, rng } = require("../scripts/seed-canvas-sandbox");

const ORIGIN = "https://sandbox.example";

// A small in-memory Canvas that answers the write calls the seeding script makes.
function fakeCanvas({ failOnce = null } = {}) {
  let nextId = 1000;
  const id = () => nextId++;
  const db = { courses: {}, users: {}, enrollments: [], quizzes: {}, quizSubs: {}, submissions: {}, grades: {}, deleted: [] };
  const calls = [];
  let failed = false;

  const reply = (status, body) => ({ ok: status < 400, status, text: async () => (body === undefined ? "" : JSON.stringify(body)) });

  const fetchImpl = async (input, options) => {
    const url = new URL(input);
    const method = options.method;
    const form = options.body ? Object.fromEntries([...options.body].reduce((map, [k, v]) => map.set(k, map.has(k) ? [].concat(map.get(k), v) : v), new Map())) : {};
    const asUser = url.searchParams.get("as_user_id");
    const p = url.pathname.replace("/api/v1", "");
    calls.push({ method, p, asUser, form });
    if (failOnce && !failed && failOnce(method, p)) { failed = true; return reply(500, { error: "boom" }); }
    let m;
    if (method === "GET" && (m = p.match(/^\/accounts\/(\w+)$/))) return reply(200, { id: 1 });
    if (method === "POST" && p === "/accounts/1/courses") { const c = id(); db.courses[c] = form; return reply(200, { id: c }); }
    if (method === "POST" && /^\/courses\/\d+\/sections$/.test(p)) return reply(200, { id: id() });
    if (method === "GET" && (m = p.match(/^\/users\/sis_user_id:(.+)$/))) {
      const found = Object.entries(db.users).find(([, u]) => u["pseudonym[sis_user_id]"] === decodeURIComponent(m[1]));
      return found ? reply(200, { id: Number(found[0]) }) : reply(404, { errors: [] });
    }
    if (method === "POST" && p === "/accounts/1/users") { const u = id(); db.users[u] = form; return reply(200, { id: u }); }
    if (method === "POST" && /^\/sections\/\d+\/enrollments$/.test(p)) { db.enrollments.push(form); return reply(200, { id: id() }); }
    if (method === "POST" && /^\/courses\/\d+\/assignment_groups$/.test(p)) return reply(200, { id: id() });
    if (method === "POST" && /^\/courses\/\d+\/assignments$/.test(p)) return reply(200, { id: id() });
    if (method === "POST" && /^\/courses\/\d+\/quizzes$/.test(p)) { const q = id(); db.quizzes[q] = { questions: [] }; return reply(200, { id: q }); }
    if (method === "POST" && (m = p.match(/^\/courses\/\d+\/quizzes\/(\d+)\/questions$/))) {
      const answers = [100, 0, 0, 0].map((weight) => ({ id: id(), weight }));
      db.quizzes[m[1]].questions.push(answers);
      return reply(200, { id: id(), answers });
    }
    if (method === "PUT" && (m = p.match(/^\/courses\/\d+\/quizzes\/(\d+)$/))) return reply(200, { id: Number(m[1]), assignment_id: 9000 + Number(m[1]) });
    if (method === "POST" && (m = p.match(/^\/courses\/\d+\/quizzes\/(\d+)\/submissions$/))) {
      const key = `${m[1]}:${asUser}`;
      if (db.quizSubs[key]) return reply(409, { message: "already started" });
      db.quizSubs[key] = { id: id(), attempt: 1, validation_token: "t", workflow_state: "untaken", answers: null };
      return reply(200, { quiz_submissions: [db.quizSubs[key]] });
    }
    if (method === "GET" && (m = p.match(/^\/courses\/\d+\/quizzes\/(\d+)\/submission$/))) return reply(200, { quiz_submissions: [db.quizSubs[`${m[1]}:${asUser}`]] });
    if (method === "POST" && (m = p.match(/^\/quiz_submissions\/(\d+)\/questions$/))) {
      const sub = Object.values(db.quizSubs).find((s) => s.id === Number(m[1]));
      sub.answers = form["quiz_questions[][answer]"];
      return reply(200, { quiz_submission_questions: [] });
    }
    if (method === "POST" && (m = p.match(/^\/courses\/\d+\/quizzes\/\d+\/submissions\/(\d+)\/complete$/))) {
      Object.values(db.quizSubs).find((s) => s.id === Number(m[1])).workflow_state = "complete";
      return reply(200, { quiz_submissions: [] });
    }
    if (method === "POST" && (m = p.match(/^\/courses\/\d+\/assignments\/(\d+)\/submissions$/))) {
      db.submissions[`${m[1]}:${asUser}`] = form;
      return reply(200, { id: id() });
    }
    if (method === "PUT" && (m = p.match(/^\/courses\/\d+\/assignments\/(\d+)\/submissions\/(\d+)$/))) {
      db.grades[`${m[1]}:${m[2]}`] = form;
      return reply(200, { id: id() });
    }
    if (method === "DELETE") { db.deleted.push(p); return reply(200, {}); }
    return reply(404, { errors: [{ message: `fake Canvas has no ${method} ${p}` }] });
  };
  return { db, calls, client: writeClient({ baseUrl: ORIGIN, token: "secret" }, { fetchImpl, wait: async () => {} }) };
}

describe("Canvas sandbox seeding", () => {
  let dir;
  let stateFile;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "seed-")); stateFile = path.join(dir, "state.json"); });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));
  const quiet = () => {};

  test("creates the course, students, work and grades, with no invitation emails", async () => {
    const canvas = fakeCanvas();
    const result = await seed({ canvas: canvas.client, options: { students: 12 }, stateFile, log: quiet });
    expect(result.students).toBe(12);
    const users = Object.values(canvas.db.users);
    expect(users).toHaveLength(13); // 12 students + 1 teacher
    for (const user of users) {
      expect(user["pseudonym[unique_id]"]).toMatch(/@pluglytics-test\.example$/);
      expect(user["pseudonym[send_confirmation]"]).toBe("false");
      expect(user["communication_channel[skip_confirmation]"]).toBe("true");
    }
    expect(canvas.db.enrollments.every((e) => e["enrollment[notify]"] === "false" && e["enrollment[enrollment_state]"] === "active")).toBe(true);
    expect(canvas.db.enrollments.filter((e) => e["enrollment[type]"] === "StudentEnrollment")).toHaveLength(12);
    // Students submit as themselves; grades are given by the token owner (no as_user_id).
    expect(canvas.calls.filter((c) => c.p.endsWith("/submissions") && c.method === "POST" && /assignments/.test(c.p)).every((c) => c.asUser)).toBe(true);
    expect(canvas.calls.filter((c) => c.method === "PUT" && /submissions\/\d+$/.test(c.p)).every((c) => !c.asUser)).toBe(true);
    // Every quiz that was started was also finished.
    const subs = Object.values(canvas.db.quizSubs);
    expect(subs.length).toBeGreaterThan(0);
    expect(subs.every((s) => s.workflow_state === "complete" && s.answers.length > 0)).toBe(true);
    expect(canvas.calls.some((c) => c.asUser === null && c.p.includes("/quiz_submissions/"))).toBe(false);
  });

  test("running again creates nothing twice", async () => {
    const canvas = fakeCanvas();
    await seed({ canvas: canvas.client, options: { students: 6 }, stateFile, log: quiet });
    const before = canvas.calls.length;
    await seed({ canvas: canvas.client, options: { students: 6 }, stateFile, log: quiet });
    const again = canvas.calls.slice(before).filter((c) => c.method !== "GET");
    expect(again).toEqual([]);
  });

  test("a bigger second run flags the new students' quizzes too", async () => {
    const canvas = fakeCanvas();
    await seed({ canvas: canvas.client, options: { students: 3 }, stateFile, log: quiet });
    await seed({ canvas: canvas.client, options: { students: 60 }, stateFile, log: quiet });
    const state = JSON.parse(fs.readFileSync(stateFile, "utf8"));
    const expected = Object.entries(state.work).flatMap(([key, work]) => ["q1", "q2", "q3"]
      .filter((q) => work[`${q}-status`] !== "on_time").map((q) => `${key}:${q}`));
    expect(expected.length).toBeGreaterThan(0);
    expect(Object.keys(state.flagged).sort()).toEqual(expected.sort());
  });

  test("continues after a failure without duplicating students", async () => {
    let enrollments = 0;
    const canvas = fakeCanvas({ failOnce: (method, p) => method === "POST" && /enrollments$/.test(p) && ++enrollments === 5 });
    // A 500 is retried automatically, so the run still finishes.
    await seed({ canvas: canvas.client, options: { students: 6 }, stateFile, log: quiet });
    expect(canvas.db.enrollments.filter((e) => e["enrollment[type]"] === "StudentEnrollment")).toHaveLength(6);
    expect(Object.keys(canvas.db.users)).toHaveLength(7);
  });

  test("the same seed gives the same students and levels", () => {
    const a = rng(5); const b = rng(5);
    expect(studentProfile(0, a)).toEqual(studentProfile(0, b));
    expect(studentProfile(41, rng(1)).email).toBe("student042@pluglytics-test.example");
  });

  test("grade fields mark late, missing and excused work", () => {
    expect(gradeFields({ result: "on_time" }, 88)).toEqual({ submission: { posted_grade: 88, late_policy_status: "none" } });
    expect(gradeFields({ result: "late" }, 70).submission).toMatchObject({ posted_grade: 70, late_policy_status: "late" });
    expect(gradeFields({ result: "missing" }).submission).toEqual({ late_policy_status: "missing", posted_grade: 0 });
    expect(gradeFields({ result: "excused" }).submission).toEqual({ excuse: true });
  });

  test("cleanup deletes the course and every test user", async () => {
    const canvas = fakeCanvas();
    const { courseId } = await seed({ canvas: canvas.client, options: { students: 3 }, stateFile, log: quiet });
    await cleanup({ canvas: canvas.client, stateFile, log: quiet });
    expect(canvas.db.deleted).toContain(`/courses/${courseId}`);
    expect(canvas.db.deleted.filter((p) => p.startsWith("/accounts/1/users/"))).toHaveLength(4);
    expect(JSON.parse(fs.readFileSync(stateFile, "utf8"))).toEqual({});
  });

  test("refuses plain http and unknown options", () => {
    expect(() => writeClient({ baseUrl: "http://canvas.example", token: "x" })).toThrow(/https/);
    expect(() => parseArgs(["--nope"])).toThrow(/Unknown option/);
    expect(() => parseArgs(["--students", "0"])).toThrow(/1 to 999/);
    expect(parseArgs(["--students", "20"])).toEqual({ mode: "seed", options: { students: 20 } });
  });
});
