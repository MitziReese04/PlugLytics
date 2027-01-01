// Fills a Canvas SANDBOX with synthetic test data, so the Canvas importer
// (npm run import:canvas) and the dashboard show real numbers instead of demo data.
//
//   npm run seed:canvas                 create or resume (safe to run again)
//   npm run seed:canvas -- --students 20    a smaller run first
//   npm run seed:canvas -- --cleanup    delete the test course and the test users
//
// It creates, in your Canvas account:
//   - one course, published, with two sections
//   - one test teacher and N test students (default 200), with fake .example emails,
//     no invitation emails and no registration needed
//   - assignment groups "Assignments", "Quizzes" and "Exams" (the importer counts "Exams" as exams)
//   - 4 assignments, 2 Classic Quizzes with multiple-choice questions, 1 midterm exam quiz
//   - submissions and grades: each student has a steady "level", so strong students stay
//     strong and about 1 in 8 students is at risk. Some work is late, missing or excused.
//
// Classic Quizzes are really taken as each student (Canvas "masquerading", as_user_id), so
// Canvas grades them itself. New Quizzes cannot be taken through the API: make one by hand
// and take it as the first students (see the printed steps at the end).
//
// NEVER run this against a real school's Canvas. Use a sandbox or a free test account.
// The token must belong to an account admin (creating users and acting as them needs it).
// Progress is saved in data/canvas-seed-state.json, so an interrupted run continues
// where it stopped. That file holds Canvas IDs only, no token.
require("dotenv").config();
const fs = require("fs");
const path = require("path");

const DEFAULTS = {
  students: 200,
  sections: ["Section A", "Section B"],
  emailDomain: "pluglytics-test.example", // .example never receives email
  sisPrefix: "PLT-SEED",
  manualStudents: 10, // get a password, for the New Quiz taken by hand
  concurrency: 4,
  seed: 20270101,
};

// ---------- small helpers ----------

// Repeatable random numbers, so two runs with the same seed give the same grades.
function rng(seed) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const normal = (mean, sd) => {
    const u = Math.max(next(), 1e-9);
    const v = next();
    return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };
  return { next, normal };
}

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const daysFrom = (base, days, hour = 23, minute = 59) => {
  const d = new Date(base);
  d.setUTCDate(d.getUTCDate() + days);
  d.setUTCHours(hour, minute, 0, 0);
  return d.toISOString();
};

const FIRST = ["Alex", "Bea", "Carlo", "Dana", "Enzo", "Faye", "Gio", "Hana", "Ivan", "Jia", "Kai", "Lia",
  "Migs", "Nina", "Oli", "Pia", "Quin", "Rio", "Sam", "Tala", "Uma", "Vince", "Wen", "Xia", "Yuri", "Zoe"];
const LAST = ["Test", "Sample", "Demo", "Trial", "Pilot", "Mock"];

function studentProfile(index, random) {
  const number = String(index + 1).padStart(3, "0");
  // Level 0-100. About 1 in 8 students is at risk (low level, misses more work).
  const atRisk = random.next() < 0.125;
  const level = atRisk ? clamp(random.normal(55, 10), 25, 68) : clamp(random.normal(82, 9), 60, 99);
  return {
    key: `student-${number}`,
    name: `${FIRST[index % FIRST.length]} ${LAST[Math.floor(index / FIRST.length) % LAST.length]} ${number}`,
    email: `student${number}@${DEFAULTS.emailDomain}`,
    sis: `${DEFAULTS.sisPrefix}-S${number}`,
    level,
    atRisk,
  };
}

// What one student does on one item: submit on time, late, miss it, or be excused.
function outcome(student, random) {
  const roll = random.next();
  const missChance = student.atRisk ? 0.22 : 0.04;
  if (roll < missChance) return "missing";
  if (roll < missChance + 0.01) return "excused";
  if (roll < missChance + 0.01 + (student.atRisk ? 0.2 : 0.08)) return "late";
  return "on_time";
}

