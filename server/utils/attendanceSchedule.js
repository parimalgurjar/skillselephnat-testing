
const DAY_NAMES = [
  "SUNDAY",
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
];

/* =============================================
   FORMAT DATE AS YYYY-MM-DD
============================================= */


const getDateKey = (value) => {
  if (!value) return "";

  // Validate YYYY-MM-DD date strings directly.
  if (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(value)
  ) {
    const [year, month, day] = value
      .split("-")
      .map(Number);

    const checkDate = new Date(
      Date.UTC(year, month - 1, day)
    );

    if (
      checkDate.getUTCFullYear() !== year ||
      checkDate.getUTCMonth() !== month - 1 ||
      checkDate.getUTCDate() !== day
    ) {
      return "";
    }

    return value;
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "";
  }

  // Always extract date using Indian timezone.
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  const values = {};

  parts.forEach((part) => {
    if (part.type !== "literal") {
      values[part.type] = part.value;
    }
  });

  return `${values.year}-${values.month}-${values.day}`;
};


/* =============================================
   GET DATE DAY NAME
============================================= */

const getDayName = (value) => {
  const dateKey = getDateKey(value);

  if (!dateKey) return null;

  const [year, month, day] = dateKey.split("-").map(Number);

  const date = new Date(year, month - 1, day);

  return DAY_NAMES[date.getDay()];
};

/* =============================================
   GET DATE OVERRIDE
============================================= */

const getDateOverride = (batch, date) => {
  if (!batch || !date) return null;

  const dateKey = getDateKey(date);

  return (batch.scheduleOverrides || []).find(
    (item) => getDateKey(item.date) === dateKey
  ) || null;
};

/* =============================================
   GET ATTENDANCE DAY TYPE

   ADMIN OVERRIDE HAS HIGHEST PRIORITY

   SATURDAY = OFF BY DEFAULT
   SUNDAY = OFF BY DEFAULT
   MONDAY-FRIDAY = BATCH CLASS DAYS
============================================= */

const getAttendanceDayType = (batch, date) => {
  if (!batch || !date) return "OFF";

  const dateKey = getDateKey(date);

  if (!dateKey) return "OFF";

  // 1. Find weekday.
  const dayName = getDayName(date);

  if (!dayName) return "OFF";

  // 2. Sunday is ALWAYS OFF.
  // No admin override can make Sunday a CLASS.
  if (dayName === "SUNDAY") {
    return "OFF";
  }

  // 3. Admin date-wise override.
  const override = getDateOverride(batch, date);

  if (override) {
    return override.status;
  }

  // 4. Saturday is OFF by default.
  // Only manually selected CLASS dates can be CLASS.
  if (dayName === "SATURDAY") {
    return "OFF";
  }

  // 5. Regular batch schedule.
  const classDays = (batch.classDays || []).map(
    (day) => String(day).trim().toUpperCase()
  );

  return classDays.includes(dayName)
    ? "CLASS"
    : "OFF";
};

/* =============================================
   CHECK CLASS DATE
============================================= */

const isScheduledClassDate = (batch, date) => {
  return getAttendanceDayType(batch, date) === "CLASS";
};

module.exports = {
  getDateKey,
  getDayName,
  getDateOverride,
  getAttendanceDayType,
  isScheduledClassDate,
};
