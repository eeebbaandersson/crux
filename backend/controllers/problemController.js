const problemService = require('../services/problemService');
const { s3Client } = require('../config/s3.js');
const { PutObjectCommand, DeleteObjectCommand } = require('@aws-sdk/client-s3');

const SERVER_IMAGE_KEY_REGEX =
  /^problem-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$/i;

const sanitizeProblemPayload = (body = {}) => {
  const { image_url, imageUrl, ...safeFields } = body;
  return safeFields;
};

const extractFilenameFromUrl = (imageUrl) => {
  if (!imageUrl || typeof imageUrl !== 'string') return null;
  const match = imageUrl.match(/^\/api\/images\/([^/?#]+)$/);
  if (!match) return null;

  const filename = match[1];
  return SERVER_IMAGE_KEY_REGEX.test(filename) ? filename : null;
};

const isImageReferencedByAnotherProblem = async (imageUrl, excludeProblemId) => {
  if (!imageUrl || typeof problemService.getProblemsByImageUrl !== 'function') {
    return false;
  }
  const matchingProblems = await problemService.getProblemsByImageUrl(imageUrl);
  return matchingProblems.some(
    (p) => String(p.id) !== String(excludeProblemId)
  );
};

const deleteImageFromBucket = async (imageUrl, problemId) => {
  const filename = extractFilenameFromUrl(imageUrl);
  if (!filename || !process.env.S3_BUCKET_NAME) return;

  const sharedElsewhere = await isImageReferencedByAnotherProblem(
    imageUrl,
    problemId
  );
  if (sharedElsewhere) {
    console.warn(
      `Skipping bucket delete for ${filename}: image_url is referenced by another problem.`
    );
    return;
  }

  await s3Client.send(
    new DeleteObjectCommand({
      Bucket: process.env.S3_BUCKET_NAME,
      Key: filename,
    })
  );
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
      .json({ error: 'Minst sessionId eller userId krävs.' });
  } catch (error) {
    console.error('Error fetching problems:', error);
    res.status(500).json({ error: 'Kunde inte hämta problem.' });
  }
};

exports.createProblem = async (req, res) => {
  try {
    const { sessionId, userId } = req.params;
    const safePayload = sanitizeProblemPayload(req.body);
    const { style, grade } = safePayload;

    if (!style?.trim() || !grade?.trim()) {
      return res.status(400).json({
        error: 'Fields "style" and "grade" need to be filled in.',
      });
    }

    const newProblem = await problemService.logNewProblem(
      { sessionId, userId },
      safePayload
    );
    return res.status(201).json(newProblem);
  } catch (error) {
    if (error.code === '23503') {
      return res.status(404).json({ error: 'Session not found.' });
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
        .json({ message: 'Problem not found or unauthorized.' });
    }
    return res.json(problem);
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
};

exports.updateProblem = async (req, res) => {
  try {
    const { sessionId, userId, id } = req.params;
    const safePayload = sanitizeProblemPayload(req.body);
    const { style, grade } = safePayload;

    if (!style?.trim() || !grade?.trim()) {
      return res.status(400).json({
        error: 'Fields "style" and "grade" cannot be empty.',
      });
    }

    const updatedProblem = await problemService.updateProblem(
      id,
      { sessionId, userId },
      safePayload
    );

    if (!updatedProblem) {
      return res
        .status(404)
        .json({ message: 'Problem not found or unauthorized.' });
    }

    return res.json({
      message: 'Problem has been updated.',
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
        .json({ message: 'Problem not found or unauthorized.' });
    }

    const isDeleted = await problemService.deleteProblem(id, {
      sessionId,
      userId,
    });
    if (!isDeleted) {
      return res
        .status(404)
        .json({ message: 'Problem not found or unauthorized.' });
    }

    if (existingProblem.image_url) {
      try {
        await deleteImageFromBucket(existingProblem.image_url, id);
      } catch (cleanupError) {
        console.warn(
          'Could not delete image from MinIO:',
          cleanupError.message
        );
      }
    }

    return res.json({ message: 'Problem has been deleted.' });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
};

exports.uploadProblemImage = async (req, res) => {
  try {
    if (!req.processedFile) {
      return res.status(400).json({
        status: 'error',
        message: 'No image added or invalid format provided.',
      });
    }

    const { sessionId, userId, id } = req.params;
    const { buffer, filename, mimetype } = req.processedFile;

    if (!SERVER_IMAGE_KEY_REGEX.test(filename)) {
      return res.status(400).json({
        status: 'error',
        message: 'Invalid generated image key.',
      });
    }

    const existingProblem = await problemService.getProblemById(id, {
      sessionId,
      userId,
    });
    if (!existingProblem) {
      return res.status(404).json({
        status: 'error',
        message: 'Could not find bouldering problem.',
      });
    }

    const uploadParams = {
      Bucket: process.env.S3_BUCKET_NAME,
      Key: filename,
      Body: buffer,
      ContentType: mimetype,
    };

    await s3Client.send(new PutObjectCommand(uploadParams));

    const fileUrl = `/api/images/${filename}`;
    const updatedProblem = await problemService.updateProblemImage(id, fileUrl);

    if (existingProblem.image_url && existingProblem.image_url !== fileUrl) {
      try {
        await deleteImageFromBucket(existingProblem.image_url, id);
      } catch (cleanupError) {
        console.warn(
          'Could not delete old image from MinIO:',
          cleanupError.message
        );
      }
    }

    res.status(200).json({
      status: 'success',
      message: 'Image has been uploaded and saved!',
      problem: updatedProblem,
    });
  } catch (error) {
    console.error('Error during image upload', error);
    res.status(500).json({
      status: 'error',
      message: 'Could not upload current image: ' + error.message,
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
        .json({ message: 'Problem not found or unauthorized.' });
    }

    if (problem.image_url) {
      await deleteImageFromBucket(problem.image_url, id);
    }

    const updatedProblem = await problemService.updateProblemImage(id, null);

    return res.json({
      message: 'Problem image has been deleted.',
      problem: updatedProblem,
    });
  } catch (error) {
    console.error('Error deleting problem image:', error);
    return res.status(500).json({ error: error.message });
  }
};