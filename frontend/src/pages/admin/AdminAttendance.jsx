
import { useEffect, useState, useCallback } from "react";

import {
  CalendarDays,
  Users,
  UserCheck,
  UserX,
  Search,
  Download,
  Clock,
  Check,
  CheckCircle2,
  XCircle,
  Save,
  X,
} from "lucide-react";

import {
  formatSingleTime,
  formatBatchTimingString,
  getBatchLabel as getCommonBatchLabel,
} from "../../utils/batchUtils";

import api from "../../services/api";
import AlertModal from "../../components/common/AlertModal";
import ProfileAvatar from "../../components/common/ProfileAvatar";
import CustomDropdown from "../../components/common/CustomDropdown";

import {
  exportAttendanceReport,
  updateAttendanceSchedule,
} from "../../services/attendanceApi";

import "./AdminAttendance.css";

/* =========================
   DROPDOWN OPTIONS
========================= */

const STATUS_OPTIONS = [
  { label: "All Status", value: "ALL" },
  { label: "Present", value: "PRESENT" },
  { label: "Absent", value: "ABSENT" },
  { label: "Leave", value: "LEAVE" },
];

const ATTENDANCE_OPTIONS = [
  { label: "Present", value: "PRESENT" },
  { label: "Absent", value: "ABSENT" },
  { label: "Leave", value: "LEAVE" },
];

const SCHEDULE_OPTIONS = [
  { label: "CLASS", value: "CLASS" },
  { label: "OFF", value: "OFF" },
];

/* =========================
   TODAY DATE
========================= */

const getTodayDate = () => {
  const today = new Date();

  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, "0");
  const day = String(today.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
};

/* =========================
   GET DAY NAME
   LOCAL TIMEZONE SAFE
========================= */

const getDayName = (dateString) => {
  if (!dateString) return "";

  const [year, month, day] = dateString.split("-").map(Number);

  if (!year || !month || !day) return "";

  const date = new Date(year, month - 1, day);

  if (Number.isNaN(date.getTime())) return "";

  return [
    "SUNDAY",
    "MONDAY",
    "TUESDAY",
    "WEDNESDAY",
    "THURSDAY",
    "FRIDAY",
    "SATURDAY",
  ][date.getDay()];
};

/* =========================
   GET CURRENT SCHEDULE

   PRIORITY:
   1. Manual override
   2. Saturday / Sunday OFF
   3. Batch weekly schedule
========================= */

const getCurrentSchedule = (batch, date) => {
  if (!batch) return "SELECT_BATCH";

  if (!date) return "OFF";

  const override = (batch.scheduleOverrides || []).find((item) => {
    const overrideDate =
      typeof item.date === "string"
        ? item.date.slice(0, 10)
        : "";

    return overrideDate === date;
  });

  if (override && ["CLASS", "OFF"].includes(override.status)) {
    return override.status;
  }

  const dayName = getDayName(date);

  if (!dayName) return "OFF";

  if (dayName === "SATURDAY" || dayName === "SUNDAY") {
    return "OFF";
  }

  const classDays = Array.isArray(batch.classDays)
    ? batch.classDays.map((day) =>
        String(day).trim().toUpperCase()
      )
    : [];

  return classDays.includes(dayName) ? "CLASS" : "OFF";
};

/* =========================
   FORMAT DATE
========================= */

const formatDate = (date) => {
  if (!date) return "-";

  const [year, month, day] = date.split("-").map(Number);

  if (!year || !month || !day) return "-";

  return new Date(year, month - 1, day).toLocaleDateString(
    "en-IN",
    {
      day: "2-digit",
      month: "short",
      year: "numeric",
    }
  );
};

/* =========================
   RESPONSE ARRAY
========================= */

const getResponseArray = (response, keys) => {
  for (const key of keys) {
    const value = response?.data?.[key];

    if (Array.isArray(value)) return value;
  }

  return [];
};

/* =========================
   STUDENT DETAILS
========================= */

const getStudentFromRecord = (record) => {
  if (record?.studentId && typeof record.studentId === "object") {
    return record.studentId;
  }

  if (record?.student && typeof record.student === "object") {
    return record.student;
  }

  return {};
};

/* =========================
   BATCH DETAILS
========================= */

const getBatchFromRecord = (record) => {
  if (record?.batchId && typeof record.batchId === "object") {
    return record.batchId;
  }

  if (record?.batch && typeof record.batch === "object") {
    return record.batch;
  }

  return {};
};

/* =====================================================
   MAIN COMPONENT
===================================================== */

