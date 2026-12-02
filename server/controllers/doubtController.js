
const Doubt = require("../models/Doubt");
const User = require("../models/User");
const Batch = require("../models/Batch");
const mongoose = require("mongoose");
const { notify } = require("../services/notificationService");
const uploadToCloudinary = require("../utils/uploadToCloudinary");

/* =====================================================
   ESCAPE REGEX
===================================================== */

const escapeRegex = (text) => {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
};

/* =====================================================
   CHECK STUDENT BATCH STATUS
   ONLY ACTIVE BATCHES CAN MODIFY DOUBTS
===================================================== */

const isStudentBatchActive = async (studentId) => {
  const student = await User.findById(studentId)
    .select("batchId")
    .lean();

  if (!student || !student.batchId) {
    return false;
  }

  const batch = await Batch.findById(student.batchId)
    .select("status")
    .lean();

  return batch?.status === "ACTIVE";
};

/* =====================================================
   CREATE DOUBT
   STUDENT ONLY
===================================================== */

const createDoubt = async (req, res) => {
  try {
    const { topic, title, description, attachments } = req.body;

    const isActiveBatch = await isStudentBatchActive(req.user._id);

    if (!isActiveBatch) {
      return res.status(403).json({
        success: false,
        message:
          "Doubts can only be submitted by students of active batches.",
      });
    }

    if (
      typeof topic !== "string" ||
      typeof title !== "string" ||
      typeof description !== "string" ||
      !topic.trim() ||
      !title.trim() ||
      !description.trim()
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Topic, title and description are required and must be strings",
      });
    }

    const cleanedTopic = topic.trim();
    const cleanedTitle = title.trim();
    const cleanedDescription = description.trim();

    const topicRegex = new RegExp(
      escapeRegex(cleanedTopic),
      "i"
    );

    const assignedTeacher = await User.findOne({
      role: "TEACHER",
      status: "ACTIVE",
      isActive: true,
      specializations: {
        $elemMatch: {
          $regex: topicRegex,
        },
      },
    });

    if (!assignedTeacher) {
      return res.status(404).json({
        success: false,
        message: "No active teacher is assigned to this topic",
      });
    }

    const uploadedAttachments = Array.isArray(attachments)
      ? [...attachments]
      : [];

    if (req.file) {
      const uploadedFile = await uploadToCloudinary(
        req.file.buffer,
        {
          resource_type: "image",
          folder: "skillselephant/doubts",
        }
      );

      uploadedAttachments.push(uploadedFile.secure_url);
    }

    const doubt = await Doubt.create({
      studentId: req.user._id,
      topic: cleanedTopic,
      title: cleanedTitle,
      description: cleanedDescription,
      attachments: uploadedAttachments,
      assignedTeacher: assignedTeacher._id,
      status: "PENDING",
    });

    await notify("DOUBT_CREATED", {
      actor: req.user._id,
      entity: doubt,
    });

    return res.status(201).json({
      success: true,
      message: "Doubt submitted successfully and assigned to teacher",
      doubt,
    });
  } catch (error) {
    console.error("Create Doubt Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to submit doubt",
    });
  }
};

/* =====================================================
   GET ACCESSIBLE DOUBTS
   HISTORICAL DOUBTS REMAIN READABLE
===================================================== */

const getDoubts = async (req, res) => {
  try {
    let doubts = [];

    if (req.user.role === "STUDENT") {
      doubts = await Doubt.find({
        studentId: req.user._id,
      })
        .populate(
          "assignedTeacher",
          "name email avatar specializations"
        )
        .sort({ createdAt: -1 });

    } else if (req.user.role === "TEACHER") {
      doubts = await Doubt.find({
        assignedTeacher: req.user._id,
      })
        .populate(
          "studentId",
          "name email phone avatar batchTiming"
        )
        .populate(
          "assignedTeacher",
          "name email avatar specializations"
        )
        .sort({ createdAt: -1 });

    } else if (req.user.role === "ADMIN") {
      doubts = await Doubt.find()
        .populate(
          "studentId",
          "name email phone avatar batchTiming"
        )
        .populate(
          "assignedTeacher",
          "name email avatar specializations"
        )
        .sort({ createdAt: -1 });
    }

    return res.status(200).json({
      success: true,
      count: doubts.length,
      doubts,
    });
  } catch (error) {
    console.error("Get Doubts Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch doubts",
    });
  }
};

/* =====================================================
   GET SINGLE DOUBT
===================================================== */

