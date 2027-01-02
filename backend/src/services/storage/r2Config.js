// Cloudflare R2 configuration, object-key prefix mapping, and category rules.
// Credentials are read strictly from environment variables on the backend.
// Never hardcode secrets or expose them to browser/mobile bundles.

export const STORAGE_PREFIXES = Object.freeze({
  profile_avatar: "profiles/avatars",
  profile_cover: "profiles/covers",
  social_post: "social/posts",
  social_video: "social/videos",
  social_attachment: "social/attachments",
  article_cover: "articles/covers",
  article_attachment: "articles/attachments",
  article_content: "articles/content",
  messaging_image: "messaging/images",
  messaging_audio: "messaging/audio",
  messaging_document: "messaging/documents",
  library_textbook: "library/textbooks",
  library_case: "library/cases",
  library_legislation: "library/legislation",
  library_past_question: "library/past-questions",
  exam_question: "examinations/questions",
  exam_answer_script: "examinations/answer-scripts",
  exam_submission: "examinations/submissions",
  audio_lesson: "audio-lessons",
  generated_document: "generated-documents",
  processing: "processing",
  coach_post_image: "coach/post-images",
  coach_tutor_document: "coach/tutor-documents",
  coach_study_attachment: "coach/study-attachments"
});

const IMAGE_MIMES = Object.freeze([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif"
]);

const VIDEO_MIMES = Object.freeze([
  "video/mp4",
  "video/webm",
  "video/quicktime"
]);

const AUDIO_MIMES = Object.freeze([
  "audio/mpeg",
  "audio/mp4",
  "audio/ogg",
  "audio/webm",
  "audio/wav"
]);

const DOC_MIMES = Object.freeze([
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/msword",
  "text/plain"
]);

const MB = 1024 * 1024;

