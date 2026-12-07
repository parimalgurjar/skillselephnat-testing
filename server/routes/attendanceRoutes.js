
const express = require("express");

const {
  getAttendance,
  getAttendanceStats,
  getMyBatches,
  getStudentsForAttendance,
  markAttendance,
  getMyAttendance,
  getAttendanceReport,
  exportAttendance,
  updateAttendanceSchedule,
  updateSingleAttendance,
} = require("../controllers/attendanceController");

const {
  protect,
  authorize,
} = require("../middleware/authMiddleware");

const router = express.Router();

/* =====================================================
   STUDENT - OWN ATTENDANCE
===================================================== */

router.get(
  "/my-attendance",
  protect,
  authorize("STUDENT"),
  getMyAttendance
);

/* =====================================================
   ADMIN / TEACHER - GET ATTENDANCE BATCHES
===================================================== */

router.get(
  "/my-batches",
  protect,
  authorize("ADMIN", "TEACHER"),
  getMyBatches
);

/* =====================================================
   ADMIN / TEACHER - GET STUDENTS FOR ATTENDANCE
===================================================== */

router.get(
  "/my-students",
  protect,
  authorize("ADMIN", "TEACHER"),
  getStudentsForAttendance
);

/* =====================================================
   ADMIN - ATTENDANCE STATS
===================================================== */

router.get(
  "/stats",
  protect,
  authorize("ADMIN"),
  getAttendanceStats
);

/* =====================================================
   ADMIN - ALL ATTENDANCE RECORDS
===================================================== */

router.get(
  "/",
  protect,
  authorize("ADMIN"),
  getAttendance
);

/* =====================================================
   ADMIN / TEACHER - ATTENDANCE REPORT
===================================================== */

router.get(
  "/report",
  protect,
  authorize("ADMIN", "TEACHER"),
  getAttendanceReport
);

/* =====================================================
   ADMIN / TEACHER - MARK / UPDATE ATTENDANCE
===================================================== */

router.post(
  "/mark",
  protect,
  authorize("ADMIN", "TEACHER"),
  markAttendance
);

/* =====================================================
   ADMIN ONLY - UPDATE INDIVIDUAL ATTENDANCE

   Students cannot modify attendance.
   Teachers use the bulk attendance API.
===================================================== */

router.put(
  "/:id",
  protect,
  authorize("ADMIN"),
  updateSingleAttendance
);

/* =====================================================
   ADMIN - UPDATE ATTENDANCE SCHEDULE
===================================================== */

router.post(
  "/schedule",
  protect,
  authorize("ADMIN"),
  updateAttendanceSchedule
);

/* =====================================================
   LEGACY API SUPPORT
===================================================== */

router.post(
  "/",
  protect,
  authorize("ADMIN", "TEACHER"),
  markAttendance
);

/* =====================================================
   ADMIN - EXPORT ATTENDANCE
===================================================== */

router.get(
  "/export",
  protect,
  authorize("ADMIN"),
  exportAttendance
);

module.exports = router;
