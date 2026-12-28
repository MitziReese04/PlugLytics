const express = require("express");
const db = require("../db");
const { authenticate, authorize } = require("../middleware/auth");
const { readQueryFilters } = require("../middleware/queryFilters");
const { sendSuccess } = require("../utils/envelope");
const { sendTableOrCsv } = require("../utils/export");
const { cachedFinance } = require("../utils/financeCache");

const router = express.Router();
router.use(authenticate, authorize("admin"), readQueryFilters("admin"));

function termParams(req, options = {}) {
  const params = {};
  let sql = "";
  if (req.filters.term) {
    sql += " AND t.code = @term";
    params.term = req.filters.term;
  }
  if (req.filters.specialization) {
    sql += " AND sp.code = @specialization";
    params.specialization = req.filters.specialization;
  }
  if (req.filters.program) {
    sql += " AND p.code = @program";
    params.program = req.filters.program;
  }
  if (req.filters.from) {
    sql += " AND t.end_date >= date(@from)";
    params.from = req.filters.from;
  }
  if (req.filters.to) {
    sql += " AND t.start_date <= date(@to)";
    params.to = req.filters.to;
  }
  if (options.yearLevel && req.filters.yearLevel) {
    sql += " AND st.year_level = @yearLevel";
    params.yearLevel = req.filters.yearLevel;
  }
  if (options.status && req.filters.status) {
    sql += " AND e.status = @status";
    params.status = req.filters.status;
  }
  if (options.course && req.filters.course) {
    sql += " AND c.code = @course";
    params.course = req.filters.course;
  }
  if (options.section && req.filters.section) {
    sql += " AND sec.name = @section";
    params.section = req.filters.section;
  }
  if (options.instructor && req.filters.instructor) {
    sql += " AND i.id = @instructor";
    params.instructor = req.filters.instructor;
  }
  return { sql, params };
}

const enrollment = express.Router();
enrollment.get("/summary", (req, res) => {
  const filter = termParams(req, { yearLevel: true, status: true, course: true, section: true });
  const row = db.prepare(`
    SELECT COUNT(DISTINCT e.student_id) AS enrolledStudents,
           SUM(CASE WHEN e.status = 'waitlisted' THEN 1 ELSE 0 END) AS waitlisted
    FROM enrollments e
    JOIN sections sec ON sec.id = e.section_id
    JOIN courses c ON c.id = sec.course_id
    JOIN terms t ON t.id = sec.term_id
    JOIN students st ON st.id = e.student_id
    JOIN programs p ON p.id = st.program_id
    JOIN specializations sp ON sp.id = p.specialization_id
    WHERE 1=1 ${filter.sql}
  `).get(filter.params);
  return sendTableOrCsv(req, res, [row], { filtersApplied: req.filters, total: 1 });
});

enrollment.get("/by-specialization", (req, res) => {
  const filter = termParams(req, { yearLevel: true, status: true, course: true, section: true });
  const rows = db.prepare(`
    SELECT sp.name AS specialization, COUNT(DISTINCT e.student_id) AS enrolledStudents
    FROM enrollments e
    JOIN sections sec ON sec.id = e.section_id
    JOIN courses c ON c.id = sec.course_id
    JOIN terms t ON t.id = sec.term_id
    JOIN students st ON st.id = e.student_id
    JOIN programs p ON p.id = st.program_id
    JOIN specializations sp ON sp.id = p.specialization_id
    WHERE 1=1 ${filter.sql}
    GROUP BY sp.id, sp.name
  `).all(filter.params);
  return sendTableOrCsv(req, res, rows, { filtersApplied: req.filters, total: rows.length });
});

enrollment.get("/year-level", (req, res) => {
  const filter = termParams(req, { yearLevel: true, status: true, course: true, section: true });
  const rows = db.prepare(`
    SELECT st.year_level AS yearLevel, COUNT(DISTINCT e.student_id) AS enrolledStudents
    FROM enrollments e
    JOIN sections sec ON sec.id = e.section_id
    JOIN courses c ON c.id = sec.course_id
    JOIN terms t ON t.id = sec.term_id
    JOIN students st ON st.id = e.student_id
    JOIN programs p ON p.id = st.program_id
    JOIN specializations sp ON sp.id = p.specialization_id
    WHERE 1=1 ${filter.sql}
    GROUP BY st.year_level
  `).all(filter.params);
  return sendTableOrCsv(req, res, rows, { filtersApplied: req.filters, total: rows.length });
});