export const CATEGORY_RULES = Object.freeze({
  profile_avatar: {
    prefix: STORAGE_PREFIXES.profile_avatar,
    allowedMimeTypes: IMAGE_MIMES,
    maxBytes: 5 * MB,
    defaultVisibility: "public"
  },
  profile_cover: {
    prefix: STORAGE_PREFIXES.profile_cover,
    allowedMimeTypes: IMAGE_MIMES,
    maxBytes: 8 * MB,
    defaultVisibility: "public"
  },
  social_post: {
    prefix: STORAGE_PREFIXES.social_post,
    allowedMimeTypes: IMAGE_MIMES,
    maxBytes: 10 * MB,
    defaultVisibility: "public"
  },
  social_video: {
    prefix: STORAGE_PREFIXES.social_video,
    allowedMimeTypes: VIDEO_MIMES,
    maxBytes: 100 * MB,
    defaultVisibility: "public"
  },
  social_attachment: {
    prefix: STORAGE_PREFIXES.social_attachment,
    allowedMimeTypes: [...IMAGE_MIMES, ...DOC_MIMES],
    maxBytes: 25 * MB,
    defaultVisibility: "public"
  },
  article_cover: {
    prefix: STORAGE_PREFIXES.article_cover,
    allowedMimeTypes: IMAGE_MIMES,
    maxBytes: 8 * MB,
    defaultVisibility: "public"
  },
  article_attachment: {
    prefix: STORAGE_PREFIXES.article_attachment,
    allowedMimeTypes: [...IMAGE_MIMES, ...DOC_MIMES],
    maxBytes: 25 * MB,
    defaultVisibility: "public"
  },
  article_content: {
    prefix: STORAGE_PREFIXES.article_content,
    allowedMimeTypes: ["text/markdown", "text/plain"],
    maxBytes: 200 * 1024,
    defaultVisibility: "private"
  },
  messaging_image: {
    prefix: STORAGE_PREFIXES.messaging_image,
    allowedMimeTypes: IMAGE_MIMES,
    maxBytes: 10 * MB,
    defaultVisibility: "private"
  },
  messaging_audio: {
    prefix: STORAGE_PREFIXES.messaging_audio,
    allowedMimeTypes: AUDIO_MIMES,
    maxBytes: 15 * MB,
    defaultVisibility: "private"
  },
  messaging_document: {
    prefix: STORAGE_PREFIXES.messaging_document,
    allowedMimeTypes: DOC_MIMES,
    maxBytes: 10 * MB,
    defaultVisibility: "private"
  },
  library_textbook: {
    prefix: STORAGE_PREFIXES.library_textbook,
    allowedMimeTypes: DOC_MIMES,
    maxBytes: 100 * MB,
    defaultVisibility: "private"
  },
  library_case: {
    prefix: STORAGE_PREFIXES.library_case,
    allowedMimeTypes: [...DOC_MIMES, ...IMAGE_MIMES],
    maxBytes: 50 * MB,
    defaultVisibility: "public"
  },
  library_legislation: {
    prefix: STORAGE_PREFIXES.library_legislation,
    allowedMimeTypes: DOC_MIMES,
    maxBytes: 50 * MB,
    defaultVisibility: "private"
  },
  library_past_question: {
    prefix: STORAGE_PREFIXES.library_past_question,
    allowedMimeTypes: [...DOC_MIMES, ...IMAGE_MIMES],
    maxBytes: 25 * MB,
    defaultVisibility: "private"
  },
  exam_question: {
    prefix: STORAGE_PREFIXES.exam_question,
    allowedMimeTypes: [...IMAGE_MIMES, ...DOC_MIMES],
    maxBytes: 25 * MB,
    defaultVisibility: "private"
  },
  exam_answer_script: {
    prefix: STORAGE_PREFIXES.exam_answer_script,
    allowedMimeTypes: [...IMAGE_MIMES, ...DOC_MIMES],
    maxBytes: 25 * MB,
    defaultVisibility: "private"
  },
  exam_submission: {
    prefix: STORAGE_PREFIXES.exam_submission,
    allowedMimeTypes: [...IMAGE_MIMES, ...DOC_MIMES],
    maxBytes: 25 * MB,
    defaultVisibility: "private"
  },
  audio_lesson: {
    prefix: STORAGE_PREFIXES.audio_lesson,
    allowedMimeTypes: AUDIO_MIMES,
    maxBytes: 50 * MB,
    defaultVisibility: "private"
  },
  generated_document: {
    prefix: STORAGE_PREFIXES.generated_document,
    allowedMimeTypes: DOC_MIMES,
    maxBytes: 25 * MB,
    defaultVisibility: "private"
  },
  processing: {
    prefix: STORAGE_PREFIXES.processing,
    allowedMimeTypes: [...IMAGE_MIMES, ...DOC_MIMES, ...AUDIO_MIMES, ...VIDEO_MIMES],
    maxBytes: 100 * MB,
    defaultVisibility: "private"
  },
  // Study Coach / Tutor community media: public feed images, private tutor
  // application documents and subscriber-only study-material attachments.
  coach_post_image: {
    prefix: STORAGE_PREFIXES.coach_post_image,
    allowedMimeTypes: IMAGE_MIMES,
    maxBytes: 10 * MB,
    defaultVisibility: "public"
  },
  coach_tutor_document: {
    prefix: STORAGE_PREFIXES.coach_tutor_document,
    allowedMimeTypes: [...DOC_MIMES, ...IMAGE_MIMES],
    maxBytes: 25 * MB,
    defaultVisibility: "private"
  },
  coach_study_attachment: {
    prefix: STORAGE_PREFIXES.coach_study_attachment,
    allowedMimeTypes: [...DOC_MIMES, ...IMAGE_MIMES],
    maxBytes: 50 * MB,
    defaultVisibility: "private"
  }
});

/**
 * Reads and normalizes Cloudflare R2 configuration from environment variables.
 * Returns null if required R2 credentials are not yet configured.
 */
export function readR2Config(env = process.env) {
  const accountId = String(env.R2_ACCOUNT_ID || "").trim();
  const accessKeyId = String(env.R2_ACCESS_KEY_ID || "").trim();
  const secretAccessKey = String(env.R2_SECRET_ACCESS_KEY || "").trim();
  const bucketName = String(env.R2_BUCKET_NAME || "").trim();
  const rawEndpoint = String(env.R2_ENDPOINT || "").trim();
  const endpoint = rawEndpoint
    ? rawEndpoint.replace(/\/+$/, "")
    : (accountId ? `https://${accountId}.r2.cloudflarestorage.com` : "");
  const publicMediaDomain = String(env.R2_PUBLIC_MEDIA_DOMAIN || "").trim().replace(/\/+$/, "");

  const configured = Boolean(accessKeyId && secretAccessKey && bucketName && endpoint);
  return {
    configured,
    accountId,
    accessKeyId,
    secretAccessKey,
    bucketName,
    endpoint,
    region: "auto",
    publicMediaDomain
  };
}
