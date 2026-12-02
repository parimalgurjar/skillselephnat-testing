
const Announcement = require("../models/Announcement");
const mongoose = require("mongoose");
const Batch = require("../models/Batch");
const { notify } = require("../services/notificationService");

// =====================================================
// GET ALL ANNOUNCEMENTS - ADMIN
// =====================================================

const getAnnouncements = async (req, res) => {
  try {
    const announcements = await Announcement.find()
      .populate("createdBy", "name email")
      .populate(
        "batchId",
        "name code batchTiming startTime endTime status"
      )
      .sort({ pinned: -1, createdAt: -1 })
      .lean();

    return res.status(200).json({
      success: true,
      count: announcements.length,
      announcements,
    });
  } catch (error) {
    console.error("Get Announcements Error:", error);

    return res.status(500).json({
      success: false,
      message: "Server error while fetching announcements",
    });
  }
};

// =====================================================
// GET STUDENT ANNOUNCEMENTS
// =====================================================

const getStudentAnnouncements = async (req, res) => {
  try {
    const User = require("../models/User");

    const student = await User.findOne({
      _id: req.user._id,
      role: "STUDENT",
      isActive: true,
    })
      .select("batchId")
      .lean();

    if (!student) {
      return res.status(404).json({
        success: false,
        message: "Student not found or inactive",
      });
    }

    const announcements = await Announcement.find({
      status: "PUBLISHED",

      audience: {
        $in: ["EVERYONE", "STUDENTS"],
      },

      // null batchId = all batches
      // matching batchId = selected batch only
      $or: [
        { batchId: null },
        { batchId: student.batchId },
      ],
    })
      .populate("createdBy", "name")
      .populate(
        "batchId",
        "name code batchTiming startTime endTime"
      )
      .sort({ pinned: -1, createdAt: -1 })
      .lean();

    return res.status(200).json({
      success: true,
      count: announcements.length,
      announcements,
    });
  } catch (error) {
    console.error("Get Student Announcements Error:", error);

    return res.status(500).json({
      success: false,
      message: "Server error while fetching announcements",
    });
  }
};

// =====================================================
// CREATE ANNOUNCEMENT - ADMIN
// =====================================================

const createAnnouncement = async (req, res) => {
  try {
    const {
      title,
      description,
      audience,
      batchId,
      priority,
      pinned,
      status,
    } = req.body;

    // TITLE VALIDATION

    if (
      typeof title !== "string" ||
      !title.trim()
    ) {
      return res.status(400).json({
        success: false,
        message: "Title is required",
      });
    }

    // DESCRIPTION VALIDATION

    if (
      typeof description !== "string" ||
      !description.trim()
    ) {
      return res.status(400).json({
        success: false,
        message: "Description is required",
      });
    }

    // ENUM VALIDATION

    const validAudiences = [
      "STUDENTS",
      "TEACHERS",
      "EVERYONE",
    ];

    const validPriorities = [
      "NORMAL",
      "IMPORTANT",
      "URGENT",
    ];

    const validStatuses = [
      "PUBLISHED",
      "DRAFT",
    ];

    if (
      audience !== undefined &&
      !validAudiences.includes(audience)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid audience",
      });
    }

    if (
      priority !== undefined &&
      !validPriorities.includes(priority)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid priority",
      });
    }

    if (
      status !== undefined &&
      !validStatuses.includes(status)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid announcement status",
      });
    }

    const finalAudience = audience || "EVERYONE";

    // =================================================
    // BATCH VALIDATION
    // =================================================

    let validBatchId = null;

    // Batch restriction applies only to STUDENTS.
    // Empty batchId means all students across all batches.

    if (finalAudience === "STUDENTS" && batchId) {
      if (!mongoose.Types.ObjectId.isValid(batchId)) {
        return res.status(400).json({
          success: false,
          message: "Invalid batch ID",
        });
      }

      const batch = await Batch.findOne({
        _id: batchId,
        status: "ACTIVE",
      }).select("_id");

      if (!batch) {
        return res.status(404).json({
          success: false,
          message: "Selected batch not found or inactive",
        });
      }

      validBatchId = batch._id;
    }

    // =================================================
    // CREATE
    // =================================================

    const announcement = await Announcement.create({
      title: title.trim(),
      description: description.trim(),

      audience: finalAudience,

      batchId: validBatchId,

      priority: priority || "NORMAL",

      pinned:
        typeof pinned === "boolean"
          ? pinned
          : false,

      status: status || "PUBLISHED",

      createdBy: req.user._id,
    });

    await notify("ANNOUNCEMENT", {
      actor: req.user._id,
      entity: announcement,
    });

    return res.status(201).json({
      success: true,
      message: "Announcement created successfully",
      announcement,
    });
  } catch (error) {
    console.error("Create Announcement Error:", error);

    return res.status(500).json({
      success: false,
      message: "Server error while creating announcement",
    });
  }
};

