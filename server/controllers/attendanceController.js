
const Attendance = require("../models/Attendance");
const User = require("../models/User");
const Batch = require("../models/Batch");
const mongoose = require("mongoose");
const LeaveRequest = require("../models/LeaveRequest");

const {
  getDateKey,
  getAttendanceDayType,
  isScheduledClassDate,
} = require("../utils/attendanceSchedule");
const {
  calculateAttendance,
} = require("../utils/attendanceCalculator");

/* =====================================================
   CONSTANTS
===================================================== */

const ATTENDANCE_EDIT_HOURS = 96;

/* =====================================================
   HELPER - VALID MONGODB ID
===================================================== */

const isValidObjectId = (id) => {
  return mongoose.Types.ObjectId.isValid(id);
};

/* =====================================================
   DATE RANGE HELPER
===================================================== */


const getDateRange = (dateValue) => {
  if (!dateValue) return null;

  // Convert the input into an Indian calendar date.
  const dateKey = getDateKey(dateValue);

  if (!dateKey) return null;

  const [year, month, day] = dateKey
    .split("-")
    .map(Number);

  // Validate date components.
  const validationDate = new Date(
    Date.UTC(year, month - 1, day)
  );

  if (
    validationDate.getUTCFullYear() !== year ||
    validationDate.getUTCMonth() !== month - 1 ||
    validationDate.getUTCDate() !== day
  ) {
    return null;
  }

  // Canonical date storage: UTC midnight.
  const start = new Date(
    Date.UTC(year, month - 1, day)
  );

  // Exclusive end boundary.
  const end = new Date(
    Date.UTC(year, month - 1, day + 1)
  );

  return {
    start,
    end,
  };
};


/* =====================================================
   FORMAT SINGLE TIME
===================================================== */

const formatSingleTime = (time) => {
  if (!time) return "";

  const value = time
    .toString()
    .trim()
    .replace(".", ":");

  const parts = value.split(":");

  let hours = parseInt(parts[0], 10);
  const minutes = parseInt(parts[1] || "0", 10);

  if (
    Number.isNaN(hours) ||
    Number.isNaN(minutes)
  ) {
    return time;
  }

  const period =
    hours >= 12 ? "PM" : "AM";

  hours = hours % 12 || 12;

  return `${hours}:${minutes
    .toString()
    .padStart(2, "0")} ${period}`;
};

/* =====================================================
   FORMAT BATCH TIMING
===================================================== */

const formatBatchTiming = (batch) => {
  if (!batch) return "";

  if (
    batch.startTime &&
    batch.endTime
  ) {
    return `${formatSingleTime(
      batch.startTime
    )} - ${formatSingleTime(
      batch.endTime
    )}`;
  }

  if (batch.batchTiming) {
    return batch.batchTiming;
  }

  return "";
};

/* =====================================================
   GET VALID BATCH

   IMPORTANT:
   - batchId is the ONLY batch identifier.
   - batchTiming is display-only.
   - Never identify a batch using batchTiming.
===================================================== */

const getValidBatch = async (
  batchId,
  batchTiming,
  requireActive = true
) => {
  if (!batchId) {
    return {
      success: false,
      message:
        "Valid Batch ID is required. Please select a batch.",
    };
  }

  if (!isValidObjectId(batchId)) {
    return {
      success: false,
      message: "Invalid batch ID",
    };
  }

  const filter = {
    _id: batchId,
  };

  if (requireActive) {
    filter.status = "ACTIVE";
  }

  const batch = await Batch.findOne(filter).lean();

  if (!batch) {
    return {
      success: false,
      message: requireActive
        ? "Selected batch was not found or is inactive/completed"
        : "Selected batch was not found",
    };
  }

  return {
    success: true,
    batch,
  };
};

/* =====================================================
   CHECK BATCH ATTENDANCE ACCESS
===================================================== */

const canManageBatchAttendance = (
  batch,
  user
) => {
  if (!batch || !user) {
    return false;
  }

  if (user.role === "ADMIN") {
    return true;
  }

  if (user.role !== "TEACHER") {
    return false;
  }

  const teacherId =
    user._id.toString();

  const educatorId =
    batch.educator?._id?.toString() ||
    batch.educator?.toString();

  if (educatorId === teacherId) {
    return true;
  }

  const attendanceTeachers =
    batch.attendanceTeachers || [];

  return attendanceTeachers.some(
    (teacher) => {
      const id =
        teacher?._id?.toString() ||
        teacher?.toString();

      return id === teacherId;
    }
  );
};

/* =====================================================
   GET EDITABLE UNTIL
===================================================== */

const getEditableUntil = (markedAt) => {
  if (!markedAt) {
    return null;
  }

  return new Date(
    new Date(markedAt).getTime() +
      ATTENDANCE_EDIT_HOURS *
        60 *
        60 *
        1000
  );
};

/* =====================================================
   GET ATTENDANCE EDIT META
===================================================== */

const getAttendanceEditMeta = (
  attendanceRecords,
  req
) => {
  if (!attendanceRecords.length) {
    return {
      isMarked: false,
      markedBy: null,
      markedAt: null,
      editableUntil: null,
      isOwner: false,
      isLocked: false,
      canEdit: true,
    };
  }

  const firstRecord =
    attendanceRecords[0];

  const currentUserId =
    req.user._id.toString();

  const isAdmin =
    req.user.role === "ADMIN";

  const markedById =
    firstRecord.markedBy?._id
      ? firstRecord.markedBy._id.toString()
      : firstRecord.markedBy?.toString();

  const isOwner =
    markedById === currentUserId;

  const markedAt =
    firstRecord.markedAt ||
    firstRecord.createdAt ||
    null;

  const editableUntil =
    getEditableUntil(markedAt);

  const isLocked =
    editableUntil
      ? new Date() >= editableUntil
      : false;

  let canEdit = false;

if (isAdmin) {
  canEdit = true;
} else if (!isLocked && isOwner) {
  canEdit = true;
}

  return {
    isMarked: true,

    markedBy:
      firstRecord.markedBy
        ? {
            _id:
              firstRecord.markedBy._id,

            name:
              firstRecord.markedBy.name,

            role:
              firstRecord.markedBy.role,
          }
        : null,

    markedAt,

    editableUntil,

    isOwner,

    isLocked,

    canEdit,
  };
};

/* =====================================================
   ADMIN - GET ATTENDANCE DATA
===================================================== */

