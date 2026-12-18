const http = require('node:http');
const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const request = require('supertest');

const config = require('../config/env');
const app = require('../app');
const User = require('../models/User');
const UserProfile = require('../models/UserProfile');
const Session = require('../models/Session');
const Institution = require('../models/Institution');
const InstitutionMembership = require('../models/InstitutionMembership');
const ClassModel = require('../models/Class');
const TeacherClassAssignment = require('../models/TeacherClassAssignment');
const StudentClassEnrolment = require('../models/StudentClassEnrolment');
const CNVProfile = require('../models/CNVProfile');
const SkillProgress = require('../models/SkillProgress');
const SkillCodeProject = require('../models/SkillCodeProject');
const SkillFinanceSnapshot = require('../models/SkillFinanceSnapshot');
const TutorLearningEvent = require('../models/TutorLearningEvent');
const AuditLog = require('../models/AuditLog');
const { CNV_DIMENSIONS } = require('../services/assessment/cnvCatalogService');
const { buildDockerExecutionCommand, executeInSandbox, LANGUAGE_SPECS } = require('../services/skill/skillCodeExecutionService');
const { calculateSipProjection, calculateInterestAndInflation, simulatePortfolioAllocation } = require('../services/skill/skillFinanceEngineService');

const RUN = `skill_e2e_${Date.now()}`;
const PASS = 'SkillPass!2026';

const cleanup = { users: [], institutions: [], classes: [] };

function makeCnvDims(overrides = {}) {
  return CNV_DIMENSIONS.map((cat) => {
    const ov = overrides[cat.dimensionKey];
    const lsni = ov?.score ?? 20;
    return {
      dimensionId: cat.dimensionId,
      dimensionKey: cat.dimensionKey,
      name: cat.name,
      definition: cat.definition,
      category: cat.category,
      isSupportDimensionOnly: Boolean(cat.isSupportDimensionOnly),
      learningSupportNeedIndex: lsni,
      supportNeedIndex: lsni,
      evidenceConfidence: 0.9,
      confidence: 0.9,
      evidenceStatus: 'sufficient_evidence',
      supportRecommendations: [cat.supportAction]
    };
  });
}

let mockPistonServer = null;
let mockPistonUrl = '';