// =====================================================
// UPDATE ANNOUNCEMENT - ADMIN
// =====================================================

const updateAnnouncement = async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid announcement ID",
      });
    }

    const announcement = await Announcement.findById(id);

    if (!announcement) {
      return res.status(404).json({
        success: false,
        message: "Announcement not found",
      });
    }

    // TITLE

    if (req.body.title !== undefined) {
      if (
        typeof req.body.title !== "string" ||
        !req.body.title.trim()
      ) {
        return res.status(400).json({
          success: false,
          message: "Title cannot be empty",
        });
      }

      announcement.title = req.body.title.trim();
    }

    // DESCRIPTION

    if (req.body.description !== undefined) {
      if (
        typeof req.body.description !== "string" ||
        !req.body.description.trim()
      ) {
        return res.status(400).json({
          success: false,
          message: "Description cannot be empty",
        });
      }

      announcement.description =
        req.body.description.trim();
    }

    // AUDIENCE VALIDATION

    if (req.body.audience !== undefined) {
      const validAudiences = [
        "STUDENTS",
        "TEACHERS",
        "EVERYONE",
      ];

      if (!validAudiences.includes(req.body.audience)) {
        return res.status(400).json({
          success: false,
          message: "Invalid audience",
        });
      }

      announcement.audience = req.body.audience;
    }

    // =================================================
    // BATCH VALIDATION / UPDATE
    // =================================================

    const targetAudience =
      req.body.audience !== undefined
        ? req.body.audience
        : announcement.audience;

    // Teachers and Everyone do not need batch restriction.

    if (
      ["TEACHERS", "EVERYONE"].includes(targetAudience)
    ) {
      announcement.batchId = null;
    } else if (req.body.batchId !== undefined) {
      // Empty batchId = all students across all batches.

      if (!req.body.batchId) {
        announcement.batchId = null;
      } else {
        if (
          !mongoose.Types.ObjectId.isValid(
            req.body.batchId
          )
        ) {
          return res.status(400).json({
            success: false,
            message: "Invalid batch ID",
          });
        }

        const batch = await Batch.findOne({
          _id: req.body.batchId,
          status: "ACTIVE",
        }).select("_id");

        if (!batch) {
          return res.status(404).json({
            success: false,
            message: "Selected batch not found or inactive",
          });
        }

        announcement.batchId = batch._id;
      }
    }

    // PRIORITY VALIDATION

    if (req.body.priority !== undefined) {
      const validPriorities = [
        "NORMAL",
        "IMPORTANT",
        "URGENT",
      ];

      if (
        !validPriorities.includes(req.body.priority)
      ) {
        return res.status(400).json({
          success: false,
          message: "Invalid priority",
        });
      }

      announcement.priority = req.body.priority;
    }

    // STATUS VALIDATION

    if (req.body.status !== undefined) {
      const validStatuses = [
        "PUBLISHED",
        "DRAFT",
      ];

      if (
        !validStatuses.includes(req.body.status)
      ) {
        return res.status(400).json({
          success: false,
          message: "Invalid announcement status",
        });
      }

      announcement.status = req.body.status;
    }

    // PINNED

    if (typeof req.body.pinned === "boolean") {
      announcement.pinned = req.body.pinned;
    }

    // SAVE

    await announcement.save();

    await notify("ANNOUNCEMENT", {
      actor: req.user._id,
      entity: announcement,
    });

    return res.status(200).json({
      success: true,
      message: "Announcement updated successfully",
      announcement,
    });
  } catch (error) {
    console.error("Update Announcement Error:", error);

    return res.status(500).json({
      success: false,
      message: "Server error while updating announcement",
    });
  }
};

// =====================================================
// DELETE ANNOUNCEMENT
// =====================================================

