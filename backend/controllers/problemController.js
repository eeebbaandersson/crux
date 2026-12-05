const problemService = require('../services/problemService');
const { s3Client } = require('../config/s3.js');
const { PutObjectCommand, DeleteObjectCommand } = require('@aws-sdk/client-s3');

const extractFilenameFromUrl = (imageUrl) => {
    if (!imageUrl || typeof imageUrl !== 'string') return null;
    const match = imageUrl.match(/\/api\/images\/([^/?#]+)/);
    return match ? match[1] : null;
};

const deleteImageFromBucket = async (imageUrl) => {
    const filename = extractFilenameFromUrl(imageUrl);
    if (!filename || !process.env.S3_BUCKET_NAME) return;

    await s3Client.send(new DeleteObjectCommand({
        Bucket: process.env.S3_BUCKET_NAME,
        Key: filename,
    }));
};
exports.getProblems = async (req, res) => {
  try {
    const { sessionId, userId } = req.params;

    if (sessionId) {
      const problems = await problemService.getProblemsBySessionId(sessionId);
      return res.json(problems);
    }

    if (userId) {
      const problems = await problemService.getProblemsByUserId(userId);
      return res.json(problems);
    }

    return res
      .status(400)
      .json({ error: "Minst sessionId eller userId krävs." });
  } catch (error) {
    console.error("Error fetching problems:", error);
    res.status(500).json({ error: "Kunde inte hämta problem." });
  }
};

exports.createProblem = async (req, res) => {
  try {
    const { sessionId, userId } = req.params;
    const { style, grade } = req.body;

    if (!style?.trim() || !grade?.trim()) {
      return res.status(400).json({
        error: 'Fields "style" and "grade" need to be filled in.',
      });
    }
    const newProblem = await problemService.logNewProblem(
      { sessionId, userId },
      req.body,
    );
    return res.status(201).json(newProblem);
  } catch (error) {
    if (error.code === "23503") {
      return res.status(404).json({ error: "Session not found." });
    }
    return res.status(500).json({ error: error.message });
  }
};

exports.getProblemById = async (req, res) => {
  try {
    const { sessionId, userId, id } = req.params;
    const problem = await problemService.getProblemById(id, {
      sessionId,
      userId,
    });

    if (!problem) {
      return res
        .status(404)
        .json({ message: "Problem not found or unauthorized." });
    }
    return res.json(problem);
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
};

exports.updateProblem = async (req, res) => {
  try {
    const { sessionId, userId, id } = req.params;
    const problemData = req.body;
    const { style, grade } = problemData;

    if (!style?.trim() || !grade?.trim()) {
      return res.status(400).json({
        error: 'Fields "style" and "grade" cannot be empty.',
      });
    }

    // Skicka med både id, sessionId/userId och datan till servicen
    const updatedProblem = await problemService.updateProblem(
      id,
      { sessionId, userId },
      problemData,
    );

    if (!updatedProblem) {
      return res
        .status(404)
        .json({ message: "Problem not found or unauthorized." });
    }

    return res.json({
      message: "Problem has been updated.",
      result: updatedProblem,
    });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
};

exports.deleteProblem = async (req, res) => {
  try {
    const { sessionId, userId, id } = req.params;
    const existingProblem = await problemService.getProblemById(id, {
      sessionId,
      userId,
    });

    if (!existingProblem) {
      return res
        .status(404)
        .json({ message: "Problem not found or unauthorized." });
    }

    const isDeleted = await problemService.deleteProblem(id, {
      sessionId,
      userId,
    });
    if (!isDeleted) {
      return res
        .status(404)
        .json({ message: "Problem not found or unauthorized." });
    }

    if (existingProblem.image_url) {
      try {
        await deleteImageFromBucket(existingProblem.image_url);
      } catch (cleanupError) {
        console.warn(
          "Could not delete image from MinIO:",
          cleanupError.message,
        );
      }
    }

    return res.json({ message: "Problem has been deleted." });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
};

exports.uploadProblemImage = async (req, res) => {
  try {
    if (!req.processedFile) {
      return res
        .status(400)
        .json({
          status: "error",
          message: "No image added or invalid format provided.",
        });
    }

    const { sessionId, userId, id } = req.params;
    const { buffer, filename, mimetype } = req.processedFile;

    const existingProblem = await problemService.getProblemById(id, {
      sessionId,
      userId,
    });
    if (!existingProblem) {
      return res.status(404).json({
        status: "error",
        message: "Could not find bouldering problem.",
      });
    }

    // Upload image to MinIO / S3
    const uploadParams = {
      Bucket: process.env.S3_BUCKET_NAME,
      Key: filename,
      Body: buffer,
      ContentType: mimetype,
    };

    await s3Client.send(new PutObjectCommand(uploadParams));

    // Create public URL
    const fileUrl = `/api/images/${filename}`;
    const updateProblem = await problemService.updateProblemImage(id, fileUrl);

    // Removes old image from MinIO after the new image is saved
    if (existingProblem.image_url && existingProblem.image_url !== fileUrl) {
      try {
        await deleteImageFromBucket(existingProblem.image_url);
      } catch (cleanupError) {
        console.warn(
          "Could not delete old image from MinIO:",
          cleanupError.message,
        );
      }
    }

    res.status(200).json({
      status: "success",
      message: "Image has been uploaded and saved!",
      problem: updateProblem,
    });
  } catch (error) {
    console.error("Error during image upload", error);
    res
      .status(500)
      .json({
        status: "error",
        message: "Could not upload current image: " + error.message,
      });
  }
};

exports.deleteProblemImage = async (req, res) => {
  try {
    const { sessionId, userId, id } = req.params;
    const problem = await problemService.getProblemById(id, {
      sessionId,
      userId,
    });

    if (!problem) {
      return res
        .status(404)
        .json({ message: "Problem not found or unauthorized." });
    }

    if (problem.image_url) {
      await deleteImageFromBucket(problem.image_url);
    }

    const updatedProblem = await problemService.updateProblemImage(id, null);

    return res.json({
      message: "Problem image has been deleted.",
      problem: updatedProblem,
    });
  } catch (error) {
    console.error("Error deleting problem image:", error);
    return res.status(500).json({ error: error.message });
  }
};