// ---------- Canvas client (writes allowed; only for this script) ----------

function writeClient({ baseUrl, token }, { fetchImpl = fetch, wait = (ms) => new Promise((r) => setTimeout(r, ms)), log = () => {} } = {}) {
  if (!baseUrl || !token) throw new Error("Set CANVAS_BASE_URL and CANVAS_SEED_TOKEN (or CANVAS_API_TOKEN) in .env first.");
  const base = new URL(baseUrl);
  if (base.protocol !== "https:" && base.hostname !== "127.0.0.1" && base.hostname !== "localhost") {
    throw new Error("CANVAS_BASE_URL must use https");
  }

  // Canvas accepts form fields like user[name]=Ana and answers[][text]=A.
  function form(fields) {
    const body = new URLSearchParams();
    const add = (key, value) => {
      if (value === undefined || value === null) return;
      if (Array.isArray(value)) {
        for (const item of value) {
          if (item && typeof item === "object") for (const [k, v] of Object.entries(item)) add(`${key}[][${k}]`, v);
          else add(`${key}[]`, item);
        }
      } else if (typeof value === "object") {
        for (const [k, v] of Object.entries(value)) add(`${key}[${k}]`, v);
      } else body.append(key, String(value));
    };
    for (const [key, value] of Object.entries(fields || {})) add(key, value);
    return body;
  }

  async function call(method, pathname, fields, { asUser, allow = [] } = {}) {
    const url = new URL(`/api/v1${pathname}`, base);
    if (asUser) url.searchParams.set("as_user_id", String(asUser));
    const hasBody = method !== "GET" && method !== "DELETE";
    if (!hasBody && fields) for (const [k, v] of form(fields)) url.searchParams.append(k, v);
    for (let attempt = 1; ; attempt++) {
      const response = await fetchImpl(url, {
        method,
        headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
        body: hasBody ? form(fields) : undefined,
        redirect: "error",
        signal: AbortSignal.timeout(60000),
      });
      const text = await response.text();
      if (response.ok) return text ? JSON.parse(text) : null;
      if (allow.includes(response.status)) return { __status: response.status, __text: text };
      const limited = response.status === 429 || (response.status === 403 && /rate limit/i.test(text));
      if (attempt < 6 && (limited || response.status >= 500)) {
        log(`      Canvas is busy (HTTP ${response.status}), waiting before try ${attempt + 1}...`);
        await wait(1000 * 2 ** attempt);
        continue;
      }
      const error = new Error(`Canvas answered HTTP ${response.status} for ${method} ${url.pathname}: ${text.slice(0, 300)}`);
      error.status = response.status;
      throw error;
    }
  }

  return {
    get: (p, q, o) => call("GET", p, q, o),
    post: (p, f, o) => call("POST", p, f, o),
    put: (p, f, o) => call("PUT", p, f, o),
    del: (p, f, o) => call("DELETE", p, f, o),
  };
}

// Runs fn over items with a few requests at a time (Canvas limits speed per token).
async function eachLimited(items, limit, fn) {
  let index = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (index < items.length) {
      const mine = index++;
      await fn(items[mine], mine);
    }
  });
  await Promise.all(workers);
}

// ---------- the plan: what gets created ----------

function buildPlan(now = new Date()) {
  // A term that started 6 weeks ago and ends in 10 weeks. Past work has due dates in the past.
  const start = daysFrom(now, -42, 0, 0);
  return {
    course: {
      name: "PlugLytics Test Course (synthetic data)",
      code: "PLT-TEST-101",
      start_at: start,
      end_at: daysFrom(now, 70),
    },
    groups: ["Assignments", "Quizzes", "Exams"],
    assignments: [
      { key: "a1", name: "Assignment 1: Learning goals", points: 100, due: daysFrom(now, -35) },
      { key: "a2", name: "Assignment 2: Reading reflection", points: 100, due: daysFrom(now, -21) },
      { key: "a3", name: "Assignment 3: Group case study", points: 100, due: daysFrom(now, -7) },
      { key: "a4", name: "Assignment 4: Final project plan", points: 100, due: daysFrom(now, 14), upcoming: true },
    ],
    quizzes: [
      { key: "q1", title: "Quiz 1: Basics", group: "Quizzes", questions: 5, pointsEach: 2 },
      { key: "q2", title: "Quiz 2: Applying the ideas", group: "Quizzes", questions: 5, pointsEach: 2 },
      { key: "q3", title: "Midterm Exam", group: "Exams", questions: 10, pointsEach: 5 },
    ],
  };
}

