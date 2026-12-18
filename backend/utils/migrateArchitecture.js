const Institution = require('../models/Institution');
const { generateInstitutionCode } = require('../models/Institution');
const InstitutionMembership = require('../models/InstitutionMembership');
const User = require('../models/User');

/**
 * Safely normalizes legacy Phase 1/2 records without deleting or resetting data.
 */
async function runSafeArchitectureMigration() {
  try {
    // 1. Ensure any existing Institution missing institutionCode receives one
    const missingCodeInsts = await Institution.find({
      $or: [{ institutionCode: { $exists: false } }, { institutionCode: null }, { institutionCode: '' }]
    });
    for (const inst of missingCodeInsts) {
      inst.institutionCode = generateInstitutionCode();
      if (!inst.status) inst.status = 'active';
      await inst.save();
    }

    // 2. Migrate legacy 'approved' membership statuses to 'active'
    await InstitutionMembership.updateMany(
      { status: 'approved' },
      { $set: { status: 'active' } }
    );

    // 3. Remove unsupported 'platform_admin' role safely while preserving accounts
    const legacyAdmins = await User.find({ roles: 'platform_admin' });
    for (const u of legacyAdmins) {
      const nextRoles = u.roles.filter((r) => r !== 'platform_admin');
      if (nextRoles.length === 0) nextRoles.push('school_admin');
      u.roles = nextRoles;
      await u.save();
    }
  } catch (err) {
    console.error('[SAARTH_MIGRATION_WARNING]', err.message);
  }
}

module.exports = { runSafeArchitectureMigration };