enrollment.get("/retention", (req, res) => {
  const filter = termParams(req, { yearLevel: true, status: true, course: true, section: true });
  const rows = db.prepare(`
    SELECT t.name AS term,
           ROUND(SUM(CASE WHEN e.status = 'active' THEN 1 ELSE 0 END) * 100.0 /
             NULLIF(COUNT(e.id), 0), 1) AS retentionPercent,
           ROUND(SUM(CASE WHEN e.status IN ('dropped','withdrawn') THEN 1 ELSE 0 END) * 100.0 /
             NULLIF(COUNT(e.id), 0), 1) AS dropoutPercent
    FROM enrollments e
    JOIN sections sec ON sec.id = e.section_id
    JOIN courses c ON c.id = sec.course_id
    JOIN terms t ON t.id = sec.term_id
    JOIN students st ON st.id = e.student_id
    JOIN programs p ON p.id = st.program_id
    JOIN specializations sp ON sp.id = p.specialization_id
    WHERE 1=1 ${filter.sql}
    GROUP BY t.id, t.name
  `).all(filter.params);
  return sendTableOrCsv(req, res, rows, { filtersApplied: req.filters, total: rows.length });
});

enrollment.get("/seat-utilization", (req, res) => {
  const filter = termParams(req, { yearLevel: true, status: true, course: true, section: true });
  const rows = db.prepare(`
    SELECT c.code AS courseCode, c.title, sec.name AS section,
           sec.capacity,
           COUNT(DISTINCT e.student_id) AS enrolled,
           ROUND(COUNT(DISTINCT e.student_id) * 100.0 / sec.capacity, 1) AS utilizationPercent
    FROM sections sec
    JOIN courses c ON c.id = sec.course_id
    JOIN terms t ON t.id = sec.term_id
    JOIN students st ON st.id IN (SELECT student_id FROM enrollments WHERE section_id = sec.id)
    JOIN programs p ON p.id = st.program_id
    JOIN specializations sp ON sp.id = p.specialization_id
    LEFT JOIN enrollments e ON e.section_id = sec.id AND e.status != 'dropped'
    WHERE 1=1 ${filter.sql}
    GROUP BY c.code, c.title, sec.id, sec.name, sec.capacity
  `).all(filter.params);
  return sendTableOrCsv(req, res, rows, { filtersApplied: req.filters, total: rows.length });
});

router.use("/enrollment", enrollment);

const finance = express.Router();
finance.get("/overview", (req, res) => {
  const filter = termParams(req);
  const key = JSON.stringify(req.filters);
  // Gross billed = invoice base amounts. Net billed = final_amount, i.e. gross
  // minus scholarships and discounts plus fees. Collection rate uses net billed.
  // The first five fields are the ones the dashboard widget shows.
  const totals = cachedFinance(key, () => db.prepare(`
    SELECT ROUND(COALESCE(SUM(i.amount), 0), 2) AS grossBilled,
           ROUND(COALESCE(SUM(i.scholarship_amount), 0), 2) AS scholarships,
           ROUND(COALESCE(SUM(i.amount * i.discount_percent / 100.0), 0), 2) AS discounts,
           ROUND(COALESCE(SUM(i.platform_fee + i.transaction_fee), 0), 2) AS fees,
           ROUND(COALESCE(SUM(i.final_amount), 0), 2) AS netBilled,
           ROUND((SELECT COALESCE(SUM(p.amount), 0)
                  FROM invoice_income p JOIN invoices pi ON pi.id = p.invoice_id
                  JOIN terms pt ON pt.id = pi.term_id
                  JOIN students ps ON ps.id = pi.student_id
                  JOIN programs pp ON pp.id = ps.program_id
                  JOIN specializations psp ON psp.id = pp.specialization_id
                  WHERE 1=1 ${filter.sql.replaceAll("t.", "pt.")}), 2) AS collected
    FROM invoices i
    JOIN terms t ON t.id = i.term_id
    JOIN students st ON st.id = i.student_id
    JOIN programs p ON p.id = st.program_id
    JOIN specializations sp ON sp.id = p.specialization_id
    WHERE 1=1 ${filter.sql}
  `).get(filter.params));
  const data = {
    grossBilled: totals.grossBilled,
    scholarshipsAndDiscounts: Math.round((totals.scholarships + totals.discounts) * 100) / 100,
    netBilled: totals.netBilled,
    collected: totals.collected,
    collectionRate: totals.netBilled ? Number(((totals.collected / totals.netBilled) * 100).toFixed(1)) : 0,
    scholarships: totals.scholarships,
    discounts: totals.discounts,
    fees: totals.fees,
  };
  return sendTableOrCsv(req, res, [data], { filtersApplied: req.filters, total: 1 });
});