const deleteAnnouncement = async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid announcement ID",
      });
    }

    const announcement = await Announcement.findById(id);

    if (!announcement) {
      return res.status(404).json({
        success: false,
        message: "Announcement not found",
      });
    }

    await announcement.deleteOne();

    return res.status(200).json({
      success: true,
      message: "Announcement deleted successfully",
    });
  } catch (error) {
    console.error("Delete Announcement Error:", error);

    return res.status(500).json({
      success: false,
      message: "Server error while deleting announcement",
    });
  }
};

// =====================================================
// TOGGLE PIN ANNOUNCEMENT
// =====================================================

const togglePinAnnouncement = async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid announcement ID",
      });
    }

    const announcement = await Announcement.findById(id);

    if (!announcement) {
      return res.status(404).json({
        success: false,
        message: "Announcement not found",
      });
    }

    announcement.pinned = !announcement.pinned;

    await announcement.save();

    return res.status(200).json({
      success: true,

      message: announcement.pinned
        ? "Announcement pinned successfully"
        : "Announcement unpinned successfully",

      announcement,
    });
  } catch (error) {
    console.error("Toggle Pin Announcement Error:", error);

    return res.status(500).json({
      success: false,
      message: "Server error while updating announcement",
    });
  }
};

// =====================================================
// GET MY ANNOUNCEMENTS
// =====================================================

const getMyAnnouncements = async (req, res) => {
  try {
    const announcements = await Announcement.find({
      $or: [
        {
          createdBy: req.user._id,
        },
        {
          status: "PUBLISHED",
          audience: {
            $in: ["TEACHERS", "EVERYONE"],
          },
        },
      ],
    })
      .populate(
        "batchId",
        "name code batchTiming startTime endTime status"
      )
      .sort({ pinned: -1, createdAt: -1 })
      .lean();

    return res.status(200).json({
      success: true,
      count: announcements.length,
      announcements,
    });
  } catch (error) {
    console.error("Get My Announcements Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch your announcements",
    });
  }
};

// =====================================================
// CREATE TEACHER ANNOUNCEMENT
// =====================================================

const createTeacherAnnouncement = async (req, res) => {
  try {
    const {
      title,
      description,
      batchId,
      pinned,
      priority,
    } = req.body;

    // TITLE

    if (
      typeof title !== "string" ||
      !title.trim()
    ) {
      return res.status(400).json({
        success: false,
        message: "Title is required",
      });
    }

    // DESCRIPTION

    if (
      typeof description !== "string" ||
      !description.trim()
    ) {
      return res.status(400).json({
        success: false,
        message: "Description is required",
      });
    }

    // PRIORITY

    const validPriorities = [
      "NORMAL",
      "IMPORTANT",
      "URGENT",
    ];

    if (
      priority !== undefined &&
      !validPriorities.includes(priority)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid priority",
      });
    }

    // BATCH VALIDATION

    let validBatchId = null;

    if (batchId) {
      if (!mongoose.Types.ObjectId.isValid(batchId)) {
        return res.status(400).json({
          success: false,
          message: "Invalid batch ID",
        });
      }

      const batch = await Batch.findById(batchId);

if (!batch) {
  return res.status(404).json({
    success: false,
    message: "Selected batch not found",
  });
}

if (batch.status !== "ACTIVE") {
  return res.status(403).json({
    success: false,
    message: "Announcements cannot be created for inactive or completed batches.",
  });
}

validBatchId = batch._id;
    }

    // CREATE

    const announcement = await Announcement.create({
      title: title.trim(),

      description: description.trim(),

      audience: "STUDENTS",

      batchId: validBatchId,

      priority: priority || "NORMAL",

      pinned:
        typeof pinned === "boolean"
          ? pinned
          : false,

      status: "PUBLISHED",

      createdBy: req.user._id,
    });

    // POPULATE RESPONSE

    await announcement.populate([
      {
        path: "batchId",
        select: "name code batchTiming startTime endTime",
      },
      {
        path: "createdBy",
        select: "name",
      },
    ]);

    await notify("ANNOUNCEMENT", {
      actor: req.user._id,
      entity: announcement,
    });

    return res.status(201).json({
      success: true,
      message: "Announcement created successfully",
      announcement,
    });
  } catch (error) {
    console.error("Create Teacher Announcement Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to create announcement",
    });
  }
};

// =====================================================
// EXPORTS
// =====================================================

module.exports = {
  getAnnouncements,
  getStudentAnnouncements,
  getMyAnnouncements,
  createAnnouncement,
  createTeacherAnnouncement,
  updateAnnouncement,
  deleteAnnouncement,
  togglePinAnnouncement,
};
