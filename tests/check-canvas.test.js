const { canvasClient, checkCanvas } = require("../scripts/check-canvas");

const enrollment = { enrollment_state: "active", last_activity_at: null, total_activity_time: 0, grades: {} };
const submission = {
  score: null, submitted_at: null, graded_at: null, posted_at: null, late: false,
  missing: true, excused: false, seconds_late: 0, points_deducted: null,
};
const answers = (overrides = {}) => async (path) => {
  const key = ["enrollments", "submissions", "student_summaries"].find((name) => path.includes(`/${name}`)) || "courses";
  const value = { courses: [{ id: 7 }], enrollments: [enrollment], submissions: [submission], student_summaries: [{ page_views: 1, participations: 0 }], ...overrides }[key];
  if (value instanceof Error) throw value;
  return value;
};
const statuses = ({ results }) => Object.fromEntries(results.map((row) => [row.name, row.status]));

test("passes when Canvas returns every field, even with null values", async () => {
  const report = await checkCanvas(answers());
  expect(report.courseId).toBe(7);
  expect(new Set(Object.values(statuses(report)))).toEqual(new Set(["PASS"]));
});

test("reports missing fields, denied endpoints and empty courses", async () => {
  const { posted_at: _, ...withoutPosted } = submission;
  const report = await checkCanvas(answers({
    enrollments: [], submissions: [withoutPosted], student_summaries: new Error("HTTP 401"),
  }), "7");
  expect(statuses(report)).toEqual({ enrollments: "EMPTY", submissions: "FAIL", "student activity": "FAIL" });
  expect(report.results[1].missing).toEqual(["posted_at"]);
});

test("the client only sends GET requests, over https", async () => {
  const fetchImpl = jest.fn(async () => ({ ok: true, json: async () => [] }));
  await canvasClient("https://school.example", "secret", fetchImpl)("/courses");
  const [url, options] = fetchImpl.mock.calls[0];
  expect(String(url)).toBe("https://school.example/api/v1/courses");
  expect(options.method).toBeUndefined();
  expect(() => canvasClient("http://school.example", "secret")).toThrow("https");
});
