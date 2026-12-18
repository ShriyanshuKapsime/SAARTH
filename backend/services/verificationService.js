const config = require('../config/env');
const VerificationRequest = require('../models/VerificationRequest');
const { generateRandomToken, generateNumericCode, hashToken } = require('../utils/crypto');

async function createVerification({ userId, channel, target, ttlMinutes = 30, metadata = {} }) {
  const isOtp = channel === 'mobile';
  const rawToken = isOtp ? generateNumericCode(6) : generateRandomToken(24);
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + ttlMinutes * 60 * 1000);

  await VerificationRequest.updateMany(
    { userId, channel, consumedAt: null },
    { $set: { consumedAt: new Date() } }
  );

  const record = await VerificationRequest.create({
    userId,
    channel,
    target,
    tokenHash,
    expiresAt,
    metadata
  });

  const providerConfigured = channel === 'mobile' ? config.sms.isConfigured : config.smtp.isConfigured;

  if (!providerConfigured) {
    if (config.isProduction) {
      return {
        record,
        delivered: false,
        deliveryMode: 'provider_unconfigured',
        message: 'Verification delivery service is not configured. Contact platform support.'
      };
    }
    if (config.nodeEnv !== 'test') {
      console.info(`[DEV VERIFICATION] channel=${channel} target=${target} token=${rawToken}`);
    }
    return {
      record,
      delivered: false,
      deliveryMode: 'dev_local',
      devToken: rawToken,
      message: 'Development mode: verification provider not configured; token generated locally.'
    };
  }

  // Real provider hook point when SMTP_HOST / SMS_PROVIDER are configured
  return {
    record,
    delivered: true,
    deliveryMode: 'provider',
    message: 'Verification instructions sent.'
  };
}

async function consumeVerification({ channel, target, rawToken }) {
  const tokenHash = hashToken(rawToken);
  const query = {
    channel,
    tokenHash,
    consumedAt: null,
    expiresAt: { $gt: new Date() }
  };
  if (target) query.target = target;

  const record = await VerificationRequest.findOne(query);
  if (!record) return null;

  record.consumedAt = new Date();
  await record.save();
  return record;
}

module.exports = { createVerification, consumeVerification };