const getAttendance = async (req, res) => {
  try {
    const { batchId, batchTiming, date, search } = req.query;

    if (search !== undefined && typeof search !== "string") {
      return res.status(400).json({
        success: false,
        message: "Search must be a string",
      });
    }

  const filter = {};

const effectiveDate = date || new Date();
const dateRange = getDateRange(effectiveDate);

if (!dateRange) {
  return res.status(400).json({
    success: false,
    message: "Invalid date format",
  });
}

filter.date = {
  $gte: dateRange.start,
  $lt: dateRange.end,
};

    if (batchId || batchTiming) {
      const validation = await getValidBatch(
        batchId,
        batchTiming,
        false
      );

      if (!validation.success) {
        return res.status(400).json({
          success: false,
          message: validation.message,
        });
      }

      filter.batchId = validation.batch._id;
    }

    const studentFilter = {
      role: "STUDENT",
      isActive: true,
      batchId: { $exists: true, $ne: null },
    };

    if (filter.batchId) {
      studentFilter.batchId = filter.batchId;
    }

    const activeStudents = await User.find(studentFilter)
      .select("_id name email phone avatar batchId batchTiming")
      .lean();

    if (!activeStudents.length) {
      return res.status(200).json({
        success: true,
        count: 0,
        records: [],
      });
    }

    const currentBatchMap = new Map(
      activeStudents.map((student) => [
        student._id.toString(),
        student.batchId.toString(),
      ])
    );

    const attendanceRecords = await Attendance.find({
      ...filter,
      studentId: {
        $in: activeStudents.map((student) => student._id),
      },
    })
      .populate({
        path: "studentId",
        select: "name email phone avatar batchId batchTiming",
        populate: {
          path: "batchId",
          select: "name code batchTiming startTime endTime classDays scheduleOverrides startDate",
        },
      })
      .populate({
        path: "batchId",
        select: "name code batchTiming startTime endTime classDays scheduleOverrides startDate",
      })
      .populate("markedBy", "name role")
      .sort({
        date: -1,
        markedAt: -1,
        createdAt: -1,
      })
      .lean();

    // Ignore attendance belonging to an old batch.
    const uniqueRecords = new Map();

    for (const record of attendanceRecords) {
      if (!record.studentId || !record.batchId) continue;

      const studentId = record.studentId._id.toString();
      const attendanceBatchId = record.batchId._id.toString();
      const currentBatchId = currentBatchMap.get(studentId);

      if (!currentBatchId || currentBatchId !== attendanceBatchId) {
        continue;
      }

      if (uniqueRecords.has(studentId)) {
        continue;
      }

      uniqueRecords.set(studentId, record);
    }

    let filteredRecords = Array.from(uniqueRecords.values());

    // Ignore records on dates that are OFF for that batch.
    filteredRecords = filteredRecords.filter((record) => {
      const recordBatch = record.batchId || record.studentId?.batchId;

      return (
        recordBatch &&
        getAttendanceDayType(recordBatch, effectiveDate) === "CLASS"
      );
    });

    if (search?.trim()) {
      const searchValue = search.trim().toLowerCase();

      filteredRecords = filteredRecords.filter((record) => {
        const name = record.studentId?.name || "";
        const email = record.studentId?.email || "";

        return (
          name.toLowerCase().includes(searchValue) ||
          email.toLowerCase().includes(searchValue)
        );
      });
    }

    const recordsByStudent = new Map();

    const formattedRecords = filteredRecords.map((record) => {
      const batch = record.batchId || record.studentId?.batchId || null;

      const dayType = batch
        ? getAttendanceDayType(batch, effectiveDate)
        : "OFF";

      const formatted = {
        _id: record._id,

        student: record.studentId
          ? {
              _id: record.studentId._id,
              name: record.studentId.name,
              email: record.studentId.email,
              phone: record.studentId.phone,
              avatar: record.studentId.avatar || "",
            }
          : null,

        batch: batch
          ? {
              _id: batch._id,
              name: batch.name || "",
              code: batch.code || "",
              batchTiming: batch.batchTiming || "",
              displayTiming: formatBatchTiming(batch),
              dayType,
              isOffDay: dayType === "OFF",
            }
          : null,

        batchId: batch?._id || null,
        batchTiming: batch?.batchTiming || record.batchTiming || "",
        date: record.date,
        dayType,
        isOffDay: dayType === "OFF",
        status: record.status,
        markedAt: record.markedAt || record.createdAt || null,

        markedBy: record.markedBy
          ? {
              _id: record.markedBy._id,
              name: record.markedBy.name,
              role: record.markedBy.role,
            }
          : null,
      };

      if (formatted.student?._id) {
        recordsByStudent.set(
          formatted.student._id.toString(),
          formatted
        );
      }

      return formatted;
    });

    // Include complete active student roster.
    const batchIds = [
      ...new Set(
        activeStudents
          .map((student) => student.batchId?.toString())
          .filter(Boolean)
      ),
    ];

    const batches = await Batch.find({
      _id: { $in: batchIds },
    })
      .select("name code batchTiming startTime endTime classDays scheduleOverrides startDate")
      .lean();

    const batchMap = new Map(
      batches.map((batch) => [
        batch._id.toString(),
        batch,
      ])
    );

    let records = activeStudents.map((student) => {
      const studentId = student._id.toString();
      const existing = recordsByStudent.get(studentId);

      if (existing) return existing;

      const batchId = student.batchId?.toString();
      const batch = batchMap.get(batchId) || null;

      const dayType = batch
        ? getAttendanceDayType(batch, date || new Date())
        : "OFF";

      return {
        _id: `unmarked-${studentId}`,

        student: {
          _id: student._id,
          name: student.name || "",
          email: student.email || "",
          phone: student.phone || "",
          avatar: student.avatar || "",
        },

        batch: batch
          ? {
              _id: batch._id,
              name: batch.name || "",
              code: batch.code || "",
              batchTiming: batch.batchTiming || student.batchTiming || "",
              displayTiming: formatBatchTiming(batch),
              dayType,
              isOffDay: dayType === "OFF",
            }
          : {
              _id: student.batchId,
              name: "",
              code: "",
              batchTiming: student.batchTiming || "",
              displayTiming: student.batchTiming || "",
              dayType: "OFF",
              isOffDay: true,
            },

        batchId: student.batchId,
        batchTiming: student.batchTiming || batch?.batchTiming || "",
        date: dateRange.start,
        dayType,
        isOffDay: dayType === "OFF",
        status: dayType === "OFF" ? "OFF" : "NOT_MARKED",
        markedAt: null,
        markedBy: null,
      };
    });

    if (search?.trim()) {
      const searchValue = search.trim().toLowerCase();

      records = records.filter((record) => {
        const name = record.student?.name || "";
        const email = record.student?.email || "";

        return (
          name.toLowerCase().includes(searchValue) ||
          email.toLowerCase().includes(searchValue)
        );
      });
    }

    return res.status(200).json({
      success: true,
      count: records.length,
      records,
    });
  } catch (error) {
    console.error("Get Attendance Error:", error);

    return res.status(500).json({
      success: false,
      message: "Server error while fetching attendance",
    });
  }
};

