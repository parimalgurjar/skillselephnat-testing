
const User = require("../models/User");
const Attendance = require("../models/Attendance");
const Task = require("../models/Task");
const Batch = require("../models/Batch");

/* =====================================================
   STUDENT DASHBOARD
===================================================== */

const getStudentDashboard = async (req, res) => {
  try {
    const studentId = req.user._id;

    const student = await User.findOne({
      _id: studentId,
      role: "STUDENT",
    })
      .select(
        "name email batchId batchTiming teacherId courseId phone avatar joiningDate status isActive createdAt"
      )
      .populate({
        path: "courseId",
        select: "title name",
      })
      .lean();

    if (!student) {
      return res.status(404).json({
        success: false,
        message: "Student not found",
      });
    }

    /* ===============================================
       ATTENDANCE
       LEAVE COUNTED AS ABSENT
    =============================================== */

    const attendanceRecords = await Attendance.find({
      studentId,
    })
      .select("status")
      .lean();

    const totalClasses = attendanceRecords.length;

    const presentClasses = attendanceRecords.filter(
      (record) => record.status === "PRESENT"
    ).length;

    const absentClasses = attendanceRecords.filter(
      (record) => record.status === "ABSENT"
    ).length;

    const leaveClasses = attendanceRecords.filter(
      (record) => record.status === "LEAVE"
    ).length;

    const eligibleClasses =
      presentClasses + absentClasses + leaveClasses;

    const attendancePercentage =
      eligibleClasses > 0
        ? Math.round(
            (presentClasses / eligibleClasses) * 100
          )
        : 0;

    /* ===============================================
       TASKS
       Use batchId, not batchTiming.

       Historical tasks remain visible even when
       the student's batch is completed.
    =============================================== */

    let tasks = [];

    if (student.batchId) {
      tasks = await Task.find({
        batchId: student.batchId,
        status: {
          $ne: "DRAFT",
        },
      })
        .sort({
          createdAt: -1,
        })
        .lean();
    }

    /* ===============================================
       STUDENT-SPECIFIC TASK STATUS
    =============================================== */

    const formattedTasks = tasks.map((task) => {
      const submission = task.submissions?.find(
        (item) =>
          item.studentId?.toString() ===
          studentId.toString()
      );

      const isSubmitted = Boolean(submission);

      return {
        ...task,

        studentStatus: isSubmitted
          ? submission.status
          : "PENDING",

        isSubmitted,

        submittedAt: submission?.submittedAt || null,

        submissionUrl:
          submission?.submissionUrl || "",

        remarks:
          submission?.remarks || "",
      };
    });

    /* ===============================================
       TASK COUNTS
    =============================================== */

    const totalTasks = formattedTasks.length;

    const submittedTasks = formattedTasks.filter(
      (task) => task.isSubmitted
    );

    const pendingTasks = formattedTasks.filter(
      (task) => !task.isSubmitted
    );

    /* ===============================================
       RECENT TASKS
    =============================================== */

    const recentTasks = formattedTasks
      .slice(0, 5)
      .map((task) => ({
        _id: task._id,

        title:
          task.title ||
          "Untitled Task",

        description:
          task.description || "",

        dueDate:
          task.dueDate || null,

        priority:
          task.priority || "Medium",

        status:
          task.studentStatus,

        isSubmitted:
          task.isSubmitted,

        submittedAt:
          task.submittedAt,

        createdAt:
          task.createdAt || null,
      }));

    /* ===============================================
       COURSE PROGRESS
    =============================================== */

    const courseProgress =
      totalTasks > 0
        ? Math.round(
            (submittedTasks.length / totalTasks) * 100
          )
        : 0;

    /* ===============================================
       RESPONSE
    =============================================== */

    return res.status(200).json({
      success: true,

      dashboard: {
        student: {
          _id: student._id,

          name: student.name,

          email: student.email,

          batchId:
            student.batchId || null,

          batchTiming:
            student.batchTiming || "",

          teacherId:
            student.teacherId || null,

          course:
            student.courseId
              ? {
                  _id: student.courseId._id,

                  name:
                    student.courseId.title ||
                    student.courseId.name ||
                    "",
                }
              : null,
        },

        attendance: {
          totalClasses,

          presentClasses,

          absentClasses,

          leaveClasses,

          percentage:
            attendancePercentage,

          requiredAttendance: 90,
        },

        tasks: {
          total: totalTasks,

          completed:
            submittedTasks.length,

          pending:
            pendingTasks.length,

          recent:
            recentTasks,
        },

        courseProgress,

        announcements: [],
      },
    });
  } catch (error) {
    console.error(
      "Student Dashboard Error:",
      error
    );

    return res.status(500).json({
      success: false,
      message: "Unable to load student dashboard",
    });
  }
};