test.before(async () => {
  await mongoose.connect(config.mongoUri);

  // Spin up local loopback mock Piston HTTP sandbox server for realistic compile+run integration tests
  mockPistonServer = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk.toString(); });
    req.on('end', () => {
      const payload = JSON.parse(body || '{}');
      const code = (payload.files || []).map((f) => f.content).join('\n');
      const stdin = String(payload.stdin || '').trim();

      if (code.includes('SYNTAX_BUG')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          compile: { code: 1, stdout: '', stderr: 'main.c:4:3: error: expected ; before return' },
          run: { code: 1, stdout: '', stderr: '' }
        }));
        return;
      }

      // Evaluate STDIN line sums cleanly when test exercises send numeric pairs or ranges
      let out = '';
      if (payload.language === 'python' && code.includes('a + b')) {
        const nums = stdin.split(/\s+/).map(Number).filter(Number.isFinite);
        out = nums.length >= 2 ? `${nums[0] + nums[1]}\n` : '0\n';
      } else if (payload.language === 'python' && code.includes('range(1')) {
        const n = Number(stdin || 3);
        out = Array.from({ length: n }, (_, i) => i + 1).join('\n') + '\n';
      } else if (payload.language === 'c' && code.includes('Area=')) {
        const nums = stdin.split(/\s+/).map(Number).filter(Number.isFinite);
        out = `Area=${(nums[0] || 0) * (nums[1] || 0)}\n`;
      } else {
        out = `OK:${payload.language}:files=${(payload.files || []).length}:stdin=${stdin}\n`;
      }

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        compile: ['c', 'cpp', 'java'].includes(payload.language) ? { code: 0, stdout: '', stderr: '' } : undefined,
        run: { code: 0, stdout: out, stderr: '', signal: null }
      }));
    });
  });

  await new Promise((resolve) => {
    mockPistonServer.listen(0, '127.0.0.1', () => {
      const addr = mockPistonServer.address();
      mockPistonUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

test.after(async () => {
  if (mockPistonServer) {
    await new Promise((resolve) => mockPistonServer.close(resolve));
  }
  config.codeExecution.pistonApiUrl = '';
  await Promise.all([
    SkillProgress.deleteMany({ studentId: { $in: cleanup.users } }),
    SkillCodeProject.deleteMany({ studentId: { $in: cleanup.users } }),
    SkillFinanceSnapshot.deleteMany({ studentId: { $in: cleanup.users } }),
    TutorLearningEvent.deleteMany({ studentId: { $in: cleanup.users } }),
    CNVProfile.deleteMany({ studentId: { $in: cleanup.users } }),
    StudentClassEnrolment.deleteMany({ studentId: { $in: cleanup.users } }),
    TeacherClassAssignment.deleteMany({ teacherId: { $in: cleanup.users } }),
    InstitutionMembership.deleteMany({ userId: { $in: cleanup.users } }),
    Session.deleteMany({ userId: { $in: cleanup.users } }),
    AuditLog.deleteMany({ userId: { $in: cleanup.users } }),
    UserProfile.deleteMany({ userId: { $in: cleanup.users } }),
    User.deleteMany({ _id: { $in: cleanup.users } }),
    ClassModel.deleteMany({ _id: { $in: cleanup.classes } }),
    Institution.deleteMany({ _id: { $in: cleanup.institutions } })
  ]);
  await mongoose.disconnect();
});

test('Skill Lab Full Stack: Sandboxed Coding IDE, Security Limits, 6 Coding Paths, Deterministic Finance Studio, CNV Adaptation, Mentors & RBAC', async () => {
  const instAgent = request.agent(app);
  const teacherAgent = request.agent(app);
  const outsiderTeacherAgent = request.agent(app);
  const studentAAgent = request.agent(app);
  const studentBAgent = request.agent(app);

  // 1. Setup Institution, Class, Teacher, Outsider Teacher & 2 Students
  const instReg = await instAgent.post('/api/auth/register/institution-admin').send({
    fullName: 'Skill Principal',
    email: `inst_${RUN}@saartha.test`,
    password: PASS,
    institutionName: `Skill Academy ${RUN}`,
    institutionType: 'school',
    verificationPolicy: 'code_auto_active',
    academicYear: '2026-27'
  });
  assert.equal(instReg.status, 201);
  cleanup.users.push(instReg.body.data.user.id);
  const instId = instReg.body.data.institution.id;
  const instCode = instReg.body.data.institution.institutionCode;
  cleanup.institutions.push(instId);

  const instLogin = await instAgent.post('/api/auth/login').send({ identifier: `inst_${RUN}@saartha.test`, password: PASS });
  const clsRes = await instAgent.post('/api/classes').set('x-csrf-token', instLogin.body.data.csrfToken).send({
    institutionId: instId,
    className: 'Class 9',
    section: 'B',
    academicYear: '2026-27',
    subjects: 'Computer Science'
  });
  assert.equal(clsRes.status, 201);
  const classId = clsRes.body.data.classItem._id;
  const classCode = clsRes.body.data.classItem.classCode;
  cleanup.classes.push(classId);

  const tchReg = await teacherAgent.post('/api/auth/register/teacher').send({
    fullName: 'CS Teacher',
    email: `tch_${RUN}@saartha.test`,
    password: PASS,
    institutionCode: instCode,
    teachingRole: 'subject_teacher',
    subjectArea: 'Computer Science'
  });
  assert.equal(tchReg.status, 201);
  cleanup.users.push(tchReg.body.data.user.id);
  const tchLogin = await teacherAgent.post('/api/auth/login').send({ identifier: `tch_${RUN}@saartha.test`, password: PASS });
  await teacherAgent.post('/api/classes/teacher-join').set('x-csrf-token', tchLogin.body.data.csrfToken).send({ classCode, subject: 'Computer Science' });

  const outReg = await outsiderTeacherAgent.post('/api/auth/register/teacher').send({
    fullName: 'Outsider CS Teacher',
    email: `out_${RUN}@saartha.test`,
    password: PASS,
    institutionCode: instCode,
    teachingRole: 'subject_teacher',
    subjectArea: 'Art'
  });
  assert.equal(outReg.status, 201);
  cleanup.users.push(outReg.body.data.user.id);
  await outsiderTeacherAgent.post('/api/auth/login').send({ identifier: `out_${RUN}@saartha.test`, password: PASS });

  const stuAReg = await studentAAgent.post('/api/auth/register/student').send({
    fullName: 'Aarav Coder',
    email: `stua_${RUN}@saartha.test`,
    password: PASS,
    studentType: 'institution',
    ageRange: '13_to_17',
    gradeOrCourse: 'Class 9',
    institutionCode: instCode,
    classCode,
    preferredLanguage: 'en'
  });
  assert.equal(stuAReg.status, 201);
  const stuAId = stuAReg.body.data.user.id;
  cleanup.users.push(stuAId);
  const stuALogin = await studentAAgent.post('/api/auth/login').send({ identifier: `stua_${RUN}@saartha.test`, password: PASS });
  const stuACsrf = stuALogin.body.data.csrfToken;

  const stuBReg = await studentBAgent.post('/api/auth/register/student').send({
    fullName: 'Riya Isolate',
    email: `stub_${RUN}@saartha.test`,
    password: PASS,
    studentType: 'independent',
    ageRange: '13_to_17',
    gradeOrCourse: 'Class 9',
    preferredLanguage: 'hi'
  });
  assert.equal(stuBReg.status, 201);
  cleanup.users.push(stuBReg.body.data.user.id);
  const stuBLogin = await studentBAgent.post('/api/auth/login').send({ identifier: `stub_${RUN}@saartha.test`, password: PASS });
  const stuBCsrf = stuBLogin.body.data.csrfToken;

  // Give Student A completed CNV profile (Working Memory + Numerical Processing)
  await CNVProfile.create({
    studentId: stuAId,
    institutionId: instId,
    gradeBand: 'grades_9_10',
    assessmentCompletionStatus: 'completed',
    accessibilityRequirements: ['preferred_larger_text_during_tasks'],
    dimensions: makeCnvDims({
      workingMemory: { score: 52 },
      numericalProcessing: { score: 48 }
    })
  });

  // 2. Skill Lab Home Discovery + CNV Adaptations + Enriched Step-by-Step Paths
  const homeRes = await studentAAgent.get('/api/skills/home');
  assert.equal(homeRes.status, 200);
  assert.equal(homeRes.body.data.domains.coding.paths.length, 6);
  assert.ok(homeRes.body.data.domains.coding.paths.every((p) => p.lessonCount >= 2), 'All 6 coding paths must include multiple step-by-step lessons');
  const fundPathRes = await studentAAgent.get('/api/skills/paths/coding/fundamentals');
  assert.equal(fundPathRes.status, 200);
  assert.ok(fundPathRes.body.data.path.modules[0].lessons[0].conceptSteps.length >= 3);
  assert.equal(homeRes.body.data.domains.finance.modules.length, 7);
  assert.equal(homeRes.body.data.cnvAdaptations.flags.stepBreakdown, true);
  assert.equal(homeRes.body.data.cnvAdaptations.flags.calculationBreakdown, true);
  assert.equal(homeRes.body.data.cnvAdaptations.flags.readableCards, true);
  assert.equal(homeRes.body.data.cnvAdaptations.dimensions, undefined, 'Must never expose raw numeric CNV scores in Skill Lab');

  // 3. Code Execution Security & Isolation Boundaries (NEVER execute on app server!)
  config.codeExecution.pistonApiUrl = '';
  config.codeExecution.judge0ApiUrl = '';
  const noSandboxRes = await studentAAgent.post('/api/skills/coding/execute').set('x-csrf-token', stuACsrf).send({
    language: 'python',
    files: [{ path: 'main.py', content: 'print(123)' }]
  });
  assert.equal(noSandboxRes.status, 503);
  assert.equal(noSandboxRes.body.code, 'EXECUTION_SANDBOX_UNAVAILABLE');

  const dockerArgs = buildDockerExecutionCommand(LANGUAGE_SPECS.python, '/tmp/work', 'main.py');
  assert.ok(dockerArgs.includes('--network=none'));
  assert.ok(dockerArgs.includes('--cap-drop=ALL'));
  assert.ok(dockerArgs.includes('--security-opt=no-new-privileges'));

  // Enable test loopback HTTP Piston provider
  config.codeExecution.pistonApiUrl = mockPistonUrl;

  const badLangRes = await studentAAgent.post('/api/skills/coding/execute').set('x-csrf-token', stuACsrf).send({
    language: 'go',
    files: [{ path: 'main.go', content: 'package main' }]
  });
  assert.equal(badLangRes.status, 400);
  assert.equal(badLangRes.body.code, 'UNSUPPORTED_LANGUAGE');

  const pathTravRes = await studentAAgent.post('/api/skills/coding/execute').set('x-csrf-token', stuACsrf).send({
    language: 'python',
    files: [{ path: '../../backend/.env', content: 'print(1)' }]
  });
  assert.equal(pathTravRes.status, 400);
  assert.equal(pathTravRes.body.code, 'INVALID_FILE_PATH');

  // 4. Multi-file Execution + Compile Errors + Test Case Grading + Progression Unlock
  const compileErrRes = await studentAAgent.post('/api/skills/coding/execute').set('x-csrf-token', stuACsrf).send({
    language: 'c',
    files: [{ path: 'main.c', content: 'SYNTAX_BUG int main(){}' }]
  });
  assert.equal(compileErrRes.status, 200);
  assert.equal(compileErrRes.body.data.execution.status, 'compile_error');
  assert.match(compileErrRes.body.data.execution.compileStderr, /error:/i);

  const projCreate = await studentAAgent.post('/api/skills/projects').set('x-csrf-token', stuACsrf).send({
    title: 'Multi-File Calc Workspace',
    language: 'python',
    files: [
      { path: 'main.py', content: 'import ops\nprint("ready")\n', isEntry: true },
      { path: 'ops.py', content: 'def add(a, b): return a + b\n', isEntry: false }
    ]
  });
  assert.equal(projCreate.status, 201);
  const projId = projCreate.body.data.project.projectId;

  // Cross-student project isolation (Student B must get 403!)
  const crossGet = await studentBAgent.get(`/api/skills/projects/${projId}`);
  assert.equal(crossGet.status, 403);
  const crossPatch = await studentBAgent.patch(`/api/skills/projects/${projId}`).set('x-csrf-token', stuBCsrf).send({ title: 'Hijack' });
  assert.equal(crossPatch.status, 403);

  // Solve 2 exercises to demonstrate competency and unlock intermediate progression
  const eval1 = await studentAAgent.post('/api/skills/coding/evaluate').set('x-csrf-token', stuACsrf).send({
    exerciseId: 'fund_io_sum',
    files: [{ path: 'main.py', content: 'a=int(input())\nb=int(input())\nprint(a + b)' }]
  });
  assert.equal(eval1.status, 200);
  assert.equal(eval1.body.data.evaluation.allPassed, true);
  assert.equal(eval1.body.data.evaluation.totalCount, 3);
  assert.equal(eval1.body.data.evaluation.results[2].isHidden, true);

  const eval2 = await studentAAgent.post('/api/skills/coding/evaluate').set('x-csrf-token', stuACsrf).send({
    exerciseId: 'fund_loop_1_10',
    files: [{ path: 'main.py', content: 'n=int(input())\nfor i in range(1, n+1): print(i)' }]
  });
  assert.equal(eval2.status, 200);
  assert.equal(eval2.body.data.currentLevel, 'intermediate', 'Solving verified exercises must advance level from beginner -> intermediate');

  // Toggle Dev Workspace checklist step
  const devRes = await studentAAgent.post('/api/skills/dev-setup/toggle').set('x-csrf-token', stuACsrf).send({ stepId: 'win_vscode' });
  assert.equal(devRes.status, 200);
  assert.ok(devRes.body.data.devSetupChecklist.includes('win_vscode'));

  // 5. Deterministic Finance Studio Math, Edge Cases, Simulators & Disclaimers
  const sipZero = calculateSipProjection({ monthlyAmountInr: 1000, years: 5, annualReturnPct: 0, inflationPct: 6 });
  assert.equal(sipZero.summary.estimatedValueInr, 60000);
  assert.equal(sipZero.summary.estimatedGainInr, 0);

  const sipRes = await studentAAgent.post('/api/skills/finance/sip').set('x-csrf-token', stuACsrf).send({
    monthlyAmountInr: 5000,
    years: 10,
    annualReturnPct: 12,
    inflationPct: 6,
    saveSnapshot: true
  });
  assert.equal(sipRes.status, 200);
  const sipProj = sipRes.body.data.projection;
  assert.equal(sipProj.summary.totalInvestedInr, 600000);
  assert.ok(sipProj.summary.estimatedValueInr > 1050000 && sipProj.summary.estimatedValueInr < 1200000);
  assert.ok(sipProj.summary.realPurchasingPowerInr < sipProj.summary.estimatedValueInr);
  assert.match(sipProj.disclaimer, /not guaranteed/i);

  const intOut = calculateInterestAndInflation({ principalInr: 10000, annualRatePct: 8, years: 10, inflationPct: 6 });
  assert.ok(intOut.summary.finalCompoundInr > intOut.summary.finalSimpleInr);
  assert.ok(intOut.summary.idleCashRealPowerInr < 10000);

  const badAllocRes = await studentAAgent.post('/api/skills/finance/portfolio').set('x-csrf-token', stuACsrf).send({
    allocation: { equityPct: 50, indexPct: 20, debtPct: 10, cashPct: 5 },
    scenarioId: 'market_decline'
  });
  assert.equal(badAllocRes.status, 400);

  const portOk = await studentAAgent.post('/api/skills/finance/portfolio').set('x-csrf-token', stuACsrf).send({
    allocation: { equityPct: 40, indexPct: 25, debtPct: 25, cashPct: 10 },
    scenarioId: 'market_decline',
    saveSnapshot: true
  });
  assert.equal(portOk.status, 200);
  assert.ok(portOk.body.data.simulation.summary.endingValueInr < 100000);
  assert.ok(portOk.body.data.simulation.summary.diversificationScore > 50);

  const mfRes = await studentAAgent.post('/api/skills/finance/mutual-funds/evaluate').set('x-csrf-token', stuACsrf).send({
    goalHorizon: 'long_7plus_y',
    riskTolerance: 'moderate',
    exploredFundIds: ['edu_index_50', 'edu_short_debt'],
    rationale: 'Over a 7 year horizon I can tolerate equity volatility while comparing lower index expense ratio.'
  });
  assert.equal(mfRes.status, 200);
  assert.ok(mfRes.body.data.evaluation.scorePct >= 80);

  const budgetRes = await studentAAgent.post('/api/skills/finance/decision-game').set('x-csrf-token', stuACsrf).send({
    gameType: 'budget_game',
    monthlyIncomeInr: 30000,
    needsInr: 15000,
    wantsInr: 6000,
    savingsInr: 4000,
    emergencyInr: 3000,
    goalsInr: 2000
  });
  assert.equal(budgetRes.status, 200);
  assert.equal(budgetRes.body.data.outcome.scorePct, 100);

  // 6. Contextual AI Coding & Finance Mentors (Offline / Free test mode)
  const codingMentorRes = await studentAAgent.post('/api/skills/mentor').set('x-csrf-token', stuACsrf).send({
    domain: 'coding',
    question: 'Why did my C code fail to compile?',
    hintTier: 1,
    allowExternalApi: false,
    contextPayload: { language: 'c', lastError: 'expected ; before return' }
  });
  assert.equal(codingMentorRes.status, 200);
  assert.equal(codingMentorRes.body.data.hintTier, 1);

  const finMentorRes = await studentAAgent.post('/api/skills/mentor').set('x-csrf-token', stuACsrf).send({
    domain: 'finance',
    question: 'Why does real purchasing power stay lower than estimated SIP value?',
    allowExternalApi: false,
    contextPayload: { simulatorType: 'sip', inputs: sipInputsForTest(), deterministicOutputs: sipProj.summary }
  });
  assert.equal(finMentorRes.status, 200);

  // 7. Teacher Class-Scoped Skill Lab RBAC
  const tchOverview = await teacherAgent.get('/api/skills/teacher/overview');
  assert.equal(tchOverview.status, 200);
  assert.ok(tchOverview.body.data.studentSkillProgress.some((s) => s.studentName === 'Aarav Coder' && s.codingProblemsSolved === 2));

  const outOverview = await outsiderTeacherAgent.get('/api/skills/teacher/overview');
  assert.equal(outOverview.status, 200);
  assert.equal(outOverview.body.data.studentSkillProgress.length, 0);
});

function sipInputsForTest() {
  return { monthlyAmountInr: 5000, years: 10, annualReturnPct: 12, inflationPct: 6 };
}