/* =====================================================
   ADMIN - UPDATE BATCH ATTENDANCE SCHEDULE

   CLASS = Allow attendance
   OFF   = Disable attendance
   RESET = Restore regular schedule
===================================================== */

const updateAttendanceSchedule = async (req, res) => {
  try {
    const { batchId, date, status, reason = "" } = req.body;

    if (!mongoose.Types.ObjectId.isValid(batchId)) {
      return res.status(400).json({
        success: false,
        message: "Valid batch ID is required.",
      });
    }

    const dateRange = getDateRange(date);

    if (!dateRange) {
      return res.status(400).json({
        success: false,
        message: "Valid date is required.",
      });
    }

    if (!["CLASS", "OFF", "RESET"].includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Status must be CLASS, OFF or RESET.",
      });
    }

    if (typeof reason !== "string" || reason.length > 200) {
      return res.status(400).json({
        success: false,
        message: "Reason must be a maximum of 200 characters.",
      });
    }

    const batch = await Batch.findOne({
      _id: batchId,
      status: "ACTIVE",
    });

    if (!batch) {
      return res.status(404).json({
        success: false,
        message: "Active batch not found.",
      });
    }

    const dateKey = getDateKey(dateRange.start);

    if (status === "RESET") {
      batch.scheduleOverrides = (
        batch.scheduleOverrides || []
      ).filter(
        (item) => getDateKey(item.date) !== dateKey
      );
    } else {
      const existingIndex = (
        batch.scheduleOverrides || []
      ).findIndex(
        (item) => getDateKey(item.date) === dateKey
      );

      const overrideData = {
        date: dateRange.start,
        status,
        reason: reason.trim(),
        updatedBy: req.user._id,
        updatedAt: new Date(),
      };

      if (existingIndex >= 0) {
        batch.scheduleOverrides[existingIndex] = overrideData;
      } else {
        batch.scheduleOverrides.push(overrideData);
      }
    }

    await batch.save();

    const finalDayType = getAttendanceDayType(
      batch,
      dateRange.start
    );

    return res.status(200).json({
      success: true,
      message:
        status === "RESET"
          ? "Regular batch schedule restored."
          : `Attendance schedule updated to ${status}.`,
      schedule: {
        batchId: batch._id,
        date: dateKey,
        status: finalDayType,
        override: status !== "RESET",
        reason: status === "RESET" ? "" : reason.trim(),
      },
    });
  } catch (error) {
    console.error("Update Attendance Schedule Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to update attendance schedule.",
    });
  }
};

/* =====================================================
   ADMIN - GET ATTENDANCE STATS
===================================================== */

const getAttendanceStats = async (req, res) => {
  try {
    const { date, batchId } = req.query;

    if (batchId && !isValidObjectId(batchId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid batch ID",
      });
    }

    const dateRange = getDateRange(date || new Date());

    if (!dateRange) {
      return res.status(400).json({
        success: false,
        message: "Invalid date format",
      });
    }

    const completedBatches = await Batch.find({
      status: "COMPLETED",
    })
      .select("_id")
      .lean();

    const completedBatchIds = completedBatches.map(
      (batch) => batch._id
    );

    if (
      batchId &&
      completedBatchIds.some(
        (id) => id.toString() === batchId.toString()
      )
    ) {
      return res.status(200).json({
        success: true,
        stats: {
          totalStudents: 0,
          scheduledStudents: 0,
          presentToday: 0,
          absentToday: 0,
          leaveToday: 0,
          unmarkedStudents: 0,
          averageAttendance: 0,
          dayType: "OFF",
          isOffDay: true,
        },
      });
    }

    const studentFilter = {
      role: "STUDENT",
      isActive: true,
      batchId: {
        $exists: true,
        $ne: null,
        $nin: completedBatchIds,
      },
    };

    if (batchId) {
      studentFilter.batchId = batchId;
    }

    const activeStudents = await User.find(studentFilter)
      .select("_id batchId")
      .lean();

    const totalStudents = activeStudents.length;

    const activeBatchIds = [
      ...new Set(
        activeStudents.map((student) => student.batchId.toString())
      ),
    ];

    const activeBatches = await Batch.find({
      _id: { $in: activeBatchIds },
    })
      .select("_id classDays scheduleOverrides startDate")
      .lean();

    const activeBatchMap = new Map(
      activeBatches.map((batch) => [
        batch._id.toString(),
        batch,
      ])
    );

    const scheduledStudentIds = new Set(
      activeStudents
        .filter((student) => {
          const batch = activeBatchMap.get(
            student.batchId.toString()
          );

          return (
            batch &&
            isScheduledClassDate(batch, dateRange.start)
          );
        })
        .map((student) => student._id.toString())
    );

    const scheduledStudents = scheduledStudentIds.size;

    if (batchId && scheduledStudents === 0 && totalStudents > 0) {
      return res.status(200).json({
        success: true,
        stats: {
          totalStudents,
          scheduledStudents: 0,
          presentToday: 0,
          absentToday: 0,
          leaveToday: 0,
          unmarkedStudents: 0,
          averageAttendance: 0,
          dayType: "OFF",
          isOffDay: true,
        },
      });
    }

    if (!totalStudents) {
      return res.status(200).json({
        success: true,
        stats: {
          totalStudents: 0,
          scheduledStudents: 0,
          presentToday: 0,
          absentToday: 0,
          leaveToday: 0,
          unmarkedStudents: 0,
          averageAttendance: 0,
          dayType: "OFF",
          isOffDay: true,
        },
      });
    }

    const currentBatchMap = new Map(
      activeStudents.map((student) => [
        student._id.toString(),
        student.batchId.toString(),
      ])
    );

    const dateFilter = {
      date: {
        $gte: dateRange.start,
        $lt: dateRange.end,
      },
      studentId: {
        $in: activeStudents.map((student) => student._id),
      },
    };

    if (batchId) {
      dateFilter.batchId = batchId;
    }

    const attendanceRecords = await Attendance.find(dateFilter)
      .select("studentId batchId status markedAt createdAt")
      .sort({
        markedAt: -1,
        createdAt: -1,
      })
      .lean();

    const uniqueAttendance = new Map();

    for (const record of attendanceRecords) {
      if (!record.studentId || !record.batchId) continue;

      const studentId = record.studentId.toString();
      const attendanceBatchId = record.batchId.toString();
      const currentBatchId = currentBatchMap.get(studentId);

      if (
        !currentBatchId ||
        currentBatchId !== attendanceBatchId ||
        !scheduledStudentIds.has(studentId)
      ) {
        continue;
      }

      if (!uniqueAttendance.has(studentId)) {
        uniqueAttendance.set(studentId, record);
      }
    }

    let presentToday = 0;
    let absentToday = 0;
    let leaveToday = 0;

    for (const record of uniqueAttendance.values()) {
      if (record.status === "PRESENT") {
        presentToday++;
      } else if (record.status === "ABSENT") {
        absentToday++;
      } else if (record.status === "LEAVE") {
        leaveToday++;
      }
    }

    const totalRecords = uniqueAttendance.size;

    // Leave counts as absent for attendance percentage.
    const eligibleRecords =
      presentToday + absentToday + leaveToday;

    const averageAttendance =
      eligibleRecords > 0
        ? Math.round((presentToday / eligibleRecords) * 100)
        : 0;

    return res.status(200).json({
      success: true,
      stats: {
        totalStudents,
        scheduledStudents,
        presentToday,
        absentToday,
        leaveToday,
        unmarkedStudents: Math.max(
          scheduledStudents - totalRecords,
          0
        ),
        averageAttendance,
        dayType: batchId ? "CLASS" : "MIXED",
        isOffDay: scheduledStudents === 0,
      },
    });
  } catch (error) {
    console.error("Attendance Stats Error:", error);

    return res.status(500).json({
      success: false,
      message: "Server error while fetching attendance stats",
    });
  }
};