const AdminAttendance = () => {
  /* =========================
     STATES
  ========================= */

  const [selectedBatchId, setSelectedBatchId] = useState("All");
  const [selectedDate, setSelectedDate] = useState(getTodayDate());

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");

  const [batches, setBatches] = useState([]);
  const [attendanceRecords, setAttendanceRecords] = useState([]);

  const [stats, setStats] = useState({
    totalStudents: 0,
    presentToday: 0,
    absentToday: 0,
    leaveToday: 0,
    averageAttendance: 0,
  });

  const [loading, setLoading] = useState(true);
  const [batchesLoading, setBatchesLoading] = useState(true);
  const [error, setError] = useState("");

  const [refreshKey, setRefreshKey] = useState(0);
  const [savingRecordId, setSavingRecordId] = useState(null);
  const [openStatusMenuId, setOpenStatusMenuId] = useState(null);

  /* SCHEDULE */

  const [scheduleStatus, setScheduleStatus] = useState("OFF");
  const [scheduleReason, setScheduleReason] = useState("");
  const [scheduleSaving, setScheduleSaving] = useState(false);

  /* BULK ATTENDANCE */

  const [attendanceFormOpen, setAttendanceFormOpen] = useState(false);
  const [attendanceStudents, setAttendanceStudents] = useState([]);
  const [attendanceLoading, setAttendanceLoading] = useState(false);
  const [attendanceSaving, setAttendanceSaving] = useState(false);
  const [attendanceFormError, setAttendanceFormError] = useState("");

  /* EXPORT */

  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportStartDate, setExportStartDate] = useState(getTodayDate());
  const [exportEndDate, setExportEndDate] = useState(getTodayDate());
  const [exportBatchId, setExportBatchId] = useState("All");
  const [exportLoading, setExportLoading] = useState(false);

  /* ALERT */

  const [alert, setAlert] = useState({
    isOpen: false,
    type: "info",
    title: "",
    message: "",
  });

  /* =========================
     DERIVED VALUES
  ========================= */

  const selectedBatch = batches.find(
    (batch) => String(batch._id) === String(selectedBatchId)
  );

  const currentSchedule = getCurrentSchedule(
    selectedBatch,
    selectedDate
  );

  const currentOverride = (
    selectedBatch?.scheduleOverrides || []
  ).find((item) => {
    const overrideDate =
      typeof item.date === "string"
        ? item.date.slice(0, 10)
        : "";

    return overrideDate === selectedDate;
  });

  const isSpecificBatchSelected =
    selectedBatchId !== "All" && Boolean(selectedBatch);

  const canMarkAttendance =
    isSpecificBatchSelected && currentSchedule === "CLASS";

  const batchOptions = [
    { label: "All Batches", value: "All" },
    ...batches.map((batch) => ({
      label: getCommonBatchLabel(batch),
      value: String(batch._id),
    })),
  ];

  const exportBatchOptions = batchOptions;

  /* =========================
     HELPERS
  ========================= */

  const formatBatchTiming = (batch) => {
    if (!batch) return "";

    if (batch.displayTiming) {
      return formatBatchTimingString(batch.displayTiming);
    }

    if (batch.batchTiming) {
      return formatBatchTimingString(batch.batchTiming);
    }

    if (batch.startTime && batch.endTime) {
      return `${formatSingleTime(batch.startTime)} - ${formatSingleTime(
        batch.endTime
      )}`;
    }

    return "";
  };

  const getBatchLabel = (batch) => {
    if (!batch) return "Unnamed Batch";

    return getCommonBatchLabel(batch);
  };

  const showAlert = (type, title, message) => {
    setAlert({
      isOpen: true,
      type,
      title,
      message,
    });
  };

  const getStatusClass = (status) => {
    switch (String(status || "").toUpperCase()) {
      case "PRESENT":
        return "present";

      case "ABSENT":
        return "absent";

      case "LEAVE":
        return "leave";

      default:
        return "pending";
    }
  };

  /* =========================
     CLICKABLE STAT CARDS

     ALL = All records
     PRESENT = Present records
     ABSENT = Absent records
     LEAVE = Leave records
  ========================= */

  const handleStatCardClick = (filter) => {
    setStatusFilter(filter);
    setOpenStatusMenuId(null);

    requestAnimationFrame(() => {
      document
        .getElementById("attendance-table-section")
        ?.scrollIntoView({
          behavior: "smooth",
          block: "start",
        });
    });
  };

  /* =========================
     LOAD BATCHES
  ========================= */

  const loadBatches = useCallback(async () => {
    try {
      setBatchesLoading(true);

      const response = await api.get("/attendance/my-batches");

      const batchList = getResponseArray(response, [
        "batches",
        "data",
      ]);

      setBatches(batchList);
      setError("");
    } catch (err) {
      console.error("Load Batches Error:", err);

      setError(
        err.response?.data?.message ||
          "Unable to load batches."
      );
    } finally {
      setBatchesLoading(false);
    }
  }, []);

  /* =========================
     LOAD ATTENDANCE
  ========================= */

  const loadAttendance = useCallback(async () => {
    try {
      setLoading(true);
      setError("");

      const params = {
        date: selectedDate,
        search: search.trim(),
        status: statusFilter,
      };

      if (selectedBatchId !== "All") {
        params.batchId = selectedBatchId;
      }

      const response = await api.get("/attendance", {
        params,
      });

      const records = getResponseArray(response, [
        "records",
        "attendance",
        "data",
      ]);

      setAttendanceRecords(records);

      if (response.data?.stats) {
        setStats((previous) => ({
          ...previous,
          ...response.data.stats,
        }));
      }
    } catch (err) {
      console.error(
        "Load Attendance Error:",
        err.response?.data || err
      );

      setAttendanceRecords([]);

      setError(
        err.response?.data?.message ||
          "Unable to load attendance records. Check the attendance API."
      );
    } finally {
      setLoading(false);
    }
  }, [
    selectedBatchId,
    selectedDate,
    search,
    statusFilter,
  ]);

  /* =========================
     LOAD ATTENDANCE STATS
  ========================= */

  const loadStats = useCallback(async () => {
    try {
      const params = {
        date: selectedDate,
      };

      if (selectedBatchId !== "All") {
        params.batchId = selectedBatchId;
      }

      const response = await api.get("/attendance/stats", {
        params,
      });

      const incomingStats =
        response.data?.stats || response.data;

      if (incomingStats && typeof incomingStats === "object") {
        setStats((previous) => ({
          ...previous,
          ...incomingStats,
        }));
      }
    } catch (err) {
      console.error(
        "Load Attendance Stats Error:",
        err.response?.data || err
      );
    }
  }, [selectedBatchId, selectedDate]);

  /* =========================
     INITIAL LOAD
  ========================= */

  useEffect(() => {
    loadBatches();
  }, [loadBatches]);

  /* =========================
     ATTENDANCE REFRESH
  ========================= */

  useEffect(() => {
    loadAttendance();
    loadStats();
  }, [
    loadAttendance,
    loadStats,
    refreshKey,
  ]);

  /* =========================
     SYNC SCHEDULE
  ========================= */

  useEffect(() => {
    if (!selectedBatch) {
      setScheduleStatus("OFF");
      setScheduleReason("");
      return;
    }

    setScheduleStatus(currentSchedule);
    setScheduleReason(currentOverride?.reason || "");
  }, [
    selectedBatch,
    selectedDate,
    currentSchedule,
    currentOverride,
  ]);

  /* =========================
     CHANGE BATCH
  ========================= */

  const handleBatchChange = (batchId) => {
    setSelectedBatchId(batchId);
    setStatusFilter("ALL");
    setOpenStatusMenuId(null);
  };

  /* =========================
     LOAD STUDENTS FOR ATTENDANCE
  ========================= */

  const loadAttendanceStudents = async () => {
    if (!isSpecificBatchSelected) {
      showAlert(
        "warning",
        "Select a Batch",
        "Please select a specific batch before marking attendance."
      );
      return;
    }

    if (currentSchedule !== "CLASS") {
      showAlert(
        "warning",
        "OFF Day",
        "Attendance cannot be marked on an OFF day. Change the schedule to CLASS first if a class is being conducted."
      );
      return;
    }

    try {
      setAttendanceLoading(true);
      setAttendanceFormError("");
      setAttendanceStudents([]);
      setAttendanceFormOpen(true);

      const response = await api.get("/attendance/my-students", {
        params: {
          batchId: selectedBatchId,
          date: selectedDate,
        },
      });

      const students = getResponseArray(response, [
        "students",
        "data",
      ]);

      setAttendanceStudents(
        students.map((student) => ({
          ...student,
          attendanceStatus:
            student.attendanceStatus ||
            student.status ||
            "PRESENT",
        }))
      );
    } catch (err) {
      console.error(
        "Load Attendance Students Error:",
        err.response?.data || err
      );

      setAttendanceFormError(
        err.response?.data?.message ||
          "Unable to load students for attendance."
      );
    } finally {
      setAttendanceLoading(false);
    }
  };

  /* =========================
     SAVE SCHEDULE OVERRIDE
  ========================= */

  const saveScheduleOverride = async () => {
    if (!isSpecificBatchSelected) {
      showAlert(
        "warning",
        "Select Batch",
        "Please select a specific batch before changing its schedule."
      );
      return;
    }

    if (!["CLASS", "OFF"].includes(scheduleStatus)) {
      showAlert(
        "warning",
        "Invalid Schedule",
        "Please select CLASS or OFF."
      );
      return;
    }

    try {
      setScheduleSaving(true);

      await updateAttendanceSchedule({
        batchId: selectedBatchId,
        date: selectedDate,
        status: scheduleStatus,
        reason: scheduleReason.trim(),
      });

      await loadBatches();

      setRefreshKey((previous) => previous + 1);

      showAlert(
        "success",
        "Schedule Updated",
        scheduleStatus === "CLASS"
          ? "This date has been marked as a CLASS day for the selected batch."
          : "This date has been marked as OFF for the selected batch."
      );
    } catch (err) {
      console.error(
        "Save Schedule Override Error:",
        err.response?.data || err
      );

      showAlert(
        "error",
        "Schedule Update Failed",
        err.response?.data?.message ||
          "Unable to update the batch schedule."
      );
    } finally {
      setScheduleSaving(false);
    }
  };

  /* =========================
     RESET SCHEDULE
  ========================= */

  const resetScheduleOverride = async () => {
    if (!isSpecificBatchSelected) {
      showAlert(
        "warning",
        "Select Batch",
        "Please select a specific batch first."
      );
      return;
    }

    if (!currentOverride) {
      showAlert(
        "info",
        "No Manual Override",
        "This date is already following the normal weekly schedule."
      );
      return;
    }

    try {
      setScheduleSaving(true);

      await updateAttendanceSchedule({
        batchId: selectedBatchId,
        date: selectedDate,
        status: "RESET",
        reason: "",
      });

      await loadBatches();

      setRefreshKey((previous) => previous + 1);

      showAlert(
        "success",
        "Schedule Reset",
        "The selected date has been restored to its normal weekly schedule."
      );
    } catch (err) {
      console.error(
        "Reset Schedule Error:",
        err.response?.data || err
      );

      showAlert(
        "error",
        "Reset Failed",
        err.response?.data?.message ||
          "Unable to reset the schedule."
      );
    } finally {
      setScheduleSaving(false);
    }
  };

  /* =========================
     UPDATE SINGLE ATTENDANCE
  ========================= */

  const updateStudentAttendance = async (record, status) => {
    if (!record?._id) return;

    if (!canMarkAttendance) {
      showAlert(
        "warning",
        "Attendance Disabled",
        "Attendance can only be edited on a CLASS day."
      );
      return;
    }

    try {
      setSavingRecordId(record._id);

      await api.put(`/attendance/${record._id}`, {
        status,
      });

      setAttendanceRecords((previous) =>
        previous.map((item) =>
          String(item._id) === String(record._id)
            ? { ...item, status }
            : item
        )
      );

      setOpenStatusMenuId(null);

      setRefreshKey((previous) => previous + 1);
    } catch (err) {
      console.error(
        "Update Attendance Error:",
        err.response?.data || err
      );

      showAlert(
        "error",
        "Update Failed",
        err.response?.data?.message ||
          "Unable to update attendance."
      );
    } finally {
      setSavingRecordId(null);
    }
  };

  /* =========================
     BULK STUDENT STATUS
  ========================= */

  const updateBulkStudentStatus = (studentId, status) => {
    setAttendanceStudents((previous) =>
      previous.map((student) =>
        String(student._id) === String(studentId)
          ? {
              ...student,
              attendanceStatus: status,
            }
          : student
      )
    );
  };

  /* =========================
     SAVE BULK ATTENDANCE
  ========================= */

  const saveBulkAttendance = async () => {
    if (!isSpecificBatchSelected) {
      setAttendanceFormError("Please select a specific batch.");
      return;
    }

    if (currentSchedule !== "CLASS") {
      setAttendanceFormError(
        "Attendance cannot be marked because this date is OFF."
      );
      return;
    }

    if (!attendanceStudents.length) {
      setAttendanceFormError("No students available to mark.");
      return;
    }

    try {
      setAttendanceSaving(true);
      setAttendanceFormError("");

      const records = attendanceStudents.map((student) => ({
        studentId: student._id,
        status: student.attendanceStatus,
      }));

      await api.post("/attendance/mark", {
        batchId: selectedBatchId,
        date: selectedDate,
        attendance: records,
      });

      setAttendanceFormOpen(false);
      setRefreshKey((previous) => previous + 1);

      showAlert(
        "success",
        "Attendance Saved",
        "Attendance has been saved successfully."
      );
    } catch (err) {
      console.error(
        "Save Bulk Attendance Error:",
        err.response?.data || err
      );

      setAttendanceFormError(
        err.response?.data?.message ||
          "Unable to save attendance."
      );
    } finally {
      setAttendanceSaving(false);
    }
  };

  /* =========================
     EXPORT ATTENDANCE
  ========================= */

  const handleExportAttendance = async () => {
    if (!exportStartDate || !exportEndDate) {
      showAlert(
        "warning",
        "Select Dates",
        "Please select both start and end dates."
      );
      return;
    }

    const start = new Date(`${exportStartDate}T00:00:00`);
    const end = new Date(`${exportEndDate}T00:00:00`);

    if (start > end) {
      showAlert(
        "warning",
        "Invalid Date Range",
        "Start date cannot be after end date."
      );
      return;
    }

    try {
      setExportLoading(true);

      const response = await exportAttendanceReport({
        batchId: exportBatchId,
        startDate: exportStartDate,
        endDate: exportEndDate,
      });

     
const records = Array.isArray(response?.records)
  ? response.records
  : Array.isArray(response?.data?.records)
  ? response.data.records
  : [];


      if (!records.length) {
        showAlert(
          "info",
          "No Records",
          "No attendance records found for this date range."
        );
        return;
      }

      const headers = [
        "Student Name",
        "Student ID",
        "Batch",
        "Date",
        "Status",
      ];

      
const rows = records.map((record) => {
  const student = getStudentFromRecord(record);
  const batch = getBatchFromRecord(record);

  return [
    student.name || record.studentName || "",
    student.studentId || record.studentCode || "",
    record.batchName ||
      record.batchTiming ||
      getBatchLabel(batch),
    record.date
      ? formatDate(String(record.date).slice(0, 10))
      : "",
    record.status || "",
  ];
});


      const csv = [headers, ...rows]
        .map((row) =>
          row
            .map((value) => {
              const safeValue = String(value ?? "").replace(/"/g, '""');
              return `"${safeValue}"`;
            })
            .join(",")
        )
        .join("\n");

      const blob = new Blob(
        ["\uFEFF" + csv],
        { type: "text/csv;charset=utf-8;" }
      );

      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");

      link.href = url;
      link.download = `attendance-${exportStartDate}-to-${exportEndDate}.csv`;

      document.body.appendChild(link);
      link.click();
      link.remove();

      URL.revokeObjectURL(url);

      setExportModalOpen(false);
    } catch (err) {
      console.error(
        "Export Attendance Error:",
        err.response?.data || err
      );

      showAlert(
        "error",
        "Export Failed",
        err.response?.data?.message ||
          "Unable to export attendance report."
      );
    } finally {
      setExportLoading(false);
    }
  };

  /* =========================
     FILTER RECORDS
  ========================= */

  const filteredRecords = attendanceRecords.filter((record) => {
    const student = getStudentFromRecord(record);

    const studentName = String(
      student.name || record.studentName || ""
    ).toLowerCase();

    const studentCode = String(
      student.studentId || record.studentCode || ""
    ).toLowerCase();

    const searchValue = search.trim().toLowerCase();

    const matchesSearch =
      !searchValue ||
      studentName.includes(searchValue) ||
      studentCode.includes(searchValue);

    const matchesStatus =
      statusFilter === "ALL" ||
      String(record.status || "").toUpperCase() === statusFilter;

    return matchesSearch && matchesStatus;
  });

  /* =========================
     ALERT
  ========================= */

  const closeAlert = () => {
    setAlert((previous) => ({
      ...previous,
      isOpen: false,
    }));
  };

  /* =====================================================
     RENDER
  ===================================================== */

  return (
    <div className="admin-attendance-page">

      {/* PAGE HEADER */}

      <div className="attendance-page-header">
        <div>
          <h1>Attendance Management</h1>
          <p>
            Manage student attendance and batch-wise class schedules.
          </p>
        </div>

        <div className="attendance-header-actions">
          <button
            type="button"
            className="attendance-export-btn"
            onClick={() => {
              setExportBatchId(selectedBatchId);
              setExportStartDate(selectedDate);
              setExportEndDate(selectedDate);
              setExportModalOpen(true);
            }}
          >
            <Download size={17} />
            Export Report
          </button>
        </div>
      </div>

      {/* =====================================
          CLICKABLE STATISTICS CARDS
      ===================================== */}

      <div className="attendance-stats-grid">

        {/* TOTAL STUDENTS */}

        <button
          type="button"
          className={`attendance-stat-card ${
            statusFilter === "ALL" ? "active" : ""
          }`}
          onClick={() => handleStatCardClick("ALL")}
          aria-pressed={statusFilter === "ALL"}
          title="Show all attendance records"
        >
          <div className="attendance-stat-icon blue">
            <Users size={22} />
          </div>

          <div>
            <span>Total Students</span>
            <h2>{stats.totalStudents || 0}</h2>
          </div>
        </button>

        {/* PRESENT */}

        <button
          type="button"
          className={`attendance-stat-card ${
            statusFilter === "PRESENT" ? "active" : ""
          }`}
          onClick={() => handleStatCardClick("PRESENT")}
          aria-pressed={statusFilter === "PRESENT"}
          title="Show present students"
        >
          <div className="attendance-stat-icon green">
            <UserCheck size={22} />
          </div>

          <div>
            <span>Present</span>
            <h2>{stats.presentToday || 0}</h2>
          </div>
        </button>

        {/* ABSENT */}

        <button
          type="button"
          className={`attendance-stat-card ${
            statusFilter === "ABSENT" ? "active" : ""
          }`}
          onClick={() => handleStatCardClick("ABSENT")}
          aria-pressed={statusFilter === "ABSENT"}
          title="Show absent students"
        >
          <div className="attendance-stat-icon red">
            <UserX size={22} />
          </div>

          <div>
            <span>Absent</span>
            <h2>{stats.absentToday || 0}</h2>
          </div>
        </button>

        {/* LEAVE */}

        <button
          type="button"
          className={`attendance-stat-card ${
            statusFilter === "LEAVE" ? "active" : ""
          }`}
          onClick={() => handleStatCardClick("LEAVE")}
          aria-pressed={statusFilter === "LEAVE"}
          title="Show students on leave"
        >
          <div className="attendance-stat-icon orange">
            <CalendarDays size={22} />
          </div>

          <div>
            <span>Leave</span>
            <h2>{stats.leaveToday || 0}</h2>
          </div>
        </button>

        {/* AVERAGE ATTENDANCE */}

        <button
          type="button"
          className="attendance-stat-card"
          onClick={() => handleStatCardClick("ALL")}
          title="Show all attendance records"
        >
          <div className="attendance-stat-icon purple">
            <CheckCircle2 size={22} />
          </div>

          <div>
            <span>Average Attendance</span>
            <h2>{stats.averageAttendance || 0}%</h2>
          </div>
        </button>

      </div>

      {/* FILTERS */}

      <div className="attendance-filter-card">
        <div className="attendance-filter-row">

          <div className="attendance-filter-group">
            <label>Batch</label>

            <CustomDropdown
              className="attendance-common-dropdown"
              value={selectedBatchId}
              options={batchOptions}
              onChange={handleBatchChange}
              placeholder={
                batchesLoading ? "Loading batches..." : "Select Batch"
              }
              disabled={batchesLoading}
            />
          </div>

          <div className="attendance-filter-group">
            <label>Select Date</label>

            <input
              type="date"
              value={selectedDate}
              onChange={(event) => {
                setSelectedDate(event.target.value);
                setStatusFilter("ALL");
              }}
            />
          </div>

          <div className="attendance-filter-group attendance-search-group">
            <label>Search Student</label>

            <div className="attendance-search-input">
              <Search size={17} />

              <input
                type="text"
                placeholder="Search by name or student ID..."
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>
          </div>

          <div className="attendance-filter-group">
            <label>Status</label>

            <CustomDropdown
              className="attendance-common-dropdown"
              value={statusFilter}
              options={STATUS_OPTIONS}
              onChange={setStatusFilter}
              placeholder="Select Status"
            />
          </div>

        </div>
      </div>

      {/* BATCH SCHEDULE OVERRIDE */}

      <div className="attendance-schedule-card">

        <div className="attendance-schedule-header">
          <div>
            <h3>
              <CalendarDays size={19} />
              Batch Schedule Override
            </h3>

            <p>
              Set a specific date as CLASS or OFF for the selected batch.
            </p>
          </div>

          <div
            className={`attendance-schedule-status ${
              currentSchedule === "SELECT_BATCH"
                ? "select-batch"
                : currentSchedule.toLowerCase()
            }`}
          >
            {currentSchedule === "SELECT_BATCH"
              ? "Select Batch"
              : currentSchedule}
          </div>
        </div>

        {!isSpecificBatchSelected ? (

          <div className="attendance-schedule-notice">
            Please select a specific batch to manage its schedule.
          </div>

        ) : (

          <>

            <div className="attendance-schedule-controls">

              <div className="attendance-filter-group">
                <label>Selected Batch</label>

                <div className="attendance-selected-batch">
                  {getBatchLabel(selectedBatch)}

                  {formatBatchTiming(selectedBatch) && (
                    <span>
                      {formatBatchTiming(selectedBatch)}
                    </span>
                  )}
                </div>
              </div>

              <div className="attendance-filter-group">
                <label>
                  Schedule for {formatDate(selectedDate)}
                </label>

                <CustomDropdown
                  className="attendance-common-dropdown"
                  value={scheduleStatus}
                  options={SCHEDULE_OPTIONS}
                  onChange={setScheduleStatus}
                  disabled={scheduleSaving}
                  placeholder="Select Schedule"
                />
              </div>

              <div className="attendance-filter-group attendance-reason-group">
                <label>Reason (Optional)</label>

                <input
                  type="text"
                  value={scheduleReason}
                  onChange={(event) =>
                    setScheduleReason(event.target.value)
                  }
                  placeholder="Enter reason..."
                  disabled={scheduleSaving}
                />
              </div>

            </div>

            <div className="attendance-schedule-actions">

              <button
                type="button"
                className="attendance-save-schedule-btn"
                onClick={saveScheduleOverride}
                disabled={scheduleSaving}
              >
                <Save size={16} />
                {scheduleSaving ? "Saving..." : "Save Schedule"}
              </button>

              <button
                type="button"
                className="attendance-reset-schedule-btn"
                onClick={resetScheduleOverride}
                disabled={scheduleSaving || !currentOverride}
              >
                <XCircle size={16} />
                Reset to Weekly Schedule
              </button>

            </div>

            {currentOverride ? (

              <div className="attendance-override-info">
                <CheckCircle2 size={16} />

                <span>
                  This date has a manual {currentOverride.status} override.

                  {currentOverride.reason
                    ? ` Reason: ${currentOverride.reason}`
                    : ""}
                </span>
              </div>

            ) : (

              <div className="attendance-override-info">
                <Clock size={16} />
                This date is following the normal weekly schedule.
              </div>

            )}

          </>

        )}

      </div>

      {/* ATTENDANCE TABLE */}

      <div
        className="attendance-table-card"
        id="attendance-table-section"
      >

        <div className="attendance-table-header">
          <div>
            <h3>Student Attendance</h3>

            <p>
              {formatDate(selectedDate)}

              {isSpecificBatchSelected
                ? ` • ${getBatchLabel(selectedBatch)}`
                : ""}
            </p>
          </div>

          <button
            type="button"
            className="attendance-mark-btn"
            onClick={loadAttendanceStudents}
            disabled={!canMarkAttendance || attendanceLoading}
            title={
              !isSpecificBatchSelected
                ? "Please select a specific batch first."
                : currentSchedule === "OFF"
                ? "Attendance is disabled because this date is OFF."
                : "Mark attendance"
            }
          >
            <Check size={17} />
            Mark Attendance
          </button>
        </div>

        {currentSchedule === "OFF" && isSpecificBatchSelected && (

          <div className="attendance-off-notice">
            <XCircle size={18} />

            <div>
              <strong>OFF Day</strong>
              <p>
                Attendance marking is disabled for this batch on this date.
              </p>
            </div>
          </div>

        )}

        {currentSchedule === "SELECT_BATCH" && (

          <div className="attendance-schedule-notice">
            Select a specific batch to view its attendance schedule and mark attendance.
          </div>

        )}

        {error && (
          <div className="attendance-error-message">
            {error}
          </div>
        )}

        {loading ? (

          <div className="attendance-loading">
            Loading attendance...
          </div>

        ) : error ? (

          <div className="attendance-empty-state">
            <XCircle size={35} />
            <h3>Unable to load attendance</h3>
            <p>{error}</p>

            <button
              type="button"
              className="attendance-save-btn"
              onClick={() => setRefreshKey((previous) => previous + 1)}
            >
              Retry
            </button>
          </div>

        ) : filteredRecords.length === 0 ? (

          <div className="attendance-empty-state">
            <CalendarDays size={35} />
            <h3>No attendance records found</h3>
            <p>
              There are no attendance records for the selected filters.
            </p>
          </div>

        ) : (

          <div className="attendance-table-wrapper">

            <table className="attendance-table">

              <thead>
                <tr>
                  <th>Student</th>
                  <th>Student ID</th>
                  <th>Batch</th>
                  <th>Date</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>

              <tbody>

                {filteredRecords.map((record) => {
                  const student = getStudentFromRecord(record);
                  const batch = getBatchFromRecord(record);

                  return (
                    <tr key={record._id}>

                      <td>
                        <div className="attendance-student-cell">
                          <ProfileAvatar
                            user={student}
                            size="36px"
                          />

                          <span>
                            {student.name ||
                              record.studentName ||
                              "Unknown Student"}
                          </span>
                        </div>
                      </td>

                      <td>
                        {student.studentId ||
                          record.studentCode ||
                          "-"}
                      </td>

                      <td>
                        {getBatchLabel(batch)}
                      </td>

                      <td>
                        {formatDate(
                          String(record.date || "").slice(0, 10)
                        )}
                      </td>

                      <td>
                        <span
                          className={`attendance-status-badge ${getStatusClass(
                            record.status
                          )}`}
                        >
                          {record.status || "PENDING"}
                        </span>
                      </td>

                      <td>
                        <div className="attendance-status-action">

                          <CustomDropdown
                            className="attendance-record-dropdown"
                            value={String(
                              record.status || ""
                            ).toUpperCase()}
                            options={ATTENDANCE_OPTIONS}
                            onChange={(status) =>
                              updateStudentAttendance(record, status)
                            }
                            disabled={
                              savingRecordId === record._id ||
                              !canMarkAttendance
                            }
                            placeholder={
                              savingRecordId === record._id
                                ? "Saving..."
                                : "Change Status"
                            }
                          />

                        </div>
                      </td>

                    </tr>
                  );
                })}

              </tbody>

            </table>

          </div>

        )}

        <div className="attendance-table-footer">
          <span>
            Showing {filteredRecords.length} records
          </span>
        </div>

      </div>

      {/* BULK ATTENDANCE MODAL */}

      {attendanceFormOpen && (

        <div className="attendance-modal-overlay">

          <div className="attendance-modal">

            <div className="attendance-modal-header">

              <div>
                <h3>Mark Attendance</h3>

                <p>
                  {getBatchLabel(selectedBatch)}
                  {" • "}
                  {formatDate(selectedDate)}
                </p>
              </div>

              <button
                type="button"
                className="attendance-modal-close"
                onClick={() => setAttendanceFormOpen(false)}
                aria-label="Close"
              >
                <X size={20} />
              </button>

            </div>

            {attendanceLoading ? (

              <div className="attendance-loading">
                Loading students...
              </div>

            ) : attendanceFormError ? (

              <div className="attendance-error-message">
                {attendanceFormError}
              </div>

            ) : (

              <>

                <div className="attendance-modal-body">

                  {attendanceStudents.length === 0 ? (

                    <div className="attendance-empty-state">
                      No students found in this batch.
                    </div>

                  ) : (

                    attendanceStudents.map((student) => (

                      <div
                        className="attendance-bulk-student"
                        key={student._id}
                      >

                        <div className="attendance-student-cell">

                          <ProfileAvatar
                            user={student}
                            size="36px"
                          />

                          <div>
                            <strong>{student.name}</strong>

                            <small>
                              {student.studentId || ""}
                            </small>
                          </div>

                        </div>

                        <CustomDropdown
                          className="attendance-bulk-dropdown"
                          value={student.attendanceStatus}
                          options={ATTENDANCE_OPTIONS}
                          onChange={(status) =>
                            updateBulkStudentStatus(
                              student._id,
                              status
                            )
                          }
                          disabled={attendanceSaving}
                        />

                      </div>

                    ))

                  )}

                </div>

                {attendanceFormError && (
                  <div className="attendance-error-message">
                    {attendanceFormError}
                  </div>
                )}

                <div className="attendance-modal-footer">

                  <button
                    type="button"
                    className="attendance-cancel-btn"
                    onClick={() => setAttendanceFormOpen(false)}
                    disabled={attendanceSaving}
                  >
                    Cancel
                  </button>

                  <button
                    type="button"
                    className="attendance-save-btn"
                    onClick={saveBulkAttendance}
                    disabled={
                      attendanceSaving ||
                      attendanceStudents.length === 0 ||
                      currentSchedule !== "CLASS"
                    }
                  >
                    <Save size={16} />

                    {attendanceSaving
                      ? "Saving..."
                      : "Save Attendance"}
                  </button>

                </div>

              </>

            )}

          </div>

        </div>

      )}

      {/* EXPORT MODAL */}

      {exportModalOpen && (

        <div className="attendance-modal-overlay">

          <div className="attendance-modal attendance-export-modal">

            <div className="attendance-modal-header">

              <div>
                <h3>Export Attendance Report</h3>
                <p>Download attendance records as CSV.</p>
              </div>

              <button
                type="button"
                className="attendance-modal-close"
                onClick={() => setExportModalOpen(false)}
                aria-label="Close"
              >
                <X size={20} />
              </button>

            </div>

            <div className="attendance-modal-body">

              <div className="attendance-filter-group">
                <label>Batch</label>

                <CustomDropdown
                  className="attendance-common-dropdown"
                  value={exportBatchId}
                  options={exportBatchOptions}
                  onChange={setExportBatchId}
                  placeholder="Select Batch"
                />
              </div>

              <div className="attendance-filter-group">
                <label>Start Date</label>

                <input
                  type="date"
                  value={exportStartDate}
                  onChange={(event) =>
                    setExportStartDate(event.target.value)
                  }
                />
              </div>

              <div className="attendance-filter-group">
                <label>End Date</label>

                <input
                  type="date"
                  value={exportEndDate}
                  onChange={(event) =>
                    setExportEndDate(event.target.value)
                  }
                />
              </div>

            </div>

            <div className="attendance-modal-footer">

              <button
                type="button"
                className="attendance-cancel-btn"
                onClick={() => setExportModalOpen(false)}
                disabled={exportLoading}
              >
                Cancel
              </button>

              <button
                type="button"
                className="attendance-save-btn"
                onClick={handleExportAttendance}
                disabled={exportLoading}
              >
                <Download size={16} />

                {exportLoading
                  ? "Exporting..."
                  : "Download CSV"}
              </button>

            </div>

          </div>

        </div>

      )}

      {/* ALERT */}

      <AlertModal
        isOpen={alert.isOpen}
        type={alert.type}
        title={alert.title}
        message={alert.message}
        onClose={closeAlert}
      />

    </div>
  );
};

export default AdminAttendance;