const getDoubtById = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid doubt ID",
      });
    }

    const doubt = await Doubt.findById(req.params.id)
      .populate(
        "studentId",
        "name email phone avatar batchTiming"
      )
      .populate(
        "assignedTeacher",
        "name email avatar specializations"
      )
      .populate(
        "replies.senderId",
        "name email role avatar"
      );

    if (!doubt) {
      return res.status(404).json({
        success: false,
        message: "Doubt not found",
      });
    }

    /* ADMIN ACCESS */

    if (req.user.role === "ADMIN") {
      return res.status(200).json({
        success: true,
        doubt,
      });
    }

    /* STUDENT OWNERSHIP CHECK */

    if (
      req.user.role === "STUDENT" &&
      (!doubt.studentId ||
        doubt.studentId._id.toString() !== req.user._id.toString())
    ) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to access this doubt",
      });
    }

    /* ASSIGNED TEACHER CHECK */

    if (
      req.user.role === "TEACHER" &&
      (!doubt.assignedTeacher ||
        doubt.assignedTeacher._id.toString() !== req.user._id.toString())
    ) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to access this doubt",
      });
    }

    return res.status(200).json({
      success: true,
      doubt,
    });
  } catch (error) {
    console.error("Get Doubt By ID Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch doubt",
    });
  }
};

/* =====================================================
   ADD REPLY
   OWNER STUDENT / ASSIGNED TEACHER
===================================================== */

const addDoubtReply = async (req, res) => {
  try {
    const { message, attachments } = req.body;

    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid doubt ID",
      });
    }

    if (typeof message !== "string" || !message.trim()) {
      return res.status(400).json({
        success: false,
        message: "Reply message is required",
      });
    }

    const doubt = await Doubt.findById(req.params.id);

    if (!doubt) {
      return res.status(404).json({
        success: false,
        message: "Doubt not found",
      });
    }

    /* STUDENT OWNERSHIP CHECK */

    if (
      req.user.role === "STUDENT" &&
      (!doubt.studentId ||
        doubt.studentId.toString() !== req.user._id.toString())
    ) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to reply to this doubt",
      });
    }

    /* ASSIGNED TEACHER CHECK */

    if (
      req.user.role === "TEACHER" &&
      (!doubt.assignedTeacher ||
        doubt.assignedTeacher.toString() !== req.user._id.toString())
    ) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to reply to this doubt",
      });
    }

    /* BLOCK REPLIES FOR INACTIVE / COMPLETED BATCHES */

    const isActiveBatch = await isStudentBatchActive(
      doubt.studentId
    );

    if (!isActiveBatch) {
      return res.status(403).json({
        success: false,
        message:
          "Replies are disabled for doubts belonging to completed or inactive batches.",
      });
    }

    /* BLOCK REPLIES TO RESOLVED DOUBTS */

    if (doubt.status === "RESOLVED") {
      return res.status(400).json({
        success: false,
        message: "Resolved doubts cannot receive new messages",
      });
    }

    /* ADD REPLY */

    doubt.replies.push({
      senderId: req.user._id,
      message: message.trim(),
      attachments: Array.isArray(attachments)
        ? attachments
        : [],
    });

    if (doubt.status === "PENDING") {
      doubt.status = "IN_PROGRESS";
    }

    await doubt.save();

    const latestReply = doubt.replies[doubt.replies.length - 1];

    await notify("DOUBT_MESSAGE", {
      actor: req.user._id,
      entity: doubt,
      eventId: latestReply._id,
    });

    return res.status(201).json({
      success: true,
      message: "Reply added successfully",
      doubt,
    });
  } catch (error) {
    console.error("Add Reply Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to add reply",
    });
  }
};

/* =====================================================
   RESOLVE DOUBT
   ASSIGNED TEACHER ONLY
===================================================== */

const resolveDoubt = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid doubt ID",
      });
    }

    const doubt = await Doubt.findById(req.params.id);

    if (!doubt) {
      return res.status(404).json({
        success: false,
        message: "Doubt not found",
      });
    }

    /* ASSIGNED TEACHER CHECK */

    if (
      !doubt.assignedTeacher ||
      doubt.assignedTeacher.toString() !== req.user._id.toString()
    ) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to resolve this doubt",
      });
    }

    /* BLOCK RESOLUTION FOR INACTIVE / COMPLETED BATCHES */

    const isActiveBatch = await isStudentBatchActive(
      doubt.studentId
    );

    if (!isActiveBatch) {
      return res.status(403).json({
        success: false,
        message:
          "Doubt resolution is disabled for completed or inactive batches.",
      });
    }

    if (doubt.status === "RESOLVED") {
      return res.status(400).json({
        success: false,
        message: "This doubt is already resolved",
      });
    }

    doubt.status = "RESOLVED";
    doubt.resolvedAt = new Date();

    await doubt.save();

    await notify("DOUBT_RESOLVED", {
      actor: req.user._id,
      entity: doubt,
    });

    return res.status(200).json({
      success: true,
      message: "Doubt marked as resolved successfully",
      doubt,
    });
  } catch (error) {
    console.error("Resolve Doubt Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to resolve doubt",
    });
  }
};

/* =====================================================
   EXPORTS
===================================================== */

module.exports = {
  createDoubt,
  getDoubts,
  getDoubtById,
  addDoubtReply,
  resolveDoubt,
};