/* =====================================================
   ADMIN / TEACHER - GET ACCESSIBLE BATCHES
===================================================== */

const getMyBatches = async (
  req,
  res
) => {
  try {
    let filter = {
      status: "ACTIVE",
    };

    if (req.user.role === "TEACHER") {
      filter.$or = [
        {
          educator: req.user._id,
        },
        {
          attendanceTeachers:
            req.user._id,
        },
      ];
    }

    const batches =
      await Batch.find(filter)
        .select(
          `
          name
          code
          batchTiming
          startTime
          endTime
          classDays
          scheduleOverrides
          startDate
          attendanceTeachers
          status
          `
        )
        .sort({
          startTime: 1,
          name: 1,
        })
        .lean();

    const formattedBatches =
      batches.map(
        (batch) => ({
          _id: batch._id,

          name:
            batch.name || "",

          code:
            batch.code || "",

          batchTiming:
            batch.batchTiming || "",

          displayTiming:
            formatBatchTiming(batch),

          startTime:
            batch.startTime || "",

          endTime:
            batch.endTime || "",

          classDays:
            batch.classDays || [],

          scheduleOverrides: (batch.scheduleOverrides || []).map((item) => ({
            date: getDateKey(item.date),
            status: item.status,
            reason: item.reason || "",
          })),

          startDate: batch.startDate || null,

          status:
            batch.status || "ACTIVE",
        })
      );

    return res.status(200).json({
      success: true,

      count:
        formattedBatches.length,

      batches:
        formattedBatches,

      batchTimings:
        formattedBatches.map(
          (batch) =>
            batch.batchTiming
        ),
    });
  } catch (error) {
    console.error(
      "Get My Batches Error:",
      error
    );

    return res.status(500).json({
      success: false,
      message:
        "Unable to fetch attendance batches",
    });
  }
};

/* =====================================================
   TEACHER - GET STUDENTS FOR ATTENDANCE
===================================================== */

const getStudentsForAttendance =
  async (req, res) => {
    try {
      const {
        batchId,
        batchTiming,
        date,
      } = req.query;

      if (!date) {
        return res.status(400).json({
          success: false,
          message: "Date is required",
        });
      }

      const dateRange =
        getDateRange(date);

      if (!dateRange) {
        return res.status(400).json({
          success: false,
          message:
            "Invalid date format",
        });
      }

      const batchValidation =
        await getValidBatch(
          batchId,
          batchTiming,
          true
        );

      if (!batchValidation.success) {
        return res.status(400).json({
          success: false,
          message:
            batchValidation.message,
        });
      }

      const selectedBatch =
        batchValidation.batch;

      const dayType = getAttendanceDayType(
        selectedBatch,
        dateRange.start
      );

      const isOffDay = dayType === "OFF";

      const hasAccess =
        canManageBatchAttendance(
          selectedBatch,
          req.user
        );

      if (!hasAccess) {
        return res.status(403).json({
          success: false,
          message:
            "You are not assigned to manage attendance for this batch",
        });
      }

      const students =
        await User.find({
          role: "STUDENT",
          batchId: selectedBatch._id,
          isActive: true,
        })
          .select(
            "name email phone avatar batchId batchTiming"
          )
          .sort({
            name: 1,
          })
          .lean();

      const attendanceRecords =
        await Attendance.find({
          batchId:
            selectedBatch._id,

          date: {
            $gte:
              dateRange.start,

            $lt:
              dateRange.end,
          },
        })
          .select(
            "studentId status markedBy markedAt createdAt"
          )
          .populate(
            "markedBy",
            "name role"
          )
          .sort({
            markedAt: 1,
            createdAt: 1,
          })
          .lean();

      const attendanceMap =
        new Map();

      attendanceRecords.forEach(
        (record) => {
          attendanceMap.set(
            record.studentId.toString(),
            record.status
          );
        }
      );

      if (isOffDay) {
        attendanceMap.clear();
      }

  
const submittedAttendanceRecords =
  attendanceRecords.filter((record) =>
    ["PRESENT", "ABSENT"].includes(record.status)
  );

const attendanceMeta = isOffDay
  ? {
      isMarked: false,
      markedBy: null,
      markedAt: null,
      editableUntil: null,
      isOwner: false,
      isLocked: false,
      canEdit: false,
    }
  : getAttendanceEditMeta(
      submittedAttendanceRecords,
      req
    );



      const approvedLeaves = await LeaveRequest.find({
        batchId: selectedBatch._id,
        status: "APPROVED",
        attendanceMarkedDates: {
          $gte: dateRange.start,
          $lt: dateRange.end,
        },
        studentId: {
          $in: students.map((student) => student._id),
        },
      })
        .select("studentId")
        .lean();

      const approvedLeaveStudentIds = new Set(
        approvedLeaves.map((leave) =>
          leave.studentId.toString()
        )
      );

      const formattedStudents = students.map((student) => {
        const studentId = student._id.toString();

        return {
          ...student,

          batchTiming: selectedBatch.batchTiming || "",

          attendanceStatus:
            attendanceMap.get(studentId) || null,

          dayType,

          isOffDay,

          isApprovedLeave:
            approvedLeaveStudentIds.has(studentId),
        };
      });

      return res.status(200).json({
        success: true,

        attendanceMeta,

        batch: {
          _id:
            selectedBatch._id,

          name:
            selectedBatch.name || "",

          code:
            selectedBatch.code || "",

          batchTiming:
            selectedBatch.batchTiming ||
            "",

          displayTiming:
            formatBatchTiming(
              selectedBatch
            ),

          classDays: selectedBatch.classDays || [],

          dayType,

          isOffDay,

          scheduleOverrides: (selectedBatch.scheduleOverrides || []).map((item) => ({
            date: getDateKey(item.date),
            status: item.status,
            reason: item.reason || "",
          })),
        },

        dayType,

        isOffDay,

        count:
          formattedStudents.length,

        students:
          formattedStudents,
      });
    } catch (error) {
      console.error(
        "Get Attendance Students Error:",
        error
      );

      return res.status(500).json({
        success: false,
        message:
          "Unable to fetch students",
      });
    }
  };

