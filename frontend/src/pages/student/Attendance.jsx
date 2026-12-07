
import { useCallback, useEffect, useState } from "react";

import {
  CalendarDays,
  CheckCircle2,
  XCircle,
  Clock,
  TrendingUp,
  AlertCircle,
  RefreshCw,
} from "lucide-react";

import { getMyAttendance } from "../../services/attendanceApi";
import { getBatchLabel } from "../../utils/batchUtils";
import "./Attendance.css";

const DEFAULT_STATS = {
  totalClasses: 0,
  presentClasses: 0,
  absentClasses: 0,
  leaveClasses: 0,
  attendancePercentage: 0,
  requiredAttendance: 90,
};

const Attendance = () => {
  const [attendanceData, setAttendanceData] = useState([]);
  const [stats, setStats] = useState(DEFAULT_STATS);
  const [student, setStudent] = useState(null);
  const [batch, setBatch] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [attendanceFilter, setAttendanceFilter] = useState("ALL");
  const [selectedAttendanceCard, setSelectedAttendanceCard] =
    useState("Overall Attendance");

  /* FETCH ATTENDANCE */
  const fetchAttendance = useCallback(async () => {
    try {
      setLoading(true);
      setError("");

      const response = await getMyAttendance();

      const data = response?.data || response;

      if (!data?.success) {
        throw new Error(
          data?.message || "Unable to fetch attendance"
        );
      }

      const attendance = Array.isArray(data.attendance)
        ? data.attendance
        : [];

      const responseStats = data.stats || {};

      setAttendanceData(attendance);

      /* STUDENT / BATCH */
      setStudent(data.student || null);
      setBatch(data.batch || null);

      /* STATS */
      setStats({
        totalClasses:
          Number(responseStats.totalClasses) || 0,

        presentClasses:
          Number(responseStats.presentClasses) || 0,

        absentClasses:
          Number(responseStats.absentClasses) || 0,

        leaveClasses:
          Number(responseStats.leaveClasses) || 0,

        attendancePercentage:
          Number(
            responseStats.attendancePercentage ??
              responseStats.percentage
          ) || 0,

        requiredAttendance:
          Number(responseStats.requiredAttendance) || 90,
      });

    } catch (err) {
      console.error("Attendance fetch error:", err);

      setAttendanceData([]);
      setStudent(null);
      setBatch(null);
      setStats(DEFAULT_STATS);

      setError(
        err?.response?.data?.message ||
          err?.message ||
          "Unable to fetch attendance"
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAttendance();
  }, [fetchAttendance]);

  /* FORMAT DATE */
  const formatDate = (date) => {
    if (!date) return "-";

    const parsedDate = new Date(date);

    if (Number.isNaN(parsedDate.getTime())) {
      return "-";
    }

    return parsedDate.toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  };

  /* GET DAY */
  const getDay = (date) => {
    if (!date) return "-";

    const parsedDate = new Date(date);

    if (Number.isNaN(parsedDate.getTime())) {
      return "-";
    }

    return parsedDate.toLocaleDateString("en-IN", {
      weekday: "long",
    });
  };

  /* NORMALIZED VALUES */
  const presentClasses = Number(stats.presentClasses) || 0;
  const absentClasses = Number(stats.absentClasses) || 0;
  const leaveClasses = Number(stats.leaveClasses) || 0;

  // Leave counts as a missed class for attendance percentage.
  const totalClasses =
    presentClasses + absentClasses + leaveClasses;

  const attendancePercentage =
    totalClasses > 0
      ? Math.round((presentClasses / totalClasses) * 100)
      : 0;

  const requiredAttendance =
    Number(stats.requiredAttendance) || 90;

  const isEligible =
    totalClasses > 0 &&
    attendancePercentage >= requiredAttendance;

  /* BATCH INFORMATION */
  const batchName = batch
    ? getBatchLabel(batch)
    : student?.batch
      ? getBatchLabel(student.batch)
      : "Not Assigned";

  const batchCode = batch?.code || student?.batch?.code || "";

  /* ATTENDANCE STATS */
  const attendanceStats = [
    {
      title: "Overall Attendance",
      filter: "ALL",
      value: `${attendancePercentage}%`,
      subtitle:
        totalClasses === 0
          ? "No classes conducted yet"
          : attendancePercentage >= requiredAttendance
            ? "Good Standing"
            : "Needs Improvement",
      icon: TrendingUp,
      status:
        attendancePercentage >= requiredAttendance
          ? "success"
          : "warning",
    },
    {
      title: "Classes Attended",
      filter: "PRESENT",
      value: presentClasses,
      subtitle: `Out of ${totalClasses} Classes`,
      icon: CheckCircle2,
      status: "success",
    },
    {
      title: "Classes Absent",
      filter: "ABSENT",
      value: absentClasses,
      subtitle:
        totalClasses === 0
          ? "No attendance records"
          : "Classes Missed",
      icon: XCircle,
      status: "danger",
    },
    {
      title: "Classes on Leave",
      filter: "LEAVE",
      value: leaveClasses,
      subtitle:
        leaveClasses === 0
          ? "No leave records"
          : "Leave recorded",
      icon: Clock,
      status: "leave",
    },
    {
      title: "Required Attendance",
      filter: "ALL",
      value: `${requiredAttendance}%`,
      subtitle: "Minimum Required",
      icon: CalendarDays,
      status: "primary",
    },
  ];

  /* FILTERED ATTENDANCE HISTORY */
  const filteredAttendanceData =
    attendanceFilter === "ALL"
      ? attendanceData
      : attendanceData.filter(
          (record) =>
            String(record.status || "").toUpperCase() ===
            attendanceFilter
        );

  /* SCROLL TO HISTORY */
  const scrollToAttendanceHistory = () => {
    document
      .getElementById("attendance-history")
      ?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
  };

  /* HANDLE CARD CLICK */
  const handleAttendanceCardClick = (stat) => {
    setAttendanceFilter(stat.filter);
    setSelectedAttendanceCard(stat.title);

    setTimeout(() => {
      scrollToAttendanceHistory();
    }, 50);
  };

  /* LOADING */
  if (loading) {
    return (
      <div className="attendance-page">
        <div className="attendance-loading">
          <RefreshCw
            size={26}
            className="attendance-spinner"
          />
          <p>Loading attendance...</p>
        </div>
      </div>
    );
  }

  /* ERROR */
  if (error) {
    return (
      <div className="attendance-page">
        <div className="attendance-error">
          <AlertCircle size={28} />

          <div>
            <h3>Unable to load attendance</h3>

            <p>{error}</p>

            <button
              type="button"
              onClick={fetchAttendance}
            >
              <RefreshCw size={16} />
              Try Again
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="attendance-page">

      {/* PAGE HEADER */}
      <div className="attendance-page-header">
        <div className="attendance-header-content">
          <span className="page-label">
            STUDENT PORTAL
          </span>

          <h1>Attendance</h1>

          <p>
            Track your class attendance and maintain
            your course eligibility.
          </p>
        </div>

        <div className="attendance-header-actions">
          <button
            type="button"
            className="attendance-refresh-btn"
            onClick={fetchAttendance}
            disabled={loading}
          >
            <RefreshCw
              size={17}
              className={loading ? "refresh-spinning" : ""}
            />

            <span>Refresh</span>
          </button>

          <div className="attendance-header-icon">
            <CalendarDays size={25} />
          </div>
        </div>
      </div>

      {/* ELIGIBILITY BANNER */}
      <div
        className={`attendance-eligibility ${
          totalClasses === 0
            ? "no-data"
            : isEligible
              ? "eligible"
              : "not-eligible"
        }`}
      >
        <div className="eligibility-icon">
          {totalClasses === 0 ? (
            <CalendarDays size={28} />
          ) : isEligible ? (
            <CheckCircle2 size={28} />
          ) : (
            <XCircle size={28} />
          )}
        </div>

        <div className="eligibility-content">
          <h3>
            {totalClasses === 0
              ? "No classes recorded yet"
              : isEligible
                ? "You're doing great!"
                : "Attendance needs improvement"}
          </h3>

          <p>
            {totalClasses === 0
              ? "Your attendance percentage will appear once classes are conducted."
              : isEligible
                ? "Your attendance is above the minimum requirement for course completion."
                : `You need at least ${requiredAttendance}% attendance for course completion.`}
          </p>
        </div>

        <div className="eligibility-percentage">
          {attendancePercentage}%
        </div>
      </div>

      {/* ATTENDANCE STATS - CLICKABLE CARDS */}
      <div className="attendance-stats-grid">
        {attendanceStats.map((stat) => {
          const Icon = stat.icon;

          return (
            <button
              type="button"
              className={`attendance-stat-card ${
                selectedAttendanceCard === stat.title
                  ? "active"
                  : ""
              }`}
              key={stat.title}
              onClick={() =>
                handleAttendanceCardClick(stat)
              }
              aria-label={`Show ${stat.title} records`}
              aria-pressed={
                selectedAttendanceCard === stat.title
              }
            >
              <div className="attendance-stat-top">
                <span>{stat.title}</span>

                <div
                  className={`attendance-stat-icon ${stat.status}`}
                >
                  <Icon size={20} />
                </div>
              </div>

              <h2>{stat.value}</h2>

              <p>{stat.subtitle}</p>
            </button>
          );
        })}
      </div>

      {/* ATTENDANCE PROGRESS */}
      <div className="attendance-progress-card">
        <div className="attendance-progress-header">
          <div>
            <h3>Attendance Progress</h3>

            <p>
              Your attendance is calculated using all conducted
              classes, including absent and approved leave days.
            </p>
          </div>

          <span className="attendance-class-count">
            {presentClasses} / {totalClasses} Classes
          </span>
        </div>

        <div className="attendance-progress-track">
          <div
            className={`attendance-progress-fill ${
              attendancePercentage >= requiredAttendance
                ? "good"
                : "warning"
            }`}
            style={{
              width: `${attendancePercentage}%`,
            }}
          />

          <div
            className="attendance-required-marker"
            style={{
              left: `${requiredAttendance}%`,
            }}
          />
        </div>

        <div className="attendance-progress-labels">
          <span>0%</span>

          <span className="minimum-label">
            Minimum Required: {requiredAttendance}%
          </span>

          <span>100%</span>
        </div>
      </div>

      {/* CLASS SCHEDULE */}
      {batch && (
        <div className="student-schedule-card">
          <div className="student-schedule-heading">
            <div>
              <h3>My Class Schedule</h3>
              <p>Regular weekly schedule for your batch</p>
            </div>

            <CalendarDays size={22} />
          </div>

          <div className="student-schedule-days">
            {[
              "MONDAY",
              "TUESDAY",
              "WEDNESDAY",
              "THURSDAY",
              "FRIDAY",
              "SATURDAY",
              "SUNDAY",
            ].map((day) => {
              const isWeekend =
                day === "SATURDAY" || day === "SUNDAY";

              const isClassDay =
                !isWeekend &&
                (batch.classDays || []).some(
                  (item) =>
                    String(item).toUpperCase() === day
                );

              return (
                <div
                  key={day}
                  className={`student-schedule-day ${
                    isClassDay ? "class-day" : "off-day"
                  }`}
                >
                  <strong>
                    {day.charAt(0) +
                      day.slice(1).toLowerCase()}
                  </strong>

                  <span>
                    {isClassDay ? "CLASS" : "OFF"}
                  </span>
                </div>
              );
            })}
          </div>

          {(batch.scheduleOverrides || []).length > 0 && (
            <div className="student-schedule-overrides">
              <h4>Special Schedule Changes</h4>

              {[...(batch.scheduleOverrides || [])]
                .sort((a, b) =>
                  String(b.date).localeCompare(String(a.date))
                )
                .map((item, index) => (
                  <div
                    className="student-schedule-override"
                    key={`${item.date}-${index}`}
                  >
                    <div>
                      <strong>{formatDate(item.date)}</strong>
                      {item.reason && <p>{item.reason}</p>}
                    </div>

                    <span
                      className={
                        item.status === "CLASS"
                          ? "override-class"
                          : "override-off"
                      }
                    >
                      {item.status}
                    </span>
                  </div>
                ))}
            </div>
          )}

          <p className="student-schedule-note">
            OFF days are not included in your attendance percentage.
          </p>
        </div>
      )}

      {/* ATTENDANCE HISTORY */}
      <div
        className="attendance-history-card"
        id="attendance-history"
      >
        <div className="attendance-history-header">
          <div className="attendance-history-title">
            <div className="history-title-icon">
              <Clock size={21} />
            </div>

            <div>
              <h3>Attendance History</h3>

              <p>
                {student?.name
                  ? `${student.name}'s class attendance records`
                  : "Your class attendance records"}
              </p>
            </div>
          </div>

          <div className="attendance-history-meta">
            {batchName !== "Not Assigned" && (
              <div className="batch-info-text">
                <span className="batch-info-label">
                  BATCH
                </span>

                <strong>
                  {batchName}
                  {batchCode ? ` • ${batchCode}` : ""}
                </strong>
              </div>
            )}

            <span className="attendance-record-count">
              {filteredAttendanceData.length}{" "}
              {filteredAttendanceData.length === 1
                ? "Record"
                : "Records"}
            </span>
          </div>
        </div>

        {/* ACTIVE FILTER LABEL */}
        {attendanceFilter !== "ALL" && (
          <div className="attendance-active-filter">
            <span>
              Showing: {attendanceFilter}
            </span>

            <button
              type="button"
              onClick={() => {
                setAttendanceFilter("ALL");
                setSelectedAttendanceCard("Overall Attendance");
              }}
            >
              Clear Filter
            </button>
          </div>
        )}

        <div className="attendance-table-wrapper">
          <table className="attendance-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Day</th>
                <th>Status</th>
              </tr>
            </thead>

            <tbody>
              {filteredAttendanceData.length === 0 ? (
                <tr>
                  <td colSpan="3">
                    <div className="attendance-empty-state">
                      <CalendarDays size={34} />

                      <div>
                        <h4>
                          {attendanceData.length === 0
                            ? "No attendance records found"
                            : `No ${attendanceFilter.toLowerCase()} records found`}
                        </h4>

                        <p>
                          {attendanceData.length === 0
                            ? "Your attendance history will appear here once attendance is marked."
                            : "Try selecting another attendance card to view its records."}
                        </p>
                      </div>
                    </div>
                  </td>
                </tr>
              ) : (
                filteredAttendanceData.map((record) => {
                  const status = String(
                    record.status || ""
                  ).toUpperCase();

                  const isPresent = status === "PRESENT";
                  const isAbsent = status === "ABSENT";
                  const isLeave = status === "LEAVE";

                  return (
                    <tr
                      key={
                        record._id ||
                        `${record.date}-${record.status}`
                      }
                    >
                      <td>
                        {formatDate(record.date)}
                      </td>

                      <td>
                        {getDay(record.date)}
                      </td>

                      <td>
                        <span
                          className={`attendance-status ${
                            isPresent
                              ? "present"
                              : isAbsent
                                ? "absent"
                                : isLeave
                                  ? "leave"
                                  : ""
                          }`}
                        >
                          {isPresent ? (
                            <CheckCircle2 size={15} />
                          ) : isAbsent ? (
                            <XCircle size={15} />
                          ) : isLeave ? (
                            <Clock size={15} />
                          ) : null}

                          {isPresent
                            ? "Present"
                            : isAbsent
                              ? "Absent"
                              : isLeave
                                ? "Leave"
                                : record.status || "Unknown"}
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default Attendance;
