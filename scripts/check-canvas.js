// Read-only check that a real Canvas account provides the fields the metrics need.
//   npm run check:canvas [-- <course id>]
// Reads CANVAS_BASE_URL and CANVAS_API_TOKEN from .env. Sends only GET requests, saves
// nothing, and prints counts and field names, never names, scores or the token.
const REQUIRED = {
  enrollments: ["enrollment_state", "last_activity_at", "total_activity_time", "grades"],
  submissions: ["score", "submitted_at", "graded_at", "posted_at", "late", "missing", "excused", "seconds_late", "points_deducted"],
  activity: ["page_views", "participations"],
};

// Lists the required fields that no row has. Canvas may omit a field on some rows.
function missingFields(rows, fields) {
  return fields.filter((field) => !rows.some((row) => row && Object.hasOwn(row, field)));
}

function canvasClient(baseUrl, token, fetchImpl = fetch) {
  const base = new URL(baseUrl);
  if (base.protocol !== "https:") throw new Error("CANVAS_BASE_URL must use https");
  return async (path) => {
    const response = await fetchImpl(new URL(`/api/v1${path}`, base), {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  };
}

async function checkCanvas(get, courseId) {
  const results = [];
  const check = async (name, path, fields = []) => {
    try {
      const body = await get(path);
      const rows = Array.isArray(body) ? body : [body];
      const missing = rows.length ? missingFields(rows, fields) : [];
      results.push({ name, status: missing.length ? "FAIL" : rows.length ? "PASS" : "EMPTY", rows: rows.length, missing });
      return rows;
    } catch (error) {
      results.push({ name, status: "FAIL", rows: 0, missing: [], error: error.message });
      return [];
    }
  };
  let id = courseId;
  if (!id) id = (await check("courses", "/courses?enrollment_type=teacher&per_page=10", ["id"]))[0]?.id;
  if (!id) return { courseId: null, results };
  const course = `/courses/${encodeURIComponent(id)}`;
  await check("enrollments", `${course}/enrollments?type[]=StudentEnrollment&per_page=50`, REQUIRED.enrollments);
  await check("submissions", `${course}/students/submissions?student_ids[]=all&per_page=50`, REQUIRED.submissions);
  await check("student activity", `${course}/analytics/student_summaries?per_page=50`, REQUIRED.activity);
  return { courseId: id, results };
}

async function main() {
  require("dotenv").config();
  const { CANVAS_BASE_URL, CANVAS_API_TOKEN } = process.env;
  if (!CANVAS_BASE_URL || !CANVAS_API_TOKEN) {
    throw new Error("Set CANVAS_BASE_URL and CANVAS_API_TOKEN in .env first (see .env.example).");
  }
  const { courseId, results } = await checkCanvas(canvasClient(CANVAS_BASE_URL, CANVAS_API_TOKEN), process.argv[2]);
  console.log(courseId ? `Canvas course ${courseId}` : "No course found where this account is a teacher.");
  for (const row of results) {
    const detail = row.error || (row.missing.length ? `missing: ${row.missing.join(", ")}` : `${row.rows} rows on the first page`);
    console.log(`${row.status.padEnd(5)} ${row.name}: ${detail}`);
  }
  // EMPTY proves nothing about the fields, so only PASS counts as success.
  if (!courseId || results.some((row) => row.status !== "PASS")) process.exitCode = 1;
}

if (require.main === module) {
  main().catch((error) => { console.error(error.message); process.exitCode = 1; });
}

module.exports = { canvasClient, checkCanvas, missingFields };