/* =====================================================
   MARK BULK ATTENDANCE

   RULES:
   1. Admin can mark/edit anytime
   2. Only assigned teachers can mark attendance
   3. First teacher becomes attendance owner
   4. Admin can edit anytime
   5. Assigned teachers can edit within 96 hours
===================================================== */

const markAttendance =
  async (req, res) => {
    try {
      const {
        batchId,
        batchTiming,
        date,
        attendance,
        studentId,
        status,
      } = req.body;

      if (!date) {
        return res.status(400).json({
          success: false,
          message: "Date is required",
        });
      }

      const dateRange =
        getDateRange(date);

      if (!dateRange) {
        return res.status(400).json({
          success: false,
          message:
            "Invalid date format",
        });
      }

      const batchValidation =
        await getValidBatch(
          batchId,
          batchTiming
        );

      if (!batchValidation.success) {
        return res.status(400).json({
          success: false,
          message:
            batchValidation.message,
        });
      }

      const selectedBatch =
        batchValidation.batch;

      // Do not allow attendance on an OFF date.
      const dayType = getAttendanceDayType(
        selectedBatch,
        dateRange.start
      );

      if (dayType !== "CLASS") {
        return res.status(409).json({
          success: false,
          code: "ATTENDANCE_OFF_DAY",
          message:
            "Attendance cannot be marked because this batch is OFF on the selected date.",
        });
      }

      const hasAccess =
        canManageBatchAttendance(
          selectedBatch,
          req.user
        );

      if (!hasAccess) {
        return res.status(403).json({
          success: false,
          message:
            "You are not assigned to mark attendance for this batch",
        });
      }

      let attendanceData =
        attendance;

      if (
        !Array.isArray(
          attendanceData
        ) &&
        studentId &&
        status
      ) {
        attendanceData = [
          {
            studentId,
            status,
          },
        ];
      }

      if (
        !Array.isArray(
          attendanceData
        ) ||
        attendanceData.length === 0
      ) {
        return res.status(400).json({
          success: false,
          message:
            "Attendance data is required",
        });
      }

      const normalizedAttendance =
        attendanceData.map(
          (item) => ({
            studentId:
              item.studentId,

            status:
              item.status?.toUpperCase(),
          })
        );

      const uniqueStudentIds =
        new Set(
          normalizedAttendance.map(
            (item) =>
              item.studentId?.toString()
          )
        );

      if (
        uniqueStudentIds.size !==
        normalizedAttendance.length
      ) {
        return res.status(400).json({
          success: false,
          message:
            "Duplicate student attendance records are not allowed",
        });
      }

      const invalidRecord =
        normalizedAttendance.find(
          (item) =>
            !item.studentId ||
            !isValidObjectId(
              item.studentId
            ) ||
            ![
              "PRESENT",
              "ABSENT",
              "LEAVE",
            ].includes(item.status)
        );

      if (invalidRecord) {
        return res.status(400).json({
          success: false,
          message:
            "Invalid attendance record",
        });
      }

      const studentIds =
        normalizedAttendance.map(
          (item) =>
            item.studentId
        );

      const students =
        await User.find({
          _id: {
            $in: studentIds,
          },

          role: "STUDENT",

          batchId:
            selectedBatch._id,

          isActive: true,
        })
          .select("_id")
          .lean();

      if (
        students.length !==
        normalizedAttendance.length
      ) {
        return res.status(403).json({
          success: false,
          message:
            "One or more students do not belong to this batch",
        });
      }

      // Prevent teachers from changing approved leaves.
      if (req.user.role === "TEACHER") {
        const approvedLeaves = await LeaveRequest.find({
          batchId: selectedBatch._id,
          status: "APPROVED",
          attendanceMarkedDates: {
            $gte: dateRange.start,
            $lt: dateRange.end,
          },
          studentId: {
            $in: studentIds,
          },
        })
          .select("studentId")
          .lean();

        const protectedStudentIds = new Set(
          approvedLeaves.map((leave) =>
            leave.studentId.toString()
          )
        );

        const invalidChange = normalizedAttendance.some(
          (item) =>
            protectedStudentIds.has(item.studentId.toString()) &&
            item.status !== "LEAVE"
        );

        if (invalidChange) {
          return res.status(403).json({
            success: false,
            message:
              "Approved leave cannot be changed by teachers. Only admin can edit it.",
          });
        }

        const manualLeave = normalizedAttendance.some(
          (item) => item.status === "LEAVE"
        );

        if (manualLeave) {
          const approvedIds = new Set(
            approvedLeaves.map((leave) =>
              leave.studentId.toString()
            )
          );

          const unauthorizedLeave = normalizedAttendance.some(
            (item) =>
              item.status === "LEAVE" &&
              !approvedIds.has(item.studentId.toString())
          );

          if (unauthorizedLeave) {
            return res.status(403).json({
              success: false,
              message:
                "Teachers cannot manually mark leave. Leave must be approved by admin.",
            });
          }
        }
      }

      const totalActiveStudents =
        await User.countDocuments({
          role: "STUDENT",
          batchId: selectedBatch._id,
          isActive: true,
        });

      if (
        normalizedAttendance.length !==
        totalActiveStudents
      ) {
        return res.status(400).json({
          success: false,
          message:
            `Attendance must be submitted for all ${totalActiveStudents} active students`,
        });
      }

      const existingAttendance =
        await Attendance.find({
          batchId: selectedBatch._id,
          status: {
  $in: ["PRESENT", "ABSENT"],
},
          date: {
            $gte: dateRange.start,
            $lt: dateRange.end,
          },
        })
          .select(
            "markedBy markedAt createdAt"
          )
          .sort({
            markedAt: 1,
            createdAt: 1,
          })
          .lean();

      
const isAdmin = req.user.role === "ADMIN";

if (existingAttendance.length > 0 && !isAdmin) {
  const originalRecord = existingAttendance[0];

  // Only the original teacher can edit attendance.
  const originalTeacherId =
    originalRecord.markedBy?.toString();

  const currentTeacherId =
    req.user._id.toString();

  if (originalTeacherId !== currentTeacherId) {
    return res.status(403).json({
      success: false,
      message:
        "Only the teacher who originally marked this attendance can edit it.",
    });
  }

  // Original teacher can edit within 96 hours.
  const originalMarkedAt =
    originalRecord.markedAt ||
    originalRecord.createdAt;

  const editableUntil =
    getEditableUntil(originalMarkedAt);

  if (
    !editableUntil ||
    new Date() >= editableUntil
  ) {
    return res.status(403).json({
      success: false,
      message:
        "Attendance editing time has expired. Teachers can edit attendance within 4 days.",
    });
  }
}


      const markTime =
        new Date();

      const operations = normalizedAttendance.map((item) => {
        return {
          updateOne: {
            filter: {
              studentId: item.studentId,
              batchId: selectedBatch._id,
              date: dateRange.start,
            },

            update: {
              $set: {
                studentId: item.studentId,
                batchId: selectedBatch._id,
                batchTiming: selectedBatch.batchTiming || "",
                date: dateRange.start,
                status: item.status,
              },

              $setOnInsert: {
                markedBy: req.user._id,
                markedAt: markTime,
              },
            },

            upsert: true,
          },
        };
      });

      const result =
        await Attendance.bulkWrite(
          operations
        );

      const baseMarkedAt =
        existingAttendance.length > 0
          ? (
              existingAttendance[0]
                .markedAt ||
              existingAttendance[0]
                .createdAt
            )
          : markTime;

      const editableUntil =
        getEditableUntil(
          baseMarkedAt
        );

      return res.status(200).json({
        success: true,

        message:
          existingAttendance.length > 0
            ? "Attendance updated successfully"
            : "Attendance marked successfully",

        result: {
          matched:
            result.matchedCount || 0,

          modified:
            result.modifiedCount || 0,

          upserted:
            result.upsertedCount || 0,
        },

        markedAt:
          baseMarkedAt,

        editableUntil,
      });
    } catch (error) {
      console.error(
        "Mark Attendance Error:",
        error
      );

      return res.status(500).json({
        success: false,
        message:
          "Unable to save attendance",
      });
    }
  };