// ---------- state file ----------

function stateStore(file) {
  let state = {};
  if (fs.existsSync(file)) state = JSON.parse(fs.readFileSync(file, "utf8"));
  const save = () => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify(state, null, 2)}\n`);
  };
  return { state, save };
}

// ---------- steps ----------

async function seed({ canvas, accountId = "self", options = {}, stateFile, log = console.log, now = new Date() }) {
  const opts = { ...DEFAULTS, ...options };
  const { state, save } = stateStore(stateFile);
  const plan = buildPlan(now);
  state.users = state.users || {};
  state.done = state.done || {};
  state.items = state.items || {};

  // Pick the account. "self" is the root account of the token's Canvas.
  if (!state.accountId) {
    const account = await canvas.get(`/accounts/${accountId}`);
    state.accountId = account.id;
    save();
  }
  const account = state.accountId;

  // 1. Course, published, with sections.
  if (!state.courseId) {
    const course = await canvas.post(`/accounts/${account}/courses`, {
      course: { ...plan.course, is_public: false, default_view: "modules" },
      offer: true,
      enroll_me: false,
    });
    state.courseId = course.id;
    save();
    log(`Created course ${course.id}: ${plan.course.name}`);
  } else log(`Using course ${state.courseId}`);
  const course = state.courseId;

  state.sections = state.sections || {};
  for (const name of opts.sections) {
    if (state.sections[name]) continue;
    const section = await canvas.post(`/courses/${course}/sections`, { course_section: { name } });
    state.sections[name] = section.id;
    save();
  }
  const sectionIds = opts.sections.map((name) => state.sections[name]);

  // 2. Users: one teacher and the students. Found again by SIS ID if they exist already.
  async function ensureUser(person, password) {
    if (state.users[person.key]) return state.users[person.key];
    const found = await canvas.get(`/users/sis_user_id:${encodeURIComponent(person.sis)}`, null, { allow: [404] });
    let id = found && !found.__status ? found.id : null;
    if (!id) {
      const user = await canvas.post(`/accounts/${account}/users`, {
        user: { name: person.name, short_name: person.name.split(" ")[0], skip_registration: true, terms_of_use: true },
        pseudonym: { unique_id: person.email, sis_user_id: person.sis, send_confirmation: false, password },
        communication_channel: { type: "email", address: person.email, skip_confirmation: true },
        enable_sis_reactivation: true,
      });
      id = user.id;
    }
    state.users[person.key] = id;
    save();
    return id;
  }

  const random = rng(opts.seed);
  const students = Array.from({ length: opts.students }, (_, i) => studentProfile(i, random));
  const teacher = { key: "teacher", name: "Test Teacher (PlugLytics)", email: `teacher@${opts.emailDomain}`, sis: `${opts.sisPrefix}-T001` };
  const password = process.env.CANVAS_SEED_PASSWORD || undefined;

  const teacherId = await ensureUser(teacher, password);
  if (!state.done.teacherEnrolled) {
    for (const sectionId of sectionIds) {
      await canvas.post(`/sections/${sectionId}/enrollments`, {
        enrollment: { user_id: teacherId, type: "TeacherEnrollment", enrollment_state: "active", notify: false },
      });
    }
    state.done.teacherEnrolled = true;
    save();
  }

  log(`Creating and enrolling ${students.length} students...`);
  state.enrolled = state.enrolled || {};
  let count = 0;
  await eachLimited(students, opts.concurrency, async (student, i) => {
    const givePassword = password && i < opts.manualStudents ? password : undefined;
    const id = await ensureUser(student, givePassword);
    if (!state.enrolled[student.key]) {
      await canvas.post(`/sections/${sectionIds[i % sectionIds.length]}/enrollments`, {
        enrollment: { user_id: id, type: "StudentEnrollment", enrollment_state: "active", notify: false },
      });
      state.enrolled[student.key] = true;
      save();
    }
    if (++count % 25 === 0) log(`  ${count}/${students.length} students ready`);
  });

  // 3. Assignment groups.
  state.groups = state.groups || {};
  for (const name of plan.groups) {
    if (state.groups[name]) continue;
    const group = await canvas.post(`/courses/${course}/assignment_groups`, { name });
    state.groups[name] = group.id;
    save();
  }

  // 4. Assignments.
  for (const item of plan.assignments) {
    if (state.items[item.key]) continue;
    const created = await canvas.post(`/courses/${course}/assignments`, {
      assignment: {
        name: item.name,
        points_possible: item.points,
        due_at: item.due,
        submission_types: ["online_text_entry"],
        assignment_group_id: state.groups.Assignments,
        published: true,
        grading_type: "points",
      },
    });
    state.items[item.key] = { assignmentId: created.id };
    save();
    log(`Created ${item.name}`);
  }

  // 5. Classic Quizzes with multiple-choice questions. Made without a due date, so students
  //    can take them now; the due date is set after everyone has taken them (step 7).
  for (const quiz of plan.quizzes) {
    if (state.items[quiz.key]?.questions) continue;
    let saved = state.items[quiz.key];
    if (!saved) {
      const created = await canvas.post(`/courses/${course}/quizzes`, {
        quiz: {
          title: quiz.title,
          quiz_type: "assignment",
          assignment_group_id: state.groups[quiz.group],
          allowed_attempts: 1,
          shuffle_answers: false,
          show_correct_answers: true,
          published: false,
        },
      });
      saved = state.items[quiz.key] = { quizId: created.id };
      save();
    }
    const questions = [];
    for (let n = 1; n <= quiz.questions; n++) {
      const question = await canvas.post(`/courses/${course}/quizzes/${saved.quizId}/questions`, {
        question: {
          question_name: `Question ${n}`,
          question_text: `<p>${quiz.title}, question ${n}. Which answer is correct? (test data)</p>`,
          question_type: "multiple_choice_question",
          points_possible: quiz.pointsEach,
          answers: [
            { answer_text: "Correct answer", answer_weight: 100 },
            { answer_text: "Wrong answer 1", answer_weight: 0 },
            { answer_text: "Wrong answer 2", answer_weight: 0 },
            { answer_text: "Wrong answer 3", answer_weight: 0 },
          ],
        },
      });
      const answers = question.answers || [];
      const right = answers.find((a) => Number(a.weight ?? a.answer_weight) === 100) || answers[0];
      questions.push({ id: question.id, right: right.id, wrong: answers.filter((a) => a.id !== right.id).map((a) => a.id) });
    }
    const published = await canvas.put(`/courses/${course}/quizzes/${saved.quizId}`, {
      quiz: { published: true },
    });
    saved.assignmentId = published.assignment_id;
    saved.questions = questions;
    save();
    log(`Created ${quiz.title} (${quiz.questions} questions)`);
  }

  // 6. Student work. Each student's choices are decided up front from the seed.
  state.work = state.work || {};
  const decisions = students.map((student) => {
    const r = rng(opts.seed + Number(student.key.slice(-3)));
    const items = {};
    for (const item of plan.assignments) {
      if (item.upcoming) { items[item.key] = { result: r.next() < 0.3 ? "on_time" : "not_yet" }; continue; }
      items[item.key] = { result: outcome(student, r), score: Math.round(clamp(r.normal(student.level, 8), 0, item.points)) };
    }
    for (const quiz of plan.quizzes) {
      const chance = clamp(r.normal(student.level, 10), 5, 100) / 100;
      items[quiz.key] = { result: outcome(student, r), correct: Array.from({ length: quiz.questions }, () => r.next() < chance) };
    }
    return { student, items };
  });

  log("Submitting and grading work (this is the slow part; it can be stopped and run again)...");
  count = 0;
  await eachLimited(decisions, opts.concurrency, async ({ student, items }) => {
    const userId = state.users[student.key];
    const done = (state.work[student.key] = state.work[student.key] || {});
    for (const item of plan.assignments) {
      const todo = items[item.key];
      if (done[item.key] || todo.result === "not_yet") continue;
      const { assignmentId } = state.items[item.key];
      if (todo.result === "on_time" || todo.result === "late") {
        // Submit as the student, then grade as the teacher (the token owner).
        await canvas.post(`/courses/${course}/assignments/${assignmentId}/submissions`, {
          submission: { submission_type: "online_text_entry", body: `<p>Synthetic test submission by ${student.name}.</p>` },
        }, { asUser: userId });
      }
      if (!item.upcoming) {
        await canvas.put(`/courses/${course}/assignments/${assignmentId}/submissions/${userId}`, gradeFields(todo, todo.score));
      }
      done[item.key] = todo.result;
      save();
    }
    for (const quiz of plan.quizzes) {
      const todo = items[quiz.key];
      if (done[quiz.key]) continue;
      const saved = state.items[quiz.key];
      if (todo.result === "on_time" || todo.result === "late") await takeQuiz(canvas, course, saved, todo.correct, userId);
      done[`${quiz.key}-status`] = todo.result; // late/missing/excused flags are set in step 7
      done[quiz.key] = "taken";
      save();
    }
    if (++count % 20 === 0) log(`  ${count}/${decisions.length} students done`);
  });

  // 7. Quiz due dates and flags. Quizzes were taken today, so the due date is set to tonight
  //    (on time), and late, missing or excused work is marked the way a teacher would.
  // Tracked per student, so students added by a later, bigger run are flagged too.
  log("Setting quiz due dates and late, missing and excused flags...");
  state.flagged = state.flagged || {};
  for (const quiz of plan.quizzes) {
    const saved = state.items[quiz.key];
    if (!state.done[`${quiz.key}-due`]) {
      await canvas.put(`/courses/${course}/quizzes/${saved.quizId}`, { quiz: { due_at: daysFrom(now, 0), notify_of_update: false } });
      state.done[`${quiz.key}-due`] = true;
      save();
    }
    const flagged = decisions.filter(({ student }) => {
      const status = state.work[student.key]?.[`${quiz.key}-status`];
      return status && status !== "on_time" && !state.flagged[`${student.key}:${quiz.key}`];
    });
    await eachLimited(flagged, opts.concurrency, async ({ student }) => {
      const status = state.work[student.key][`${quiz.key}-status`];
      await canvas.put(`/courses/${course}/assignments/${saved.assignmentId}/submissions/${state.users[student.key]}`,
        gradeFields({ result: status }, undefined));
      state.flagged[`${student.key}:${quiz.key}`] = true;
      save();
    });
  }

  log("");
  log(`Done. Course ID: ${course}`);
  return { courseId: course, students: students.length, state };
}

// Grade fields for one submission. Canvas marks work late or missing from these flags.
function gradeFields(plan, score) {
  const submission = {};
  if (plan.result === "excused") submission.excuse = true;
  else if (plan.result === "missing") {
    submission.late_policy_status = "missing";
    submission.posted_grade = 0;
  } else {
    if (score !== undefined) submission.posted_grade = score;
    // Work is submitted today, after the past due date, so Canvas marks it late by itself.
    // "none" clears that for work that should count as on time.
    if (plan.result === "on_time") submission.late_policy_status = "none";
    if (plan.result === "late") {
      submission.late_policy_status = "late";
      submission.seconds_late_override = 2 * 86400; // shown as 2 days late
    }
  }
  return { submission };
}

// Takes one Classic Quiz as the student: start, answer every question, finish.
async function takeQuiz(canvas, course, saved, correct, userId) {
  const started = await canvas.post(`/courses/${course}/quizzes/${saved.quizId}/submissions`, {}, { asUser: userId, allow: [409] });
  let attempt;
  if (started.__status === 409) {
    // Already started in an earlier run: find that attempt.
    const list = await canvas.get(`/courses/${course}/quizzes/${saved.quizId}/submission`, null, { asUser: userId });
    attempt = (list.quiz_submissions || [])[0];
    if (!attempt || attempt.workflow_state === "complete") return;
  } else attempt = started.quiz_submissions[0];
  const quizQuestions = saved.questions.map((q, i) => ({ id: q.id, answer: correct[i] ? q.right : q.wrong[i % q.wrong.length] }));
  await canvas.post(`/quiz_submissions/${attempt.id}/questions`, {
    attempt: attempt.attempt,
    validation_token: attempt.validation_token,
    quiz_questions: quizQuestions,
  }, { asUser: userId });
  await canvas.post(`/courses/${course}/quizzes/${saved.quizId}/submissions/${attempt.id}/complete`, {
    attempt: attempt.attempt,
    validation_token: attempt.validation_token,
  }, { asUser: userId });
}

// Deletes the test course and every test user this script made (by SIS ID prefix).
async function cleanup({ canvas, stateFile, log = console.log }) {
  const { state, save } = stateStore(stateFile);
  if (state.courseId) {
    await canvas.del(`/courses/${state.courseId}`, { event: "delete" }, { allow: [404] });
    log(`Deleted course ${state.courseId}`);
  }
  const users = Object.entries(state.users || {});
  await eachLimited(users, DEFAULTS.concurrency, async ([, id]) => {
    await canvas.del(`/accounts/${state.accountId}/users/${id}`, null, { allow: [404] });
  });
  log(`Deleted ${users.length} test users`);
  for (const key of Object.keys(state)) delete state[key];
  save();
}

function parseArgs(argv) {
  const options = {};
  let mode = "seed";
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--cleanup") mode = "cleanup";
    else if (argv[i] === "--students") options.students = Number(argv[++i]);
    else if (argv[i] === "--seed") options.seed = Number(argv[++i]);
    else throw new Error(`Unknown option ${argv[i]}`);
  }
  if (options.students !== undefined && !(options.students >= 1 && options.students <= 999)) throw new Error("--students must be 1 to 999");
  return { mode, options };
}

async function main() {
  const { mode, options } = parseArgs(process.argv.slice(2));
  const baseUrl = String(process.env.CANVAS_BASE_URL || "").trim();
  const token = String(process.env.CANVAS_SEED_TOKEN || process.env.CANVAS_API_TOKEN || "").trim();
  const canvas = writeClient({ baseUrl, token }, { log: console.log });
  const stateFile = path.join(__dirname, "..", "data", "canvas-seed-state.json");
  if (mode === "cleanup") return cleanup({ canvas, stateFile });
  const result = await seed({ canvas, accountId: process.env.CANVAS_SEED_ACCOUNT_ID || "self", options, stateFile });
  console.log(`\nNext steps:
  1. Check the course in Canvas: ${baseUrl}/courses/${result.courseId}/gradebook
  2. Import it into PlugLytics:   npm run import:canvas -- ${result.courseId}
  3. For the New Quiz test, see docs/pilot/canvas-test-data.md`);
}

if (require.main === module) {
  main().catch((error) => { console.error(error.message); process.exitCode = 1; });
}

module.exports = { seed, cleanup, writeClient, buildPlan, gradeFields, parseArgs, studentProfile, rng };
