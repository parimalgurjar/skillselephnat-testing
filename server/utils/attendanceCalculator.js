
const {
  getDateKey,
  getAttendanceDayType,
} = require("./attendanceSchedule");

/**
 * Convert a value to a consistent ID string.
 */
const getId = (value) => {
  if (!value) return "";

  if (typeof value === "object" && value._id) {
    return String(value._id);
  }

  return String(value);
};

/**
 * Create a batch lookup map.
 *
 * Accepts either:
 * - Array of batch documents
 * - Map keyed by batch ID
 */
const createBatchMap = (batches = []) => {
  if (batches instanceof Map) {
    return batches;
  }

  return new Map(
    batches
      .filter(Boolean)
      .map((batch) => [String(batch._id), batch])
  );
};

/**
 * Remove duplicates and exclude OFF dates.
 *
 * Duplicate key:
 * studentId + batchId + date
 *
 * When duplicates exist, retain the latest markedAt.
 */
const getValidAttendanceRecords = (
  records = [],
  batches = []
) => {
  const batchMap = createBatchMap(batches);
  const uniqueRecords = new Map();

  records.forEach((record) => {
    if (!record) return;

    const studentId = getId(record.studentId);
    const batchId = getId(record.batchId);
    const dateKey = getDateKey(record.date);

    if (!studentId || !batchId || !dateKey) {
      return;
    }

    const status = String(record.status || "").toUpperCase();

    if (!["PRESENT", "ABSENT", "LEAVE"].includes(status)) {
      return;
    }

    const batch = batchMap.get(batchId);

    // Exclude dates explicitly determined as OFF.
    // If a historical batch document is unavailable,
    // retain the record rather than silently losing history.
    if (
      batch &&
      getAttendanceDayType(batch, dateKey) !== "CLASS"
    ) {
      return;
    }

    const uniqueKey = `${studentId}_${batchId}_${dateKey}`;

    const existing = uniqueRecords.get(uniqueKey);

    if (!existing) {
      uniqueRecords.set(uniqueKey, record);
      return;
    }

    const existingTime = new Date(
      existing.markedAt || existing.updatedAt || existing.createdAt || 0
    ).getTime();

    const currentTime = new Date(
      record.markedAt || record.updatedAt || record.createdAt || 0
    ).getTime();

    if (currentTime > existingTime) {
      uniqueRecords.set(uniqueKey, record);
    }
  });

  return Array.from(uniqueRecords.values());
};

/**
 * Calculate attendance using the portal's fixed rules:
 *
 * PRESENT = attended
 * ABSENT = missed
 * LEAVE = missed
 * OFF = excluded
 * Duplicate records = counted once
 * Manual CLASS override = included
 */
const calculateAttendance = (
  records = [],
  batches = []
) => {
  const validRecords = getValidAttendanceRecords(
    records,
    batches
  );

  const present = validRecords.filter(
    (record) => record.status === "PRESENT"
  ).length;

  const absent = validRecords.filter(
    (record) => record.status === "ABSENT"
  ).length;

  const leave = validRecords.filter(
    (record) => record.status === "LEAVE"
  ).length;

  const total = present + absent + leave;

  const percentage =
    total > 0
      ? Math.round((present / total) * 100)
      : 0;

  return {
    records: validRecords,
    present,
    absent,
    leave,
    total,
    percentage,
  };
};

module.exports = {
  createBatchMap,
  getValidAttendanceRecords,
  calculateAttendance,
};