/* =====================================================
   STUDENT - GET OWN ATTENDANCE
===================================================== */

const getMyAttendance = async (req, res) => {
  try {
    const student = await User.findById(req.user._id)
      .select(
        "name email batchId batchTiming courseId teacherId"
      )
      .populate({
        path: "batchId",
        select:
          "name code batchTiming startTime endTime status classDays scheduleOverrides startDate",
      })
      .lean();

    if (!student) {
      return res.status(404).json({
        success: false,
        message: "Student not found",
      });
    }

   
const attendanceRecords = await Attendance.find({
  studentId: req.user._id,
})
  .populate({
    path: "batchId",
    select:
      "name code batchTiming startTime endTime classDays scheduleOverrides startDate",
  })
  .sort({
    date: -1,
    markedAt: -1,
    createdAt: -1,
    _id: -1,
  })
  .lean();

// Remove legacy duplicate records.

// Collect unique historical batches from attendance records.
const attendanceBatches = [
  ...new Map(
    attendanceRecords
      .filter((record) => record.batchId)
      .map((record) => [
        String(record.batchId._id),
        record.batchId,
      ])
  ).values(),
];

// Centralized attendance calculation.
const attendanceStats = calculateAttendance(
  attendanceRecords,
  attendanceBatches
);

// Use centralized valid records.
const validAttendanceRecords =
  attendanceStats.records;

const presentClasses = attendanceStats.present;

const absentClasses = attendanceStats.absent;

const leaveClasses = attendanceStats.leave;

const totalClasses = attendanceStats.total;

const attendancePercentage =
  attendanceStats.percentage;

    const assignedBatch = student.batchId
      ? {
          _id: student.batchId._id,

          name: student.batchId.name || "",

          code: student.batchId.code || "",

          batchTiming:
            student.batchId.batchTiming || "",

          startTime:
            student.batchId.startTime || "",

          endTime:
            student.batchId.endTime || "",

          displayTiming: formatBatchTiming(
            student.batchId
          ),

          status:
            student.batchId.status || "",

          classDays: student.batchId.classDays || [],

          scheduleOverrides: (student.batchId.scheduleOverrides || []).map((item) => ({
            date: getDateKey(item.date),
            status: item.status,
            reason: item.reason || "",
          })),
        }
      : null;

    const formattedAttendance =
      validAttendanceRecords.map((record) => ({
        ...record,

        batch: record.batchId
          ? {
              _id: record.batchId._id,

              name:
                record.batchId.name || "",

              code:
                record.batchId.code || "",

              batchTiming:
                record.batchId.batchTiming || "",

              displayTiming:
                formatBatchTiming(
                  record.batchId
                ),
            }
          : null,
      }));

    return res.status(200).json({
      success: true,

      student: {
        _id: student._id,

        name: student.name || "",

        email: student.email || "",

        batchTiming:
          student.batchTiming || "",

        courseId:
          student.courseId || null,

        teacherId:
          student.teacherId || null,
      },

      batch: assignedBatch,

      stats: {
        totalClasses,

        presentClasses,

        absentClasses,

        leaveClasses,

        attendancePercentage,

        requiredAttendance: 90,
      },

      attendance: formattedAttendance,
    });
  } catch (error) {
    console.error(
      "Get My Attendance Error:",
      error
    );

    return res.status(500).json({
      success: false,
      message:
        "Failed to fetch attendance",
    });
  }
};


/* =====================================================
   ADMIN / TEACHER - GET ATTENDANCE REPORT
   DATE RANGE + BATCH WISE
===================================================== */

