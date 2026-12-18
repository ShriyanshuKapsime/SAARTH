const path = require('path');
const crypto = require('crypto');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const NODE_ENV = process.env.NODE_ENV || 'development';
const isProduction = NODE_ENV === 'production';

function requireSecret(name) {
  const val = process.env[name];
  if (val && val.length >= 32) return val;
  if (isProduction) {
    throw new Error(`Missing or weak required secret environment variable: ${name}`);
  }
  if (!global.__SAARTH_DEV_SECRETS__) {
    global.__SAARTH_DEV_SECRETS__ = {};
  }
  if (!global.__SAARTH_DEV_SECRETS__[name]) {
    global.__SAARTH_DEV_SECRETS__[name] = crypto.randomBytes(32).toString('hex');
  }
  return global.__SAARTH_DEV_SECRETS__[name];
}

const config = {
  nodeEnv: NODE_ENV,
  isProduction,
  port: parseInt(process.env.PORT || '5001', 10),
  mongoUri: process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/saartha_dev',
  jwtAccessSecret: requireSecret('JWT_ACCESS_SECRET'),
  jwtRefreshSecret: requireSecret('JWT_REFRESH_SECRET'),
  sessionCookieSecret: requireSecret('SESSION_COOKIE_SECRET'),
  accessTokenTtl: process.env.ACCESS_TOKEN_TTL || '15m',
  refreshTokenTtlDays: parseInt(process.env.REFRESH_TOKEN_TTL_DAYS || '7', 10),
  frontendOrigin: process.env.FRONTEND_ORIGIN || 'http://localhost:5001',
  uploadDir: path.resolve(__dirname, '../', process.env.UPLOAD_DIR || '../storage/uploads/avatars'),
  maxAvatarBytes: parseInt(process.env.MAX_AVATAR_BYTES || String(2 * 1024 * 1024), 10),
  pdf: {
    storageDir: path.resolve(__dirname, '../', process.env.PDF_STORAGE_DIR || '../storage/uploads/documents'),
    maxBytes: parseInt(process.env.MAX_PDF_BYTES || String(15 * 1024 * 1024), 10),
    maxPages: parseInt(process.env.MAX_PDF_PAGES || '100', 10)
  },
  ocr: {
    enabled: process.env.OCR_ENABLED !== 'false',
    languages: process.env.OCR_LANGUAGES || 'eng',
    minTextCharsPerPage: parseInt(process.env.OCR_MIN_TEXT_CHARS_PER_PAGE || '40', 10)
  },
  ai: {
    provider: process.env.AI_PROVIDER || 'groq',
    groqApiKey: process.env.GROQ_INGESTION_API_KEY || process.env.GROQ_API_KEY || '',
    groqModel: process.env.GROQ_INGESTION_MODEL || 'openai/gpt-oss-120b',
    maxCalls: Math.min(6, Math.max(1, parseInt(process.env.GROQ_MAX_CALLS || '5', 10))),
    isConfigured: Boolean((process.env.GROQ_INGESTION_API_KEY || process.env.GROQ_API_KEY || '').trim())
  },
  tutorAi: {
    provider: process.env.AI_PROVIDER || 'groq',
    groqApiKey: process.env.GROQ_TUTOR_API_KEY || process.env.GROQ_API_KEY || '',
    groqModel: process.env.GROQ_TUTOR_MODEL || process.env.GROQ_MODEL || 'qwen/qwen3.8-27b',
    tutorTimeoutMs: Math.max(5000, parseInt(process.env.GROQ_TIMEOUT_MS || '25000', 10)),
    isConfigured: Boolean((process.env.GROQ_TUTOR_API_KEY || process.env.GROQ_API_KEY || '').trim())
  },
  sarvam: {
    apiKey: process.env.SARVAM_API_KEY || '',
    sttModel: process.env.SARVAM_STT_MODEL || 'saaras:v4',
    ttsModel: process.env.SARVAM_TTS_MODEL || 'bulbul:v4-flash',
    ttsSpeaker: process.env.SARVAM_TTS_SPEAKER || 'aparna_hi_customer',
    timeoutMs: Math.max(5000, parseInt(process.env.SARVAM_TIMEOUT_MS || '25000', 10)),
    isConfigured: Boolean(process.env.SARVAM_API_KEY && process.env.SARVAM_API_KEY.trim())
  },
  google: {
    translateApiKey: process.env.GOOGLE_TRANSLATE_API_KEY || '',
    hasTranslateKey: Boolean(process.env.GOOGLE_TRANSLATE_API_KEY && process.env.GOOGLE_TRANSLATE_API_KEY.trim())
  },
  features: {
    assessmentStage: 'stage_1',
    showStudentDemoCnvProfile: process.env.SHOW_STUDENT_DEMO_CNV_PROFILE !== 'false'
  },
  embeddings: {
    provider: process.env.EMBEDDING_PROVIDER || 'local_tfidf',
    apiKey: process.env.EMBEDDING_API_KEY || '',
    model: process.env.EMBEDDING_MODEL || 'text-embedding-3-small',
    dimensions: parseInt(process.env.EMBEDDING_DIMENSIONS || '256', 10)
  },
  smtp: {
    host: process.env.SMTP_HOST || '',
    port: parseInt(process.env.SMTP_PORT || '587', 10),
    secure: process.env.SMTP_SECURE === 'true',
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.SMTP_FROM || 'no-reply@saartha.example',
    isConfigured: Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS)
  },
  sms: {
    provider: process.env.SMS_PROVIDER || '',
    apiKey: process.env.SMS_API_KEY || '',
    senderId: process.env.SMS_SENDER_ID || 'SAARTH',
    isConfigured: Boolean(process.env.SMS_PROVIDER && process.env.SMS_API_KEY)
  },
  codeExecution: {
    provider: process.env.CODE_EXECUTION_PROVIDER || 'auto', // 'auto' | 'piston' | 'judge0' | 'docker' | 'disabled'
    pistonApiUrl: process.env.PISTON_API_URL || '',
    pistonApiKey: process.env.PISTON_API_KEY || '',
    judge0ApiUrl: process.env.JUDGE0_API_URL !== undefined
      ? process.env.JUDGE0_API_URL
      : (NODE_ENV === 'test' ? '' : 'https://ce.judge0.com'),
    judge0ApiKey: process.env.JUDGE0_API_KEY || '',
    judge0AuthHeader: process.env.JUDGE0_AUTH_HEADER || 'X-RapidAPI-Key',
    dockerEnabled: process.env.DOCKER_EXECUTION_ENABLED === 'true',
    timeoutMs: Math.min(10000, Math.max(1000, parseInt(process.env.CODE_EXEC_TIMEOUT_MS || '5000', 10))),
    memoryMb: Math.min(256, Math.max(32, parseInt(process.env.CODE_EXEC_MEMORY_MB || '128', 10))),
    maxOutputBytes: parseInt(process.env.CODE_EXEC_MAX_OUTPUT_BYTES || '16384', 10)
  },
  sarthi: {
    sarvamApiKey: process.env.SARVAM_VOICE_AGENT_API_KEY || '',
    isVoiceConfigured: Boolean((process.env.SARVAM_VOICE_AGENT_API_KEY || '').trim()),
    sttModel: process.env.SARVAM_VOICE_AGENT_STT_MODEL || process.env.SARVAM_STT_MODEL || 'saaras:v4',
    ttsModel: process.env.SARVAM_VOICE_AGENT_TTS_MODEL || process.env.SARVAM_TTS_MODEL || 'bulbul:v4-flash',
    ttsSpeaker: process.env.SARVAM_VOICE_AGENT_TTS_SPEAKER || process.env.SARVAM_TTS_SPEAKER || 'aparna_hi_customer',
    groqVisionModel: process.env.GROQ_VISION_MODEL || '',
    confirmationTtlMs: Math.max(30000, parseInt(process.env.SARTHI_CONFIRM_TTL_MS || '180000', 10))
  },
  offlineHub: {
    hubMode: (process.env.SAARTH_HUB_MODE || process.env.SAARTHA_HUB_MODE) === 'true',
    hubId: process.env.SAARTH_HUB_ID || process.env.SAARTHA_HUB_ID || 'local-school-hub-1',
    hubName: process.env.SAARTH_HUB_NAME || process.env.SAARTHA_HUB_NAME || 'SAARTH Local School Hub',
    cloudSyncUrl: process.env.SAARTH_CLOUD_SYNC_URL || process.env.SAARTHA_CLOUD_SYNC_URL || '',
    maxSyncBatchSize: Math.min(100, Math.max(5, parseInt(process.env.OFFLINE_MAX_SYNC_BATCH || '40', 10)))
  }
};

module.exports = config;
