const mongoose = require('mongoose');
const config = require('../../config/env');

/**
 * Returns authoritative server & cloud provider capability status without exposing any secret keys.
 * Supports Level 2 (School Hub LAN) and Level 3 (Cloud Connected) inspection.
 */
function getServerCapabilities() {
  const dbConnected = mongoose.connection.readyState === 1;
  const hubMode = Boolean(config.offlineHub?.hubMode);

  const cloudServices = {
    groqLlm: Boolean(config.tutorAi?.isConfigured || config.ai?.isConfigured),
    sarvamSpeech: Boolean(config.sarvam?.isConfigured),
    sarthiVoiceAgent: Boolean(config.sarthi?.isVoiceConfigured),
    googleTranslate: Boolean(config.google?.hasTranslateKey),
    remoteCodeSandbox: Boolean(
      config.codeExecution?.provider !== 'disabled'
      && (config.codeExecution?.pistonApiUrl || config.codeExecution?.judge0ApiUrl || config.codeExecution?.dockerEnabled)
    )
  };

  return {
    service: 'SAARTH',
    operatingLevel: hubMode ? 'school_hub' : 'cloud_connected',
    hub: {
      enabled: hubMode,
      hubId: config.offlineHub?.hubId || 'local-school-hub-1',
      hubName: config.offlineHub?.hubName || 'SAARTH Local School Hub',
      cloudUplinkConfigured: Boolean(config.offlineHub?.cloudSyncUrl)
    },
    dbConnected,
    capabilities: {
      offlinePackageDownload: dbConnected,
      commonSyncEngine: dbConnected,
      deterministicQuizzes: true,
      digitalLabLocalSimulation: true,
      financeStudioLocalSimulation: true,
      webSandboxLocalExecution: true,
      aiTutorCloud: !hubMode && cloudServices.groqLlm,
      sarvamSpeechCloud: !hubMode && cloudServices.sarvamSpeech,
      sarthiCloudAgent: !hubMode && cloudServices.groqLlm,
      cloudCodeExecution: cloudServices.remoteCodeSandbox,
      pdfIngestionCloud: !hubMode && cloudServices.groqLlm
    },
    serverTime: new Date().toISOString()
  };
}

module.exports = {
  getServerCapabilities
};