finance.get("/income-by-specialization", (req, res) => {
  const filter = termParams(req);
  const rows = db.prepare(`
    SELECT sp.name AS specialization, ROUND(SUM(pay.amount), 2) AS income
    FROM invoice_income pay
    JOIN invoices i ON i.id = pay.invoice_id
    JOIN terms t ON t.id = i.term_id
    JOIN students st ON st.id = i.student_id
    JOIN programs p ON p.id = st.program_id
    JOIN specializations sp ON sp.id = p.specialization_id
    WHERE 1=1 ${filter.sql}
    GROUP BY sp.id, sp.name
  `).all(filter.params);
  return sendTableOrCsv(req, res, rows, { filtersApplied: req.filters, total: rows.length });
});

finance.get("/outstanding", (req, res) => {
  const filter = termParams(req);
  const rows = db.prepare(`
    SELECT CASE WHEN CAST(julianday('now') - julianday(i.due_at) AS INTEGER) <= 30 THEN '0-30'
                WHEN CAST(julianday('now') - julianday(i.due_at) AS INTEGER) <= 60 THEN '31-60'
                ELSE '60+' END AS agingBucket,
           ROUND(SUM(i.final_amount - COALESCE(paid.amount, 0)), 2) AS outstanding
    FROM invoices i
    LEFT JOIN (SELECT invoice_id, SUM(amount) AS amount FROM invoice_income GROUP BY invoice_id) paid ON paid.invoice_id = i.id
    JOIN terms t ON t.id = i.term_id
    JOIN students st ON st.id = i.student_id
    JOIN programs p ON p.id = st.program_id
    JOIN specializations sp ON sp.id = p.specialization_id
    WHERE 1=1 ${filter.sql}
    GROUP BY agingBucket
  `).all(filter.params);
  return sendTableOrCsv(req, res, rows, { filtersApplied: req.filters, total: rows.length });
});

finance.get("/refunds", (req, res) => {
  const filter = termParams(req);
  const rows = db.prepare(`
    SELECT ROUND(SUM(r.amount), 2) AS refunds
    FROM refunds r
    JOIN payments pay ON pay.id = r.payment_id
    JOIN invoices i ON i.id = pay.invoice_id
    JOIN terms t ON t.id = i.term_id
    JOIN students st ON st.id = i.student_id
    JOIN programs p ON p.id = st.program_id
    JOIN specializations sp ON sp.id = p.specialization_id
    WHERE 1=1 ${filter.sql}
  `).all(filter.params);
  return sendTableOrCsv(req, res, rows, { filtersApplied: req.filters, total: rows.length });
});

router.use("/finance", finance);

const academics = express.Router();
academics.get("/gpa-by-specialization", (req, res) => {
  const filter = termParams(req);
  const rows = db.prepare(`
    SELECT sp.name AS specialization, ROUND(AVG(e.final_grade), 1) AS averageFinalGrade
    FROM enrollments e
    JOIN sections sec ON sec.id = e.section_id
    JOIN terms t ON t.id = sec.term_id
    JOIN students st ON st.id = e.student_id
    JOIN programs p ON p.id = st.program_id
    JOIN specializations sp ON sp.id = p.specialization_id
    WHERE e.final_grade IS NOT NULL ${filter.sql}
    GROUP BY sp.id, sp.name
  `).all(filter.params);
  return sendTableOrCsv(req, res, rows, { filtersApplied: req.filters, total: rows.length });
});

academics.get("/pass-rates", (req, res) => {
  const filter = termParams(req, { course: true, section: true });
  const rows = db.prepare(`
    SELECT c.code AS courseCode, c.title,
           ROUND(SUM(CASE WHEN e.final_grade >= 60 THEN 1 ELSE 0 END) * 100.0 /
             NULLIF(COUNT(e.id), 0), 1) AS passRate
    FROM enrollments e
    JOIN sections sec ON sec.id = e.section_id
    JOIN courses c ON c.id = sec.course_id
    JOIN terms t ON t.id = sec.term_id
    JOIN students st ON st.id = e.student_id
    JOIN programs p ON p.id = st.program_id
    JOIN specializations sp ON sp.id = p.specialization_id
    WHERE e.final_grade IS NOT NULL ${filter.sql}
    GROUP BY c.id, c.code, c.title
  `).all(filter.params);
  return sendTableOrCsv(req, res, rows, { filtersApplied: req.filters, total: rows.length });
});