const getAttendanceReport = async (req, res) => {
  try {
    const {
      batchId,
      batchTiming,
      startDate,
      endDate,
    } = req.query;

    if (!startDate || !endDate) {
      return res.status(400).json({
        success: false,
        message: "Start date and end date are required",
      });
    }

    const startRange = getDateRange(startDate);
    const endRange = getDateRange(endDate);

    if (!startRange || !endRange) {
      return res.status(400).json({
        success: false,
        message: "Invalid date format",
      });
    }

    const start = startRange.start;

    // Inclusive end of the selected Indian calendar date.
    const end = new Date(
      endRange.end.getTime() - 1
    );

    if (startRange.start > endRange.start) {
      return res.status(400).json({
        success: false,
        message: "Start date cannot be greater than end date",
      });
    }

    const batchValidation = await getValidBatch(
      batchId,
      batchTiming,
      false
    );

    if (!batchValidation.success) {
      return res.status(400).json({
        success: false,
        message: batchValidation.message,
      });
    }

    const batch = batchValidation.batch;

    const hasAccess = canManageBatchAttendance(
      batch,
      req.user
    );

    if (!hasAccess) {
      return res.status(403).json({
        success: false,
        message:
          "You are not authorized to view attendance for this batch",
      });
    }

    const students = await User.find({
      role: "STUDENT",
      batchId: batch._id,
      isActive: true,
    })
      .select("name email phone avatar")
      .sort({
        name: 1,
      })
      .lean();

    const attendanceRecords = await Attendance.find({
      batchId: batch._id,
      date: {
        $gte: start,
        $lte: end,
      },
    })
      .select("studentId status date markedAt")
      .sort({
        date: 1,
        markedAt: 1,
        _id: 1,
      })
      .lean();

    // Calculate scheduled class dates, including Admin overrides.
    const scheduledDateKeys = new Set();
    const cursor = new Date(start);

    while (cursor <= end) {
      if (isScheduledClassDate(batch, cursor)) {
        scheduledDateKeys.add(getDateKey(cursor));
      }

      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }

    // Keep records only from scheduled CLASS dates.
    const validAttendanceRecords = attendanceRecords.filter(
      (record) =>
        record.studentId &&
        record.date &&
        scheduledDateKeys.has(getDateKey(record.date))
    );

    const totalClasses = scheduledDateKeys.size;

    // Remove duplicate records.
    // Keep latest markedAt record for each student and date.
    const uniqueAttendanceMap = new Map();

    validAttendanceRecords.forEach((record) => {
      const studentId = record.studentId.toString();
      const dateKey = getDateKey(record.date);
      const uniqueKey = `${studentId}_${dateKey}`;

      const existingRecord = uniqueAttendanceMap.get(
        uniqueKey
      );

      if (!existingRecord) {
        uniqueAttendanceMap.set(uniqueKey, record);
        return;
      }

      const existingTime = new Date(
        existingRecord.markedAt || existingRecord.date
      ).getTime();

      const currentTime = new Date(
        record.markedAt || record.date
      ).getTime();

      if (currentTime >= existingTime) {
        uniqueAttendanceMap.set(uniqueKey, record);
      }
    });

    // Centralized attendance calculation for every student.
    const attendanceMap = new Map();

    for (const student of students) {
      const studentId = student._id.toString();

      const studentRecords = Array.from(
        uniqueAttendanceMap.values()
      )
        .filter(
          (record) =>
            record.studentId.toString() === studentId
        )
        .map((record) => ({
          ...record,
          batchId: batch._id,
        }));

      const stats = calculateAttendance(
        studentRecords,
        [batch]
      );

      attendanceMap.set(studentId, stats);
    }

    const studentReports = students.map((student) => {
      const stats = attendanceMap.get(
        student._id.toString()
      );

      return {
        student: {
          _id: student._id,
          name: student.name,
          email: student.email,
          phone: student.phone,
          avatar: student.avatar,
        },

        totalClasses,

        present: stats.present,
        absent: stats.absent,
        leave: stats.leave,
        percentage: stats.percentage,
      };
    });

    studentReports.sort((a, b) => {
      if (b.percentage !== a.percentage) {
        return b.percentage - a.percentage;
      }

      return (a.student.name || "").localeCompare(
        b.student.name || ""
      );
    });

    const totalStudents = studentReports.length;

    const students100 = studentReports.filter(
      (student) => student.percentage === 100
    ).length;

    const students90Plus = studentReports.filter(
      (student) => student.percentage >= 90
    ).length;

    const below90 = studentReports.filter(
      (student) => student.percentage < 90
    ).length;

    const totalPresent = studentReports.reduce(
      (sum, student) => sum + student.present,
      0
    );

    const totalEligibleAttendance = studentReports.reduce(
      (sum, student) =>
        sum +
        student.present +
        student.absent +
        student.leave,
      0
    );

    const batchAverageAttendance =
      totalEligibleAttendance > 0
        ? Math.round(
            (totalPresent / totalEligibleAttendance) * 100
          )
        : 0;

    return res.status(200).json({
      success: true,

      report: {
        batch: {
          _id: batch._id,
          name: batch.name || "",
          code: batch.code || "",
          batchTiming: batch.batchTiming || "",
          displayTiming: formatBatchTiming(batch),
        },

        dateRange: {
          startDate: start,
          endDate: end,
        },

        summary: {
          totalStudents,
          totalClasses,
          scheduledClassDates: Array.from(scheduledDateKeys),
          totalPresent,
          students100,
          students90Plus,
          below90,
          batchAverageAttendance,
        },

        students: studentReports,
      },
    });
  } catch (error) {
    console.error(
      "Get Attendance Report Error:",
      error
    );

    return res.status(500).json({
      success: false,
      message: "Unable to generate attendance report",
    });
  }
};


/* =====================================================
   ADMIN - EXPORT ATTENDANCE BY DATE RANGE
===================================================== */

