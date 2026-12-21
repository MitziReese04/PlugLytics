const express = require("express");
const { authenticate } = require("../middleware/auth");
const { sendSuccess } = require("../utils/envelope");

const router = express.Router();
router.use(authenticate);

// `canvas: true` marks widgets whose figures follow the Canvas data model.
const catalogs = {
  student: [
    { id: "student-canvas-summary", title: "Canvas summary by course", description: "Current and final score, submission status, page views, participations, and last activity", supportedFilters: ["term", "from", "to", "course", "section"], chartTypes: ["table"], default: true, canvas: true },
    { id: "student-progress", title: "Course progress", description: "Activity completion and average score by course", supportedFilters: ["term", "from", "to", "course", "section"], chartTypes: ["bar", "doughnut"], default: true },
    { id: "student-grades", canvas: true, title: "Grade trend", description: "Canvas current score, with quiz, assignment, and exam averages by term", supportedFilters: ["term", "from", "to", "course", "section"], chartTypes: ["line", "bar"], default: true },
    { id: "student-deadlines", title: "Upcoming deadlines", description: "Upcoming, overdue, submitted, and excused work", supportedFilters: ["term", "from", "to", "course", "section", "status"], chartTypes: ["table", "timeline"], default: true },
    { id: "student-attendance", title: "Attendance", description: "Attendance rate by course, when the school records attendance", supportedFilters: ["term", "from", "to", "course", "section"], chartTypes: ["bar", "table"] },
    { id: "student-activity", canvas: true, title: "Canvas activity", description: "Page views, participations, and active days by course", supportedFilters: ["term", "from", "to", "course", "section"], chartTypes: ["bar", "table"], default: true },
    { id: "student-risk", canvas: true, title: "Progress check-in", description: "Missing work, current score, Canvas inactivity, and attendance signals", supportedFilters: ["term", "from", "to", "course", "section"], chartTypes: ["card"], default: true },
  ],
  instructor: [
    { id: "instructor-sections", canvas: true, title: "My classes and student progress", description: "Open a class folder for grades, submissions, missing work, and Canvas activity", supportedFilters: ["term", "from", "to", "course", "section"], chartTypes: ["folders"], default: true },
    { id: "section-performance", title: "Section performance", description: "Compare average grades and submission rates across sections", supportedFilters: ["term", "from", "to", "course", "section"], chartTypes: ["bar", "line", "table"], default: true },
    { id: "assignment-rate", canvas: true, title: "Assignment and quiz submissions", description: "On-time, late, missing, and excused work by assessment", supportedFilters: ["term", "from", "to", "course", "section"], chartTypes: ["bar", "table"], default: true },
    { id: "grading-status", canvas: true, title: "Grading status", description: "Work waiting for a grade, grades not yet posted, and days to grade", supportedFilters: ["term", "from", "to", "course", "section"], chartTypes: ["table"], default: true },
    { id: "instructor-attendance", title: "Attendance by class", description: "Attendance rates for sections you teach, when the school records attendance", supportedFilters: ["term", "from", "to", "course", "section"], chartTypes: ["bar", "table"] },
    { id: "instructor-at-risk", canvas: true, title: "Students needing follow-up", description: "Students in your sections with missing work, a low current score, no recent Canvas activity, or low attendance", supportedFilters: ["term", "from", "to", "course", "section"], chartTypes: ["table"], default: true },
    { id: "item-analysis", title: "Quiz question analysis", description: "Question difficulty and incorrect-response rates", supportedFilters: ["term", "from", "to", "course", "section"], chartTypes: ["bar", "table"] },
    { id: "engagement", canvas: true, title: "Canvas engagement", description: "Busiest hours by page views and participations in your sections", supportedFilters: ["term", "from", "to", "course", "section"], chartTypes: ["heatmap", "table"], default: true },
  ],
  admin: [
    { id: "enrollment-summary", title: "Enrollment snapshot", description: "Unique enrolled students and waitlisted enrollments", supportedFilters: ["term", "from", "to", "specialization", "program", "course", "section", "yearLevel", "status"], chartTypes: ["metrics"], default: true },
    { id: "enrollment-specialization", title: "Enrollment by specialization", description: "Student counts across academic specializations", supportedFilters: ["term", "from", "to", "specialization", "program", "course", "section", "yearLevel", "status"], chartTypes: ["bar", "table"], default: true },
    { id: "enrollment-year-level", title: "Enrollment by year level", description: "Enrolled students by year of study", supportedFilters: ["term", "from", "to", "specialization", "program", "course", "section", "yearLevel", "status"], chartTypes: ["bar", "table"], default: true },
    { id: "enrollment-retention", title: "Retention and withdrawal", description: "Active, withdrawn, and dropped enrollment rates", supportedFilters: ["term", "from", "to", "specialization", "program", "course", "section", "status"], chartTypes: ["bar", "table"] },
    { id: "seat-utilization", title: "Seat utilization", description: "Section capacity, enrollment, and available seats", supportedFilters: ["term", "from", "to", "specialization", "program", "course", "section"], chartTypes: ["bar", "table"], default: true },
    { id: "finance-overview", title: "Tuition billed and collected", description: "Gross and net billed, scholarships and discounts, collected, and collection rate", supportedFilters: ["term", "from", "to", "specialization", "program"], chartTypes: ["bar", "table"], default: true },
    { id: "finance-outstanding", title: "Outstanding tuition", description: "Unpaid balances grouped by aging bucket", supportedFilters: ["term", "from", "to", "specialization", "program"], chartTypes: ["bar", "table"], default: true },
    { id: "income-specialization", title: "Payments by specialization", description: "Collected tuition by academic specialization", supportedFilters: ["term", "from", "to", "specialization", "program"], chartTypes: ["bar", "table"] },
    { id: "finance-refunds", title: "Refunds", description: "Refund totals for the selected term and programs", supportedFilters: ["term", "from", "to", "specialization", "program"], chartTypes: ["metrics"] },
    { id: "academic-quality", title: "Academic quality", description: "Average final grade by specialization", supportedFilters: ["term", "from", "to", "specialization", "program"], chartTypes: ["bar", "table"], default: true },
    { id: "pass-rates", title: "Course pass rates", description: "Share of final grades meeting the passing threshold", supportedFilters: ["term", "from", "to", "specialization", "program", "course", "section"], chartTypes: ["bar", "table"] },
    { id: "instructor-ratings", title: "Instructor ratings", description: "Average course ratings with privacy-aware source data", supportedFilters: ["term", "from", "to", "specialization", "program", "course", "section", "instructor"], chartTypes: ["bar", "table"] },
    { id: "course-popularity", title: "Course demand", description: "Unique student enrollments by course", supportedFilters: ["term", "from", "to", "specialization", "program", "course", "section"], chartTypes: ["bar", "table"] },
    { id: "canvas-course-activity", canvas: true, title: "Canvas course activity", description: "Least active courses first: students who opened the course, page views, and participations", supportedFilters: ["term", "from", "to", "specialization", "program", "course", "section"], chartTypes: ["table"], default: true },
  ],
};

router.get("/", (req, res) => {
  return sendSuccess(res, catalogs[req.user.role] || []);
});

module.exports = router;