academics.get("/ratings", (req, res) => {
  const filter = termParams(req, { course: true, section: true, instructor: true });
  const rows = db.prepare(`
    SELECT u.name AS instructor, ROUND(AVG(ir.rating), 2) AS averageRating
    FROM instructor_ratings ir
    JOIN instructors i ON i.id = ir.instructor_id
    JOIN users u ON u.id = i.user_id
    JOIN sections sec ON sec.id = ir.section_id
    JOIN terms t ON t.id = sec.term_id
    JOIN courses c ON c.id = sec.course_id
    JOIN students st ON st.id IN (SELECT student_id FROM enrollments WHERE section_id = sec.id)
    JOIN programs p ON p.id = st.program_id
    JOIN specializations sp ON sp.id = p.specialization_id
    WHERE 1=1 ${filter.sql}
    GROUP BY i.id, u.name
  `).all(filter.params);
  return sendTableOrCsv(req, res, rows, { filtersApplied: req.filters, total: rows.length });
});

router.use("/academics", academics);

const operations = express.Router();
operations.get("/course-popularity", (req, res) => {
  const filter = termParams(req, { course: true, section: true });
  const rows = db.prepare(`
    SELECT c.code AS courseCode, c.title, COUNT(DISTINCT e.student_id) AS enrolledStudents
    FROM courses c
    JOIN sections sec ON sec.course_id = c.id
    JOIN terms t ON t.id = sec.term_id
    LEFT JOIN enrollments e ON e.section_id = sec.id
    JOIN students st ON st.id = e.student_id
    JOIN programs p ON p.id = st.program_id
    JOIN specializations sp ON sp.id = p.specialization_id
    WHERE 1=1 ${filter.sql}
    GROUP BY c.id, c.code, c.title
    ORDER BY enrolledStudents DESC
  `).all(filter.params);
  return sendTableOrCsv(req, res, rows, { filtersApplied: req.filters, total: rows.length });
});

// How much each course is used in Canvas. Courses with fewer than five students are withheld.
operations.get("/canvas-activity", (req, res) => {
  const filter = termParams(req, { course: true, section: true });
  const rows = db.prepare(`
    WITH matching AS (
      SELECT e.student_id, e.section_id, e.total_activity_time, e.last_activity_at,
             c.id AS course_id, c.code, c.title
      FROM enrollments e
      JOIN sections sec ON sec.id = e.section_id
      JOIN courses c ON c.id = sec.course_id
      JOIN terms t ON t.id = sec.term_id
      JOIN students st ON st.id = e.student_id
      JOIN programs p ON p.id = st.program_id
      JOIN specializations sp ON sp.id = p.specialization_id
      WHERE e.status IN ('active','completed') ${filter.sql}
    ),
    activity AS (
      SELECT student_id, section_id, SUM(page_views) AS page_views, SUM(participations) AS participations
      FROM activity_logs GROUP BY student_id, section_id
    )
    SELECT m.code AS courseCode, m.title, COUNT(DISTINCT m.student_id) AS students,
           ROUND(COUNT(DISTINCT CASE WHEN m.last_activity_at IS NOT NULL THEN m.student_id END) * 100.0 /
             COUNT(DISTINCT m.student_id), 1) AS openedPercent,
           ROUND(COALESCE(SUM(a.page_views), 0) * 1.0 / COUNT(DISTINCT m.student_id), 1) AS pageViewsPerStudent,
           ROUND(COALESCE(SUM(a.participations), 0) * 1.0 / COUNT(DISTINCT m.student_id), 1) AS participationsPerStudent,
           ROUND(AVG(m.total_activity_time) / 60.0, 1) AS averageActivityMinutes
    FROM matching m
    LEFT JOIN activity a ON a.student_id = m.student_id AND a.section_id = m.section_id
    GROUP BY m.course_id, m.code, m.title
    HAVING COUNT(DISTINCT m.student_id) >= 5
    ORDER BY pageViewsPerStudent, m.code
  `).all(filter.params);
  return sendTableOrCsv(req, res, rows, { filtersApplied: req.filters, total: rows.length });
});
router.use("/operations", operations);

module.exports = router;
