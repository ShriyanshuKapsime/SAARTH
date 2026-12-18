const config = require('../config/env');
const SyncEventRecord = require('../models/SyncEventRecord');
const { getServerCapabilities } = require('../services/offline/capabilityService');
const {
  buildChapterOfflinePackage,
  buildDigitalLabOfflinePackage,
  buildSkillLabOfflinePackage,
  listDownloadablePackagesForUser
} = require('../services/offline/offlinePackageService');
const { ingestSyncBatch } = require('../services/offline/syncEngineService');
const { sendSuccess } = require('../utils/errors');

exports.getCapabilities = async (req, res) => {
  return sendSuccess(res, 200, getServerCapabilities());
};

exports.getHubInfo = async (req, res) => {
  const caps = getServerCapabilities();
  return sendSuccess(res, 200, {
    hubMode: caps.hub.enabled,
    hubId: caps.hub.hubId,
    hubName: caps.hub.hubName,
    operatingLevel: caps.operatingLevel,
    supportsLanCurriculumSync: true,
    capabilities: caps.capabilities,
    serverTime: caps.serverTime
  });
};

exports.listPackages = async (req, res, next) => {
  try {
    let knownVersions = {};
    if (req.query.versions) {
      try {
        knownVersions = JSON.parse(String(req.query.versions));
      } catch (_) {}
    }
    const packages = await listDownloadablePackagesForUser({ req, knownVersions });
    return sendSuccess(res, 200, { packages });
  } catch (err) {
    next(err);
  }
};

exports.downloadChapterPackage = async (req, res, next) => {
  try {
    const pkg = await buildChapterOfflinePackage({
      req,
      documentId: req.params.documentId,
      subtopicIdFilter: req.query.subtopicId ? String(req.query.subtopicId).trim() : null
    });
    return sendSuccess(res, 200, { package: pkg });
  } catch (err) {
    next(err);
  }
};

exports.downloadLabPackage = async (req, res, next) => {
  try {
    const pkg = await buildDigitalLabOfflinePackage({
      user: req.auth.user,
      experimentId: req.params.experimentId
    });
    return sendSuccess(res, 200, { package: pkg });
  } catch (err) {
    next(err);
  }
};

exports.downloadSkillLabPackage = async (req, res, next) => {
  try {
    const pkg = await buildSkillLabOfflinePackage({ user: req.auth.user });
    return sendSuccess(res, 200, { package: pkg });
  } catch (err) {
    next(err);
  }
};

exports.syncBatch = async (req, res, next) => {
  try {
    const events = Array.isArray(req.body?.events) ? req.body.events : [];
    const summary = await ingestSyncBatch({
      user: req.auth.user,
      activeRole: req.auth.activeRole,
      events
    });
    return sendSuccess(res, 200, summary);
  } catch (err) {
    next(err);
  }
};

exports.getSyncHistory = async (req, res, next) => {
  try {
    const records = await SyncEventRecord.find({ userId: req.auth.user._id })
      .sort({ serverProcessedAt: -1 })
      .limit(25)
      .select('eventId eventType targetId contentVersion status conflictNote serverProcessedAt')
      .lean();
    return sendSuccess(res, 200, {
      hubMode: config.offlineHub.hubMode,
      records
    });
  } catch (err) {
    next(err);
  }
};
