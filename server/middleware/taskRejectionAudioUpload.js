const multer = require("multer");

const storage = multer.memoryStorage();

const upload = multer({
  storage,
  limits: {
    fileSize: 15 * 1024 * 1024,
    files: 1,
  },
  fileFilter: (req, file, cb) => {
    const allowedTypes = [
      "audio/webm",
      "audio/ogg",
      "audio/mpeg",
      "audio/mp3",
      "audio/mp4",
      "audio/x-m4a",
      "audio/m4a",
      "audio/wav",
      "audio/x-wav",
      "audio/aac",
    ];

    if (!allowedTypes.includes(file.mimetype)) {
      const error = new Error("Unsupported audio format");
      error.statusCode = 400;
      return cb(error);
    }

    cb(null, true);
  },
});

module.exports = upload;