/* =====================================================
   GET LOGGED-IN STUDENT PROFILE
   STUDENT ONLY
===================================================== */

const getStudentProfile = async (req, res) => {
  try {
    const studentId = req.user._id;

    const student = await User.findOne({
      _id: studentId,
      role: "STUDENT",
    })
      .select(
        "name email phone avatar batchId batchTiming courseId teacherId joiningDate status isActive createdAt"
      )
      .populate({
        path: "batchId",
        select: "name code batchTiming startTime endTime classDays",
      })
      .populate({
        path: "courseId",
        select: "title name",
      })
      .populate({
        path: "teacherId",
        select: "name email phone",
      })
      .lean();

    if (!student) {
      return res.status(404).json({
        success: false,
        message: "Student not found",
      });
    }

    /* ===============================================
       ATTENDANCE STATS
       LEAVE COUNTED AS ABSENT
    =============================================== */

    const attendanceRecords = await Attendance.find({
      studentId,
    })
      .select("status")
      .lean();

    const totalClasses = attendanceRecords.length;

    const presentClasses = attendanceRecords.filter(
      (record) => record.status === "PRESENT"
    ).length;

    const absentClasses = attendanceRecords.filter(
      (record) => record.status === "ABSENT"
    ).length;

    const leaveClasses = attendanceRecords.filter(
      (record) => record.status === "LEAVE"
    ).length;

    const eligibleClasses =
      presentClasses + absentClasses + leaveClasses;

    const attendancePercentage =
      eligibleClasses > 0
        ? Math.round(
            (presentClasses / eligibleClasses) * 100
          )
        : 0;

    /* ===============================================
       PROFILE RESPONSE
    =============================================== */

    return res.status(200).json({
      success: true,

      profile: {
        _id: student._id,

        name: student.name,

        email: student.email,

        phone: student.phone || "",

        avatar: student.avatar || "",

        studentId: student._id,

        batchId:
          student.batchId || null,

        batchTiming:
          student.batchTiming || "",

        joiningDate:
          student.joiningDate ||
          student.createdAt,

        accountStatus:
          student.status,

        isActive:
          student.isActive,

        course: student.courseId
          ? {
              _id: student.courseId._id,

              name:
                student.courseId.title ||
                student.courseId.name ||
                "",
            }
          : null,

        teacher: student.teacherId
          ? {
              _id: student.teacherId._id,

              name:
                student.teacherId.name,

              email:
                student.teacherId.email,

              phone:
                student.teacherId.phone || "",
            }
          : null,

        attendance: {
          totalClasses,

          presentClasses,

          absentClasses,

          leaveClasses,

          percentage:
            attendancePercentage,

          requiredAttendance: 90,
        },
      },
    });
  } catch (error) {
    console.error(
      "Get Student Profile Error:",
      error
    );

    return res.status(500).json({
      success: false,
      message:
        "Unable to load student profile",
    });
  }
};


/* =====================================================
   ADMIN REPORTS & ANALYTICS
===================================================== */

