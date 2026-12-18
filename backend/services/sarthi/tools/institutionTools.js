const ClassModel = require('../../../models/Class');
const InstitutionMembership = require('../../../models/InstitutionMembership');
const LearningResource = require('../../../models/LearningResource');
const { assertAdminCanManageInstitution } = require('../sarthiPermissionService');
const { AppError } = require('../../../utils/errors');

const TOOLS = [
  {
    name: 'get_institution_overview_reports',
    description: 'Retrieve authorized institution totals: classes, active teachers, active students, and published resources.',
    category: 'category_1',
    allowedRoles: ['school_admin'],
    inputSchema: {},
    requiresConfirmation: false,
    handler: async ({ user }) => {
      const { institution } = await assertAdminCanManageInstitution(user._id);
      const [classes, teachersCount, studentsCount, resourcesCount] = await Promise.all([
        ClassModel.find({ institutionId: institution._id }).select('className section academicYear classCode status').lean(),
        InstitutionMembership.countDocuments({ institutionId: institution._id, role: 'teacher', status: 'active' }),
        InstitutionMembership.countDocuments({ institutionId: institution._id, role: 'student', status: 'active' }),
        LearningResource.countDocuments({ institutionId: institution._id, status: 'published' })
      ]);
      return {
        verified: true,
        institutionName: institution.name,
        institutionCode: institution.institutionCode,
        teachersCount,
        studentsCount,
        resourcesCount,
        classes: classes.map((c) => ({
          classId: String(c._id),
          label: `${c.className}${c.section ? '-' + c.section : ''}`,
          academicYear: c.academicYear,
          classCode: c.classCode,
          status: c.status
        }))
      };
    }
  },
  {
    name: 'create_institution_class',
    description: 'Create a new class & join code inside the admin institution (Category 3: requires confirmation).',
    category: 'category_3',
    allowedRoles: ['school_admin'],
    inputSchema: { className: 'string', section: 'string?', academicYear: 'string', subjects: 'string?' },
    requiresConfirmation: true,
    buildConfirmation: async ({ user, args }) => {
      const { institution } = await assertAdminCanManageInstitution(user._id);
      if (!args.className || !args.academicYear) {
        throw new AppError('className and academicYear are required.', 400, 'MISSING_CLASS_FIELDS');
      }
      return {
        args: { ...args, institutionId: String(institution._id) },
        previewTitle: `Create Class "${args.className}${args.section ? ' - ' + args.section : ''}" (${args.academicYear})`,
        impactSummary: `Creates a new active class inside "${institution.name}" and generates a unique CLS-* code.`
      };
    },
    handler: async ({ user, args }) => {
      const { institution } = await assertAdminCanManageInstitution(user._id, args.institutionId);
      const cleanName = String(args.className).trim();
      const cleanSection = String(args.section || '').trim();
      const cleanYear = String(args.academicYear).trim();
      const cleanSubjects = String(args.subjects || '').split(',').map((s) => s.trim()).filter(Boolean);

      const created = await ClassModel.create({
        institutionId: institution._id,
        className: cleanName,
        normalizedClassName: cleanName.toLowerCase(),
        section: cleanSection,
        normalizedSection: cleanSection.toLowerCase(),
        academicYear: cleanYear,
        subjects: cleanSubjects,
        createdBy: user._id
      });
      return {
        verified: true,
        summary: `Created class "${created.className}${created.section ? '-' + created.section : ''}" with code ${created.classCode}.`,
        classId: String(created._id),
        classCode: created.classCode
      };
    }
  }
];

module.exports = TOOLS;
