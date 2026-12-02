
const mongoose = require("mongoose");
const Doubt = require("../models/Doubt");
const DoubtMessage = require("../models/DoubtMessage");
const User = require("../models/User");
const Batch = require("../models/Batch");
const uploadToCloudinary = require("../utils/uploadToCloudinary");
const { notify } = require("../services/notificationService");

/* =====================================================
   CHECK DOUBT STUDENT BATCH STATUS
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
   CHECK DOUBT ACCESS
===================================================== */

const checkDoubtAccess = (doubt, user) => {
  if (user.role === "ADMIN") return true;

  if (
    user.role === "STUDENT" &&
    doubt.studentId.toString() === user._id.toString()
  ) {
    return true;
  }

  if (
    user.role === "TEACHER" &&
    doubt.assignedTeacher &&
    doubt.assignedTeacher.toString() === user._id.toString()
  ) {
    return true;
  }

  return false;
};

/* =====================================================
   GET CONVERSATION
   HISTORICAL MESSAGES REMAIN READABLE
===================================================== */

const getConversationMessages = async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid doubt ID",
      });
    }

    const doubt = await Doubt.findById(id);

    if (!doubt) {
      return res.status(404).json({
        success: false,
        message: "Doubt not found",
      });
    }

    if (!checkDoubtAccess(doubt, req.user)) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to access this conversation",
      });
    }

    const notificationReadThrough = new Date().toISOString();

    await doubt.populate(
      "replies.senderId",
      "name email role avatar"
    );

    const currentMessages = await DoubtMessage.find({
      doubtId: id,
    })
      .populate("senderId", "name email role avatar")
      .sort({ createdAt: 1, _id: 1 })
      .lean();

    const legacyMessages = (doubt.replies || []).map((reply) => {
      const legacyAttachments = (
        reply.attachments || []
      ).filter((url) => {
        if (typeof url !== "string") return false;

        try {
          return ["http:", "https:"].includes(
            new URL(url).protocol
          );
        } catch {
          return false;
        }
      });

      return {
        _id: `legacy:${reply._id}`,
        doubtId: doubt._id,
        senderId: reply.senderId || null,
        senderRole: reply.senderId?.role || "",
        message: reply.message || "",
        attachment: null,
        legacyAttachments,
        createdAt: reply.createdAt || null,
      };
    });

    const messages = [
      ...legacyMessages,
      ...currentMessages,
    ].sort((a, b) => {
      const firstTime = a.createdAt
        ? new Date(a.createdAt).getTime()
        : 0;

      const secondTime = b.createdAt
        ? new Date(b.createdAt).getTime()
        : 0;

      return firstTime - secondTime;
    });

    return res.status(200).json({
      success: true,
      messages,
      notificationReadThrough,
    });
  } catch (error) {
    console.error("Get Conversation Messages Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch conversation messages",
    });
  }
};

/* =====================================================
   SEND MESSAGE
   ACTIVE BATCH ONLY
===================================================== */

const sendMessage = async (req, res) => {
  try {
    const { id } = req.params;
    const { message } = req.body;

    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid doubt ID",
      });
    }

    const doubt = await Doubt.findById(id);

    if (!doubt) {
      return res.status(404).json({
        success: false,
        message: "Doubt not found",
      });
    }

    if (!checkDoubtAccess(doubt, req.user)) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to reply to this doubt",
      });
    }

    /* BLOCK MESSAGES FOR INACTIVE / COMPLETED BATCHES */

    const isActiveBatch = await isStudentBatchActive(
      doubt.studentId
    );

    if (!isActiveBatch) {
      return res.status(403).json({
        success: false,
        message:
          "Messaging is disabled for doubts belonging to completed or inactive batches.",
      });
    }

    if (doubt.status === "RESOLVED") {
      return res.status(400).json({
        success: false,
        message: "Resolved doubts cannot receive new messages",
      });
    }

    const trimmedMessage =
      typeof message === "string" ? message.trim() : "";

    if (!trimmedMessage && !req.file) {
      return res.status(400).json({
        success: false,
        message: "Message or attachment is required",
      });
    }

    let attachment = null;

    if (req.file) {
      const file = req.file;

      let attachmentType = "file";

      if (file.mimetype.startsWith("image/")) {
        attachmentType = "image";
      } else if (file.mimetype.startsWith("video/")) {
        attachmentType = "video";
      } else if (file.mimetype.startsWith("audio/")) {
        attachmentType = "audio";
      }

      const uploadedFile = await uploadToCloudinary(
        file.buffer,
        {
          resource_type: "auto",
        }
      );

      attachment = {
        type: attachmentType,
        url: uploadedFile.secure_url,
        filename: file.originalname,
        mimeType: file.mimetype,
        size: file.size,
      };
    }

    const newMessage = await DoubtMessage.create({
      doubtId: doubt._id,
      senderId: req.user._id,
      senderRole: req.user.role,
      message: trimmedMessage,
      attachment,
    });

    if (doubt.status === "PENDING") {
      doubt.status = "IN_PROGRESS";
      await doubt.save();
    }

    await newMessage.populate(
      "senderId",
      "name email role avatar"
    );

    await notify("DOUBT_MESSAGE", {
      actor: req.user._id,
      entity: doubt,
      eventId: newMessage._id,
    });

    return res.status(201).json({
      success: true,
      message: "Message sent successfully",
      data: newMessage,
    });
  } catch (error) {
    console.error("Send Message Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to send message",
    });
  }
};

/* =====================================================
   DELETE MESSAGE
   ACTIVE BATCH ONLY
===================================================== */

const deleteMessage = async (req, res) => {
  try {
    const { id, messageId } = req.params;

    if (
      !mongoose.isValidObjectId(id) ||
      !mongoose.isValidObjectId(messageId)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid doubt or message ID",
      });
    }

    const doubt = await Doubt.findById(id);

    if (!doubt) {
      return res.status(404).json({
        success: false,
        message: "Doubt not found",
      });
    }

    /* VERIFY CONVERSATION ACCESS */

    if (!checkDoubtAccess(doubt, req.user)) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to access this conversation",
      });
    }

    /* PRESERVE HISTORICAL MESSAGES */

    const isActiveBatch = await isStudentBatchActive(
      doubt.studentId
    );

    if (!isActiveBatch) {
      return res.status(403).json({
        success: false,
        message:
          "Messages cannot be deleted from completed or inactive batch conversations.",
      });
    }

    /* FIND MESSAGE BELONGING TO THIS DOUBT */

    const message = await DoubtMessage.findOne({
      _id: messageId,
      doubtId: doubt._id,
    });

    if (!message) {
      return res.status(404).json({
        success: false,
        message: "Message not found",
      });
    }

    /* ONLY ORIGINAL SENDER CAN DELETE */

    if (
      message.senderId.toString() !== req.user._id.toString()
    ) {
      return res.status(403).json({
        success: false,
        message: "You can only delete your own messages",
      });
    }

    await DoubtMessage.deleteOne({
      _id: message._id,
      doubtId: doubt._id,
      senderId: req.user._id,
    });

    return res.status(200).json({
      success: true,
      message: "Message deleted successfully",
      messageId,
    });
  } catch (error) {
    console.error("Delete Doubt Message Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to delete message",
    });
  }
};

/* =====================================================
   EXPORTS
===================================================== */

module.exports = {
  getConversationMessages,
  sendMessage,
  deleteMessage,
};
