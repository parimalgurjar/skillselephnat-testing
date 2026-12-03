
const express = require("express");
const cors = require("cors");
const dotenv = require("dotenv");
const rateLimit = require("express-rate-limit");
const { ipKeyGenerator } = require("express-rate-limit");
dotenv.config();

const videoTutorialRoutes = require("./routes/videoTutorialRoutes");
const leaveRoutes = require("./routes/leaveRoutes");
const { verifyEmailConnection } = require("./services/emailService");
const helmet = require("helmet");
const connectDB = require("./config/db");
const feeRoutes = require("./routes/feeRoutes");
const multer=require("multer")
/* ================= APP ================= */

const app = express();
app.set("trust proxy", 1);
app.use(helmet());
/* ================= RATE LIMITER ================= */

// Student / Teacher registration
const registerLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 1000,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Registration limit reached. Please try again later.",
  },
});

// Login - shared network par students ko unnecessarily
// block na karne ke liye broad IP limit

/* ================= LOGIN RATE LIMITERS ================= */

// 1. IP-based protection
// Maximum 100 failed attempts per IP in 15 minutes.
const loginIpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 100,
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,

  message: {
    success: false,
    message:
      "Too many failed login attempts from this network. Please try again after 15 minutes.",
  },
});

// 2. Account-based protection
// Maximum 5 failed attempts per email in 15 minutes.
const loginAccountLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,

  keyGenerator: (req) => {
    const email = req.body?.email;

    if (
      typeof email === "string" &&
      email.trim().length > 0 &&
      email.trim().length <= 254
    ) {
      return `account:${email.toLowerCase().trim()}`;
    }

    // Safe IPv4/IPv6 fallback
    return ipKeyGenerator(req.ip);
  },

  message: {
    success: false,
    message:
      "Too many failed login attempts for this account. Please try again after 15 minutes.",
  },
});

// Forgot Password OTP Request Limit
const forgotPasswordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many OTP requests. Please try again after 15 minutes.",
  },
});

// OTP Verification Limit
const verifyOTPLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many verification attempts. Please try again later.",
  },
});
// First admin setup
const adminSetupLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
});

/* ================= ROUTES IMPORTS ================= */

const authRoutes = require("./routes/authRoutes");
const userRoutes = require("./routes/userRoutes");
const adminRoutes = require("./routes/adminRoutes");
const studentRoutes = require("./routes/studentRoutes");
const teacherRoutes = require("./routes/teacherRoutes");

const courseRoutes = require("./routes/courseRoutes");

const doubtRoutes = require("./routes/doubtRoutes");
const announcementRoutes = require("./routes/announcementRoutes");
const attendanceRoutes = require("./routes/attendanceRoutes");
const batchRoutes = require("./routes/batchRoutes");

const taskRoutes = require("./routes/taskRoutes");
const dashboardRoutes = require("./routes/dashboardRoutes");
const taskReportRoutes = require("./routes/taskReportRoutes");
const courseModuleRoutes = require("./routes/courseModuleRoutes");
const specializationRoutes = require("./routes/specializationRoutes");
const resourceRoutes = require("./routes/resourceRoutes");
const PORT = process.env.PORT || 5001;


/* ================= CORS ================= */

const allowedOrigins = [
  "https://stu.skillselephant.com",
  "http://localhost:5173",
  process.env.CLIENT_URL,
].filter(Boolean);

app.use(
  cors({
    origin: (origin, callback) => {
      // Allow requests without an Origin header (e.g. Mobile apps / Postman / Server-to-Server)
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }

      return callback(new Error("Not allowed by CORS"));
    },
    credentials: true,
  })
);
/* ================= MIDDLEWARE ================= */

app.use(
  express.json({
    limit: "1mb",
  })
);


/* ================= RATE LIMIT APPLICATION ================= */

app.use(
  "/api/auth/login",
  loginIpLimiter,
  loginAccountLimiter
);
app.use("/api/auth/register", registerLimiter);
app.use("/api/auth/admin-setup", adminSetupLimiter);

app.use("/api/auth/forgot-password", forgotPasswordLimiter);
app.use("/api/auth/verify-reset-otp", verifyOTPLimiter);
app.use("/api/auth/reset-password", verifyOTPLimiter);

/* ================= ROUTES ================= */
app.use(
  "/api/notifications",
  require("./routes/notificationRoutes")
);
app.use("/api/auth", authRoutes);
app.use("/api/users", userRoutes);
app.use("/api/students", studentRoutes);
app.use("/api/teachers", teacherRoutes);
app.use("/api/courses", courseRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/doubts", doubtRoutes);
app.use("/api/fees", feeRoutes);
/* LEAVE MANAGEMENT */
app.use("/api/leaves", leaveRoutes);
/* NORMAL TEACHER ASSIGNMENT SYSTEM */
app.use("/api/tasks", taskRoutes);

/* 4 MONTH TASK REPORT SYSTEM */
app.use("/api/task-report", taskReportRoutes);

app.use("/api/announcements", announcementRoutes);
app.use("/api/attendance", attendanceRoutes);
app.use("/api/batches", batchRoutes);
app.use("/api/dashboard", dashboardRoutes);
app.use("/api/modules", courseModuleRoutes);
app.use("/api/specializations", specializationRoutes);
app.use("/api/video-tutorials", videoTutorialRoutes);
app.use("/api/resources", resourceRoutes);

/* ================= TEST ROUTE ================= */

app.get("/", (req, res) => {
  res.json({
    success: true,
    message: "Skillselephant Backend API is running",
  });
});
app.use((error, req, res, next) => {
  if (res.headersSent) {
    return next(error);
  }

  if (error instanceof multer.MulterError) {
    let statusCode = 400;
    let message = "Unable to upload the selected files.";

    switch (error.code) {
      case "LIMIT_FILE_SIZE":
        statusCode = 413;
        message =
          "A selected file exceeds the allowed size limit.";
        break;

      case "LIMIT_FILE_COUNT":
        message =
          "Too many files selected. Please reduce the number of files.";
        break;

      case "LIMIT_UNEXPECTED_FILE":
        message =
          "Too many files or an unexpected upload field was received.";
        break;

      case "LIMIT_FIELD_VALUE":
        message = "An uploaded form field is too large.";
        break;

      default:
        message = "Invalid upload request. Please check your files.";
    }

    return res.status(statusCode).json({
      success: false,
      message,
    });
  }

  if (error.type === "entity.too.large") {
    return res.status(413).json({
      success: false,
      message: "The request exceeds the allowed size limit.",
    });
  }

  const suppliedStatus = error.statusCode || error.status;

  const statusCode =
    Number.isInteger(suppliedStatus) &&
    suppliedStatus >= 400 &&
    suppliedStatus < 500
      ? suppliedStatus
      : 500;

  if (statusCode === 500) {
  console.error("Unhandled Server Error:", error.message);
}

  return res.status(statusCode).json({
    success: false,
    message:
      statusCode === 500
        ? "Something went wrong. Please try again."
        : error.message || "Invalid request.",
  });
});
/* ================= SERVER ================= */

const startServer = async () => {
  try {
    console.log("Starting Skillselephant backend...");

    await connectDB();

    console.log("MongoDB connected. Starting API server...");

    app.listen(PORT, () => {
      console.log(`Server running on http://localhost:${PORT}`);
    });

    verifyEmailConnection()
      .then(() => {
        console.log("Email service connected.");
      })
      .catch((error) => {
        console.error("Email service unavailable:", error.message);
      });

  } catch (error) {
    console.error("Server startup failed:", error.message);
    process.exit(1);
  }
};

startServer();