const getAdminReports = async (req, res) => {
  try {
    /* ===============================================
       GET STUDENTS WITH CANONICAL BATCH RELATION
    =============================================== */

    const students = await User.find({
      role: "STUDENT",
    })
      .select("_id name batchId batchTiming status isActive")
      .populate({
        path: "batchId",
        select: "_id status",
      })
      .lean();

    /* ===============================================
       GET ALL BATCHES

       Completed batches are included for
       historical analytics.
    =============================================== */

    const batches = await Batch.find({})
      .select(
        "name code batchTiming startTime endTime status"
      )
      .sort({
        createdAt: 1,
      })
      .lean();

    const batchMap = new Map(
      batches.map((batch) => [
        String(batch._id),
        batch,
      ])
    );

    /* ===============================================
       STUDENT BATCH ID HELPER
    =============================================== */

    const getStudentBatchId = (student) => {
      const value = student?.batchId;

      return value?._id
        ? String(value._id)
        : value
          ? String(value)
          : null;
    };

    /* ===============================================
       GROUP STUDENTS BY BATCH ID
    =============================================== */

    const studentsByBatchId = new Map();

    students.forEach((student) => {
      const batchId = getStudentBatchId(student);

      if (!batchId) return;

      if (!studentsByBatchId.has(batchId)) {
        studentsByBatchId.set(batchId, []);
      }

      studentsByBatchId.get(batchId).push(student);
    });

    /* ===============================================
       GET ATTENDANCE BY BATCH ID
    =============================================== */

    const attendanceRecords = await Attendance.find({})
      .select(
        "studentId batchId status date"
      )
      .lean();

    /* ===============================================
       GET TASKS BY BATCH ID
    =============================================== */

    const tasks = await Task.find({
      status: {
        $ne: "DRAFT",
      },
    })
      .select(
        "batchId submissions createdAt status"
      )
      .lean();

    /* ===============================================
       TOTAL COUNTS

       Exclude students belonging to completed batches.

       Unassigned legacy students are retained.
       Never guess their batch using batchTiming.
    =============================================== */

    const totalStudents = students.filter((student) => {
      const batchId = getStudentBatchId(student);

      if (!batchId) return true;

      const batch = batchMap.get(batchId);

      return (
        !batch ||
        String(batch.status || "").toUpperCase() !== "COMPLETED"
      );
    }).length;

    const totalTeachers =
      await User.countDocuments({
        role: "TEACHER",
        status: "ACTIVE",
      });

    /* ===============================================
       OVERALL ATTENDANCE

       Historical records remain included.
       LEAVE COUNTED AS ABSENT.
    =============================================== */

    const presentRecords =
      attendanceRecords.filter(
        (record) => record.status === "PRESENT"
      ).length;

    const absentRecords =
      attendanceRecords.filter(
        (record) => record.status === "ABSENT"
      ).length;

    const leaveRecords =
      attendanceRecords.filter(
        (record) => record.status === "LEAVE"
      ).length;

    const totalEligibleRecords =
      presentRecords + absentRecords + leaveRecords;

    const averageAttendance =
      totalEligibleRecords > 0
        ? Math.round(
            (presentRecords /
              totalEligibleRecords) * 100
          )
        : 0;

    /* ===============================================
       TASK COMPLETION

       Match task and students by batchId only.
       Only APPROVED submissions count as completed.
    =============================================== */

    let totalTaskOpportunities = 0;

    let approvedSubmissions = 0;

    tasks.forEach((task) => {
      const taskBatchId = task.batchId
        ? String(task.batchId)
        : null;

      if (!taskBatchId) return;

      const batchStudents =
        studentsByBatchId.get(taskBatchId) || [];

      const batchStudentIds = new Set(
        batchStudents.map(
          (student) => String(student._id)
        )
      );

      totalTaskOpportunities +=
        batchStudents.length;

      approvedSubmissions +=
        (task.submissions || []).filter(
          (submission) =>
            submission.status === "APPROVED" &&
            batchStudentIds.has(
              String(submission.studentId)
            )
        ).length;
    });

    const taskCompletion =
      totalTaskOpportunities > 0
        ? Math.round(
            (approvedSubmissions /
              totalTaskOpportunities) * 100
          )
        : 0;

    /* ===============================================
       OVERALL PERFORMANCE
    =============================================== */

    const overallPerformance =
      Math.round(
        (averageAttendance +
          taskCompletion) / 2
      );

    /* ===============================================
       BATCH PERFORMANCE

       Completed batches remain visible here
       for historical performance.

       All matching uses batchId.
    =============================================== */

    const batchPerformance =
      batches.map((batch) => {
        const batchId = String(batch._id);

        const batchStudents =
          studentsByBatchId.get(batchId) || [];

        const studentIds = new Set(
          batchStudents.map(
            (student) => String(student._id)
          )
        );

        const batchAttendance =
          attendanceRecords.filter(
            (record) =>
              String(record.batchId) === batchId &&
              studentIds.has(
                String(record.studentId)
              )
          );

        const batchPresent =
          batchAttendance.filter(
            (record) => record.status === "PRESENT"
          ).length;

        const batchAbsent =
          batchAttendance.filter(
            (record) => record.status === "ABSENT"
          ).length;

        const batchLeave =
          batchAttendance.filter(
            (record) => record.status === "LEAVE"
          ).length;

        const batchEligible =
          batchPresent + batchAbsent + batchLeave;

        const attendancePercentage =
          batchEligible > 0
            ? Math.round(
                (batchPresent / batchEligible) * 100
              )
            : 0;

        const batchTasks =
          tasks.filter(
            (task) =>
              String(task.batchId) === batchId
          );

        const totalOpportunities =
          batchTasks.length *
          batchStudents.length;

        let batchApproved = 0;

        batchTasks.forEach((task) => {
          batchApproved +=
            (task.submissions || []).filter(
              (submission) =>
                submission.status === "APPROVED" &&
                studentIds.has(
                  String(submission.studentId)
                )
            ).length;
        });

        const completion =
          totalOpportunities > 0
            ? Math.round(
                (batchApproved /
                  totalOpportunities) * 100
              )
            : 0;

        const performance =
          Math.round(
            (attendancePercentage +
              completion) / 2
          );

        return {
          _id: batch._id,

          batch:
            batch.name ||
            batch.batchTiming,

          batchTiming:
            batch.batchTiming,

          status:
            batch.status,

          students:
            batchStudents.length,

          attendance:
            attendancePercentage,

          completion,

          performance,
        };
      });

    /* ===============================================
       MONTHLY PERFORMANCE
       LAST 6 MONTHS

       Preserve historical monthly records.
       Task matching uses batchId.
    =============================================== */

    const monthlyData = [];

    const currentDate =
      new Date();

    for (
      let i = 5;
      i >= 0;
      i--
    ) {
      const monthDate =
        new Date(
          currentDate.getFullYear(),
          currentDate.getMonth() - i,
          1
        );

      const nextMonth =
        new Date(
          currentDate.getFullYear(),
          currentDate.getMonth() - i + 1,
          1
        );

      const monthAttendance =
        attendanceRecords.filter(
          (record) => {
            const recordDate =
              new Date(record.date);

            return (
              recordDate >= monthDate &&
              recordDate < nextMonth
            );
          }
        );

      const monthPresent =
        monthAttendance.filter(
          (record) => record.status === "PRESENT"
        ).length;

      const monthAbsent =
        monthAttendance.filter(
          (record) => record.status === "ABSENT"
        ).length;

      const monthLeave =
        monthAttendance.filter(
          (record) => record.status === "LEAVE"
        ).length;

      const monthEligible =
        monthPresent + monthAbsent + monthLeave;

      const monthlyAttendance =
        monthEligible > 0
          ? Math.round(
              (monthPresent / monthEligible) * 100
            )
          : 0;

      let monthTaskOpportunities = 0;

      let monthApprovedTasks = 0;

      tasks.forEach((task) => {
        const taskBatchId = task.batchId
          ? String(task.batchId)
          : null;

        if (!taskBatchId) return;

        const batchStudents =
          studentsByBatchId.get(taskBatchId) || [];

        const batchStudentIds = new Set(
          batchStudents.map(
            (student) => String(student._id)
          )
        );

        const taskCreatedAt =
          new Date(task.createdAt);

        if (
          !Number.isNaN(taskCreatedAt.getTime()) &&
          taskCreatedAt < nextMonth
        ) {
          monthTaskOpportunities +=
            batchStudents.length;
        }

        const approvedInMonth =
          (task.submissions || []).filter(
            (submission) => {
              if (
                submission.status !== "APPROVED" ||
                !submission.reviewedAt ||
                !batchStudentIds.has(
                  String(submission.studentId)
                )
              ) {
                return false;
              }

              const reviewDate =
                new Date(submission.reviewedAt);

              return (
                reviewDate >= monthDate &&
                reviewDate < nextMonth
              );
            }
          ).length;

        monthApprovedTasks +=
          approvedInMonth;
      });

      const monthlyTaskCompletion =
        monthTaskOpportunities > 0
          ? Math.round(
              (monthApprovedTasks /
                monthTaskOpportunities) * 100
            )
          : 0;

      const monthlyPerformance =
        monthEligible === 0 &&
        monthTaskOpportunities === 0
          ? 0
          : Math.round(
              (monthlyAttendance +
                monthlyTaskCompletion) / 2
            );

      monthlyData.push({
        month:
          monthDate.toLocaleString(
            "en-IN",
            {
              month: "short",
            }
          ),

        value:
          monthlyPerformance,

        attendance:
          monthlyAttendance,

        completion:
          monthlyTaskCompletion,
      });
    }

    /* ===============================================
       QUICK INSIGHTS

       Pending task students are counted only
       from ACTIVE batches.
    =============================================== */

    const batchesWithStudents =
      batchPerformance.filter(
        (batch) => batch.students > 0
      );

    const bestBatch =
      batchesWithStudents.length > 0
        ? [...batchesWithStudents].sort(
            (a, b) =>
              b.performance - a.performance
          )[0]
        : null;

    const lowestAttendanceBatch =
      batchesWithStudents.length > 0
        ? [...batchesWithStudents].sort(
            (a, b) =>
              a.attendance - b.attendance
          )[0]
        : null;

    const pendingTaskStudents =
      students.filter(
        (student) => {
          const studentBatchId =
            getStudentBatchId(student);

          if (!studentBatchId) {
            return false;
          }

          const studentBatch =
            batchMap.get(studentBatchId);

          if (
            !studentBatch ||
            String(studentBatch.status || "").toUpperCase() !== "ACTIVE"
          ) {
            return false;
          }

          const studentTasks =
            tasks.filter(
              (task) =>
                String(task.batchId) === studentBatchId
            );

          return studentTasks.some(
            (task) => {
              const submission =
                (task.submissions || []).find(
                  (item) =>
                    String(item.studentId) ===
                    String(student._id)
                );

              return (
                !submission ||
                submission.status !== "APPROVED"
              );
            }
          );
        }
      ).length;

    /* ===============================================
       RESPONSE
    =============================================== */

    return res.status(200).json({
      success: true,

      stats: {
        totalStudents,
        totalTeachers,
        averageAttendance,
        taskCompletion,
        overallPerformance,
      },

      monthlyData,

      batchPerformance,

      insights: {
        bestBatch,

        pendingTaskStudents,

        lowestAttendanceBatch,
      },
    });
  } catch (error) {
    console.error(
      "Get Admin Reports Error:",
      error
    );

    return res.status(500).json({
      success: false,
      message:
        "Unable to load reports and analytics",
    });
  }
};


/* =====================================================
   EXPORTS
===================================================== */

module.exports = {
  getStudentDashboard,
  getStudentProfile,
  getAdminReports,
};