const exportAttendance = async (req, res) => {
  try {
    const {
      startDate,
      endDate,
      batchId,
    } = req.query;

    if (!startDate || !endDate) {
      return res.status(400).json({
        success: false,
        message: "Start date and end date are required",
      });
    }

    const startRange = getDateRange(startDate);
    const endRange = getDateRange(endDate);

    if (!startRange || !endRange) {
      return res.status(400).json({
        success: false,
        message: "Invalid date format",
      });
    }

    if (startRange.start > endRange.start) {
      return res.status(400).json({
        success: false,
        message: "Start date cannot be greater than end date",
      });
    }

    const filter = {
      date: {
        $gte: startRange.start,
        $lt: endRange.end,
      },
    };

    if (batchId && batchId !== "All") {
      if (!mongoose.Types.ObjectId.isValid(batchId)) {
        return res.status(400).json({
          success: false,
          message: "Invalid batch ID",
        });
      }

      filter.batchId = batchId;
    }

    const records = await Attendance.find(filter)
      .populate("studentId", "name email")
      .populate(
        "batchId",
        "name code batchTiming startTime endTime classDays scheduleOverrides startDate"
      )
      .sort({
        date: 1,
      })
      .lean();

    // Exclude records belonging to OFF dates.
    const validExportRecords = records.filter(
      (record) =>
        record.studentId &&
        record.batchId &&
        record.date &&
        isScheduledClassDate(record.batchId, record.date)
    );

    // Remove legacy duplicate entries.
    // One record per student + batch + date.
    // Latest markedAt record is retained.
    const uniqueExportMap = new Map();

    validExportRecords.forEach((record) => {
      const studentId = record.studentId._id.toString();
      const currentBatchId = record.batchId._id.toString();
      const dateKey = getDateKey(record.date);

      const uniqueKey =
        `${studentId}_${currentBatchId}_${dateKey}`;

      const existingRecord = uniqueExportMap.get(
        uniqueKey
      );

      if (!existingRecord) {
        uniqueExportMap.set(uniqueKey, record);
        return;
      }

      const existingTime = new Date(
        existingRecord.markedAt || existingRecord.date
      ).getTime();

      const currentTime = new Date(
        record.markedAt || record.date
      ).getTime();

      if (currentTime >= existingTime) {
        uniqueExportMap.set(uniqueKey, record);
      }
    });

    const exportRecords = Array.from(
      uniqueExportMap.values()
    ).map((record) => ({
      studentName: record.studentId?.name || "",
      email: record.studentId?.email || "",
      batchName: record.batchId?.name || "",
      batchTiming: record.batchId?.batchTiming || "",
      date: record.date,
      status: record.status,
    }));

    return res.status(200).json({
      success: true,
      totalRecords: exportRecords.length,
      records: exportRecords,
    });
  } catch (error) {
    console.error(
      "Export Attendance Error:",
      error
    );

    return res.status(500).json({
      success: false,
      message: "Unable to export attendance",
    });
  }
};


/* =====================================================
   ADMIN - UPDATE INDIVIDUAL ATTENDANCE
===================================================== */


/* =====================================================
   ADMIN - UPDATE INDIVIDUAL ATTENDANCE

   SECURITY:
   1. Admin only
   2. Student must exist
   3. Batch must exist
   4. Attendance references must be valid
   5. OFF dates cannot be edited
   6. Student ID and Batch ID cannot be changed
   7. Original markedBy and markedAt preserved
===================================================== */

const updateSingleAttendance = async (req, res) => {
  try {
    const {
      id,
    } = req.params;

    const {
      status,
    } = req.body;

    // 1. ADMIN ONLY - Controller-level protection
    if (req.user?.role !== "ADMIN") {
      return res.status(403).json({
        success: false,
        message: "Only admin can update individual attendance.",
      });
    }

    // 2. Validate attendance ID
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid attendance record ID.",
      });
    }

    // 3. Validate attendance status
    const normalizedStatus = String(status || "")
      .trim()
      .toUpperCase();

    if (
      !["PRESENT", "ABSENT", "LEAVE"].includes(
        normalizedStatus
      )
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid attendance status.",
      });
    }

    // 4. Find existing attendance
    const record = await Attendance.findById(id);

    if (!record) {
      return res.status(404).json({
        success: false,
        message: "Attendance record not found.",
      });
    }

    // 5. Validate referenced IDs
    if (
      !record.studentId ||
      !record.batchId ||
      !mongoose.Types.ObjectId.isValid(record.studentId) ||
      !mongoose.Types.ObjectId.isValid(record.batchId)
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Attendance record has invalid student or batch reference.",
      });
    }

    // 6. Verify student exists
    const student = await User.findOne({
      _id: record.studentId,
      role: "STUDENT",
    })
      .select("_id name batchId isActive")
      .lean();

    if (!student) {
      return res.status(404).json({
        success: false,
        message: "Associated student not found.",
      });
    }

    // 7. Verify associated batch exists
    const batch = await Batch.findById(
      record.batchId
    ).lean();

    if (!batch) {
      return res.status(404).json({
        success: false,
        message: "Associated batch not found.",
      });
    }

    // 8. Validate attendance date
    if (
      !record.date ||
      Number.isNaN(new Date(record.date).getTime())
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid attendance date.",
      });
    }

    // 9. Prevent editing attendance on OFF dates
    const dayType = getAttendanceDayType(
      batch,
      record.date
    );

    if (dayType !== "CLASS") {
      return res.status(409).json({
        success: false,
        code: "ATTENDANCE_OFF_DAY",
        message:
          "Attendance cannot be edited because this batch is OFF on the selected date.",
      });
    }

    // 10. Update ONLY attendance status.
    // Never modify studentId, batchId, date,
    // markedBy or markedAt.

    const updatedRecord = await Attendance.findOneAndUpdate(
      {
        _id: record._id,
        studentId: record.studentId,
        batchId: record.batchId,
        date: record.date,
      },
      {
        $set: {
          status: normalizedStatus,
        },
      },
      {
        new: true,
        runValidators: true,
      }
    )
      .select(
        "_id studentId batchId date status markedBy markedAt createdAt"
      )
      .lean();

    if (!updatedRecord) {
      return res.status(409).json({
        success: false,
        message:
          "Attendance record changed or could not be updated. Please refresh and try again.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Attendance updated successfully.",

      record: {
        _id: updatedRecord._id,
        studentId: updatedRecord.studentId,
        batchId: updatedRecord.batchId,
        date: updatedRecord.date,
        status: updatedRecord.status,
        markedBy: updatedRecord.markedBy,
        markedAt: updatedRecord.markedAt,
      },
    });
  } catch (error) {
    console.error(
      "Update Single Attendance Error:",
      error
    );

    return res.status(500).json({
      success: false,
      message: "Unable to update attendance.",
    });
  }
};


/* =====================================================
   EXPORTS
===================================================== */

module.exports = {
  getAttendance,
  updateAttendanceSchedule,
  getAttendanceStats,
  getMyBatches,
  getStudentsForAttendance,
  markAttendance,
  getMyAttendance,
  getAttendanceReport,
  exportAttendance,
  updateSingleAttendance,
};
