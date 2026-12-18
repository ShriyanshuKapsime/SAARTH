const crypto = require('crypto');
const path = require('path');
const { pathToFileURL } = require('url');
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
const EducationalDocument = require('../models/EducationalDocument');
const MasterLearningTemplate = require('../models/MasterLearningTemplate');
const LearningBlock = require('../models/LearningBlock');
const KnowledgeGraphNode = require('../models/KnowledgeGraphNode');
const KnowledgeGraphEdge = require('../models/KnowledgeGraphEdge');
const PersonalizedLessonPlan = require('../models/PersonalizedLessonPlan');
const LabSession = require('../models/LabSession');
const SkillProgress = require('../models/SkillProgress');
const SkillCodeProject = require('../models/SkillCodeProject');
const SkillFinanceSnapshot = require('../models/SkillFinanceSnapshot');
const SyncEventRecord = require('../models/SyncEventRecord');
const AuditLog = require('../models/AuditLog');

const RUN = `offline_e2e_${Date.now()}`;
const PASS = 'OfflinePass!2026';

const cleanup = { users: [], institutions: [], classes: [], docs: [] };

test.before(async () => {
  await mongoose.connect(config.mongoUri);
});

test.after(async () => {
  await Promise.all([
    SyncEventRecord.deleteMany({ userId: { $in: cleanup.users } }),
    SkillFinanceSnapshot.deleteMany({ studentId: { $in: cleanup.users } }),
    SkillCodeProject.deleteMany({ studentId: { $in: cleanup.users } }),
    SkillProgress.deleteMany({ studentId: { $in: cleanup.users } }),
    LabSession.deleteMany({ studentId: { $in: cleanup.users } }),
    PersonalizedLessonPlan.deleteMany({ documentId: { $in: cleanup.docs } }),
    KnowledgeGraphEdge.deleteMany({ documentId: { $in: cleanup.docs } }),
    KnowledgeGraphNode.deleteMany({ primaryDocumentId: { $in: cleanup.docs } }),
    LearningBlock.deleteMany({ documentId: { $in: cleanup.docs } }),
    MasterLearningTemplate.deleteMany({ documentId: { $in: cleanup.docs } }),
    EducationalDocument.deleteMany({ _id: { $in: cleanup.docs } }),
    StudentClassEnrolment.deleteMany({ studentId: { $in: cleanup.users } }),
    TeacherClassAssignment.deleteMany({ teacherId: { $in: cleanup.users } }),
    InstitutionMembership.deleteMany({ userId: { $in: cleanup.users } }),
    Session.deleteMany({ userId: { $in: cleanup.users } }),
    AuditLog.deleteMany({ userId: { $in: cleanup.users } }),
    UserProfile.deleteMany({ userId: { $in: cleanup.users } }),
    User.deleteMany({ _id: { $in: cleanup.users } }),
    ClassModel.deleteMany({ institutionId: { $in: cleanup.institutions } }),
    Institution.deleteMany({ _id: { $in: cleanup.institutions } })
  ]);
  await mongoose.disconnect();
});

test('Offline-First Architecture: PWA Shell, Capabilities, School Hub, Packages, Local Engine, Idempotent Sync & Conflicts', async () => {
  const instAgent = request.agent(app);
  const tchAgent = request.agent(app);
  const stuAAgent = request.agent(app);
  const stuBAgent = request.agent(app);
  const parAgent = request.agent(app);

  // 1. PWA Manifest & Service Worker served cleanly
  const manifestRes = await instAgent.get('/manifest.webmanifest');
  assert.equal(manifestRes.status, 200);
  const manifestJson = JSON.parse(manifestRes.text || JSON.stringify(manifestRes.body));
  assert.equal(manifestJson.short_name, 'SAARTH');

  const swRes = await instAgent.get('/sw.js');
  assert.equal(swRes.status, 200);
  assert.match(swRes.text, /saarth-shell-v\d+/);

  // 2. Capability & Hub Info endpoints (cloud vs school_hub degradation)
  const capCloud = await instAgent.get('/api/offline/capabilities');
  assert.equal(capCloud.status, 200);
  assert.equal(capCloud.body.data.operatingLevel, 'cloud_connected');
  assert.equal(capCloud.body.data.capabilities.deterministicQuizzes, true);

  const savedHubMode = config.offlineHub.hubMode;
  try {
    config.offlineHub.hubMode = true;
    const hubInfo = await instAgent.get('/api/hub/info');
    assert.equal(hubInfo.status, 200);
    assert.equal(hubInfo.body.data.operatingLevel, 'school_hub');
    assert.equal(hubInfo.body.data.supportsLanCurriculumSync, true);
    assert.equal(hubInfo.body.data.capabilities.aiTutorCloud, false, 'School Hub disables cloud LLM safely');
    assert.equal(hubInfo.body.data.capabilities.sarvamSpeechCloud, false);
  } finally {
    config.offlineHub.hubMode = savedHubMode;
  }

  // 3. Setup Inst, Class 9-A, Teacher, Enrolled Student A, Unenrolled Student B, Parent + Seeded Chapter
  const instReg = await instAgent.post('/api/auth/register/institution-admin').send({
    fullName: 'Offline Principal',
    email: `inst_${RUN}@saartha.test`,
    password: PASS,
    institutionName: `Rural School ${RUN}`,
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
    section: 'A',
    academicYear: '2026-27',
    subjects: 'Physics'
  });
  assert.equal(clsRes.status, 201);
  const classId = clsRes.body.data.classItem._id;
  const classCode = clsRes.body.data.classItem.classCode;
  cleanup.classes.push(classId);

  const tchReg = await tchAgent.post('/api/auth/register/teacher').send({
    fullName: 'Offline Teacher',
    email: `tch_${RUN}@saartha.test`,
    password: PASS,
    institutionCode: instCode,
    teachingRole: 'subject_teacher',
    subjectArea: 'Physics'
  });
  assert.equal(tchReg.status, 201);
  const teacherId = tchReg.body.data.user.id;
  cleanup.users.push(teacherId);

  const stuAReg = await stuAAgent.post('/api/auth/register/student').send({
    fullName: 'Asha Offline',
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
  const studentAId = stuAReg.body.data.user.id;
  cleanup.users.push(studentAId);
  const stuALogin = await stuAAgent.post('/api/auth/login').send({ identifier: `stua_${RUN}@saartha.test`, password: PASS });
  const stuACsrf = stuALogin.body.data.csrfToken;

  const stuBReg = await stuBAgent.post('/api/auth/register/student').send({
    fullName: 'Rohan Outsider',
    email: `stub_${RUN}@saartha.test`,
    password: PASS,
    studentType: 'independent',
    ageRange: '13_to_17',
    gradeOrCourse: 'Class 9',
    preferredLanguage: 'en'
  });
  assert.equal(stuBReg.status, 201);
  cleanup.users.push(stuBReg.body.data.user.id);
  await stuBAgent.post('/api/auth/login').send({ identifier: `stub_${RUN}@saartha.test`, password: PASS });

  const parReg = await parAgent.post('/api/auth/register/parent').send({
    fullName: 'Parent Offline',
    email: `par_${RUN}@saartha.test`,
    password: PASS
  });
  assert.equal(parReg.status, 201);
  cleanup.users.push(parReg.body.data.user.id);
  await parAgent.post('/api/auth/login').send({ identifier: `par_${RUN}@saartha.test`, password: PASS });

  const doc = await EducationalDocument.create({
    title: 'Motion and Force',
    originalFilename: 'motion.pdf',
    storageFilename: `${RUN}_motion.pdf`,
    mimeType: 'application/pdf',
    sizeBytes: 12000,
    sha256Hash: `${RUN}_motion_hash`,
    ownerUserId: teacherId,
    uploadedBy: teacherId,
    uploaderRole: 'teacher',
    scope: 'class',
    institutionId: instId,
    targetClassIds: [classId],
    visibility: 'assigned_classes',
    publicationStatus: 'published',
    processingStatus: 'completed',
    educationalMetadata: { subject: 'Physics', gradeOrLevel: 'Class 9', curriculumOrSyllabus: 'NCERT', language: 'en' }
  });
  cleanup.docs.push(doc._id);

  await MasterLearningTemplate.create({
    documentId: doc._id,
    scope: 'class',
    institutionId: instId,
    ownerUserId: teacherId,
    metadata: { title: 'Motion and Force', subject: 'Physics', gradeOrLevel: 'Class 9', curriculumOrSyllabus: 'NCERT', language: 'en', pageCount: 8 },
    chapters: [{ id: 'ch_m', title: 'Motion and Force', chapterNumber: '1', pageStart: 1, pageEnd: 8 }],
    subtopics: [
      { subtopicId: 'sub_inertia', sectionCode: '1.1', title: 'Newton First Law', overview: 'Law of Inertia', pageStart: 1, pageEnd: 4 },
      { subtopicId: 'sub_fma', sectionCode: '1.2', title: 'Newton Second Law', overview: 'Force = mass * acceleration', pageStart: 5, pageEnd: 8 }
    ],
    concepts: [
      { id: 'c_inertia', stableConceptId: 'c_inertia', title: 'Inertia', summary: 'Tendency of matter to resist change in motion', definitions: ['Inertia is resistance to velocity change.'], primarySubtopicId: 'sub_inertia', subtopicIds: ['sub_inertia'], pageStart: 1 },
      { id: 'c_fma', stableConceptId: 'c_fma', title: 'Force Formula', summary: 'Net force equals mass times acceleration', definitions: ['F = m * a'], primarySubtopicId: 'sub_fma', subtopicIds: ['sub_fma'], pageStart: 5 }
    ],
    formulas: [{ id: 'frm_f', title: 'Newton Second Law', expression: 'F = m * a', subtopicId: 'sub_fma', explanation: 'Force in Newtons = mass in kg * acceleration in m/s^2' }]
  });

  await LearningBlock.create([
    {
      documentId: doc._id,
      blockId: 'blk_inertia_sum',
      subtopicId: 'sub_inertia',
      scope: 'class',
      institutionId: instId,
      ownerUserId: teacherId,
      targetClassIds: [classId],
      format: 'concise_summary',
      title: 'Inertia Core Summary',
      sourceDerivedSummary: 'Bodies remain at rest or uniform motion unless acted on by an external force.',
      explanation: 'Inertia depends directly on mass.',
      publicationState: 'published',
      reviewStatus: 'verified',
      linkedConceptIds: ['c_inertia'],
      quizItems: [{
        questionText: 'What property causes a passenger to lean forward when a bus brakes suddenly?',
        options: ['Inertia of motion', 'Nuclear decay', 'Refraction of light'],
        correctOption: 'Inertia of motion',
        hint: 'Think of Newton First Law.',
        explanation: 'Inertia keeps the upper body moving forward.'
      }]
    },
    {
      documentId: doc._id,
      blockId: 'blk_inertia_ex',
      subtopicId: 'sub_inertia',
      scope: 'class',
      institutionId: instId,
      ownerUserId: teacherId,
      targetClassIds: [classId],
      format: 'worked_example',
      title: 'Inertia Everyday Example',
      explanation: 'A coin on cardboard drops vertically into the glass when the card is flicked.',
      publicationState: 'published',
      reviewStatus: 'verified',
      linkedConceptIds: ['c_inertia']
    },
    {
      documentId: doc._id,
      blockId: 'blk_fma_sum',
      subtopicId: 'sub_fma',
      scope: 'class',
      institutionId: instId,
      ownerUserId: teacherId,
      targetClassIds: [classId],
      format: 'concise_summary',
      title: 'F = ma Summary',
      explanation: 'Force equals rate of change of momentum.',
      publicationState: 'published',
      reviewStatus: 'verified',
      linkedConceptIds: ['c_fma'],
      quizItems: [{
        questionText: 'Calculate the force for m = 2 kg and a = 3 m/s^2.',
        options: ['6 N', '1.5 N', '5 N'],
        correctOption: '6 N',
        explanation: 'F = 2 * 3 = 6 N'
      }]
    }
  ]);

  const kgN1 = await KnowledgeGraphNode.create({
    stableId: `kg_inertia_${RUN}`,
    nodeKey: `CONCEPT:inertia:${RUN}`,
    primaryDocumentId: doc._id,
    scope: 'class',
    institutionId: instId,
    ownerUserId: teacherId,
    sources: [{
      documentId: doc._id,
      pageStart: 1,
      pageEnd: 4,
      supportingText: 'Bodies resist changes in state of motion.',
      extractionMethod: 'native_pdf'
    }],
    nodeType: 'CONCEPT',
    label: 'Inertia',
    normalizedLabel: 'inertia',
    primarySubtopicId: 'sub_inertia',
    subtopicIds: ['sub_inertia']
  });

  // 4. Download Packages & Verify Integrity + Strict RBAC Isolation
  const listRes = await stuAAgent.get('/api/offline/packages');
  assert.equal(listRes.status, 200);
  assert.ok(listRes.body.data.packages.some((p) => p.contentId === String(doc._id)));
  assert.ok(listRes.body.data.packages.some((p) => p.contentId === 'phys_ohms_law'));
  assert.ok(listRes.body.data.packages.some((p) => p.packageType === 'skill_lab'));

  const chPkgRes = await stuAAgent.get(`/api/offline/packages/chapter/${doc._id}`);
  assert.equal(chPkgRes.status, 200);
  const chPkg = chPkgRes.body.data.package;
  assert.equal(chPkg.subtopics.length, 2);
  assert.equal(chPkg.knowledgeGraph.nodes[0].label, 'Inertia');
  assert.ok(chPkg.integritySha256 && chPkg.integritySha256.length === 64);

  // Verify SHA-256 matches server payload integrity
  const hashCheckCopy = { ...chPkg };
  delete hashCheckCopy.byteSize;
  delete hashCheckCopy.integritySha256;
  const localSha = crypto.createHash('sha256').update(JSON.stringify(hashCheckCopy), 'utf8').digest('hex');
  assert.equal(localSha, chPkg.integritySha256);

  // RBAC: Outsider Student B cannot download Student A's class chapter
  const stuBDenied = await stuBAgent.get(`/api/offline/packages/chapter/${doc._id}`);
  assert.equal(stuBDenied.status, 403);

  // RBAC: Parent cannot download student-only lab package
  const parDenied = await parAgent.get('/api/offline/packages/lab/phys_ohms_law');
  assert.equal(parDenied.status, 403);

  const labPkgRes = await stuAAgent.get('/api/offline/packages/lab/phys_ohms_law');
  assert.equal(labPkgRes.status, 200);
  const labPkg = labPkgRes.body.data.package;
  assert.equal(labPkg.experiment.experimentId, 'phys_ohms_law');

  // 5. Execute Frontend ESM Offline Modules Directly in Node (Device Offline Simulation)
  const modDir = path.resolve(__dirname, '../../frontend/js/offline');
  const localDb = await import(pathToFileURL(path.join(modDir, 'localDb.js')).href);
  const localEngine = await import(pathToFileURL(path.join(modDir, 'localAssessmentEngine.js')).href);
  const dlMgr = await import(pathToFileURL(path.join(modDir, 'downloadManager.js')).href);
  const syncMgr = await import(pathToFileURL(path.join(modDir, 'syncManager.js')).href);

  // Save safe non-secret offline user snapshot + confirm isolation & logout wipe
  await localDb.saveOfflineUserSnapshot({ id: studentAId, fullName: 'Asha Offline', activeRole: 'student', roles: ['student'] });
  const offSession = await localDb.getAuthorizedOfflineUser('student');
  assert.equal(offSession.id, studentAId);
  assert.equal(offSession.passwordHash, undefined);

  // Store downloaded chapter for Student A & verify Student B isolation
  await localDb.idbPut('chapterContents', { storageKey: dlMgr.makeStorageKey(studentAId, chPkg.contentId), ownerUserId: studentAId, ...chPkg });
  await localDb.idbPut('packages', { storageKey: dlMgr.makeStorageKey(studentAId, chPkg.packageId), ownerUserId: studentAId, packageId: chPkg.packageId, packageType: 'chapter', contentId: chPkg.contentId, title: chPkg.title, contentVersion: chPkg.contentVersion, status: 'downloaded' });
  const stuAPkgs = await dlMgr.getDownloadedPackages(studentAId);
  const stuBPkgs = await dlMgr.getDownloadedPackages('other_student_999');
  assert.equal(stuAPkgs.length, 1);
  assert.equal(stuBPkgs.length, 0, 'Offline downloads must remain strictly isolated per student');

  // Deterministic Offline Subtopic Quiz (Fail then Pass, preserving history)
  const quiz1 = chPkg.subtopics[0].quizDefinition;
  const failAnswers = quiz1.questions.map((q) => ({ questionIndex: q.questionIndex, answer: 'Unrelated invalid option' }));
  const passAnswers = quiz1.questions.map((q) => ({ questionIndex: q.questionIndex, answer: q.correctOption }));

  const failGrade = localEngine.gradeOfflineSubtopicQuiz({
    quizDef: quiz1,
    answers: failAnswers,
    previousBestPct: 0,
    previousPassed: false
  });
  assert.equal(failGrade.passed, false);
  assert.equal(failGrade.subtopicCompleted, false);

  const passGrade = localEngine.gradeOfflineSubtopicQuiz({
    quizDef: quiz1,
    answers: passAnswers,
    previousBestPct: failGrade.bestScorePct,
    previousPassed: false
  });
  assert.equal(passGrade.passed, true);
  assert.equal(passGrade.scorePct, 100);
  assert.equal(passGrade.subtopicCompleted, true);

  // Preserve both attempts in IndexedDB without overwriting
  await localDb.idbPut('quizAttempts', { attemptId: 'att_1', userId: studentAId, targetKey: `${doc._id}::sub_inertia`, scorePct: failGrade.scorePct, passed: false });
  await localDb.idbPut('quizAttempts', { attemptId: 'att_2', userId: studentAId, targetKey: `${doc._id}::sub_inertia`, scorePct: passGrade.scorePct, passed: true });
  const savedAttempts = await localDb.idbGetByIndex('quizAttempts', 'by_user', studentAId);
  assert.equal(savedAttempts.length, 2, 'Historical attempts must never be overwritten');

  // Deterministic Offline Digital Lab Bench (Short-Circuit Detection + Valid Circuit V=I*R)
  let offLab = localEngine.createOfflineLabSession(studentAId, labPkg.experiment);
  for (const c of ['battery', 'resistor', 'ammeter', 'voltmeter', 'switch_key']) {
    offLab = localEngine.runOfflineLabBenchAction(offLab, 'place_component', { component: c }).session;
  }
  offLab = localEngine.runOfflineLabBenchAction(offLab, 'wire_ammeter', { mode: 'parallel' }).session;
  const faultOut = localEngine.runOfflineLabBenchAction(offLab, 'toggle_switch', {});
  assert.equal(faultOut.isError, true, 'Offline Digital Lab must detect parallel-ammeter short circuit');

  offLab = localEngine.runOfflineLabBenchAction(faultOut.session, 'wire_ammeter', { mode: 'series' }).session;
  offLab = localEngine.runOfflineLabBenchAction(offLab, 'wire_voltmeter', { mode: 'parallel' }).session;
  assert.equal(offLab.benchState.circuitValid, true);
  assert.equal(offLab.benchState.measuredVoltageV, 3);
  assert.ok(offLab.benchState.measuredCurrentA > 0.7);

  // Offline Finance Calculator, Offline Tutor Study Reference & Limited Sarthi
  const sipOut = localEngine.calcSipOffline({ monthlyAmountInr: 2000, years: 5, annualReturnPct: 12, inflationPct: 6 });
  assert.equal(sipOut.totalInvestedInr, 120000);
  assert.ok(sipOut.estimatedValueInr > 160000);

  const tutorFallback = localEngine.answerTutorFromDownloadedContent({ question: 'What is Inertia?', downloadedChapters: [chPkg] });
  assert.equal(tutorFallback.source, 'offline_study_reference');
  assert.match(tutorFallback.message, /Inertia/);

  const sarthiNav = localEngine.handleOfflineSarthiCommand({ message: 'Open Digital Lab', downloadedChapters: [chPkg], pendingSyncCount: 2 });
  assert.equal(sarthiNav.uiActions[0].section, 'labs');

  // Logout clears offline active session marker cleanly
  await localDb.clearOfflineAuthSessionOnLogout();
  assert.equal(await localDb.getAuthorizedOfflineUser('student'), null);

  // 6. Common Sync Engine: Queue -> Batch Sync -> Reject Spoofed Completion -> Version Conflict -> Idempotent Replay!
  const evt1 = await syncMgr.enqueueOfflineEvent({
    userId: studentAId,
    eventType: 'SUBTOPIC_QUIZ_ATTEMPT',
    targetId: String(doc._id),
    contentVersion: 'ch_v_older_cached_ver',
    attemptId: 'att_2',
    payload: {
      documentId: String(doc._id),
      subtopicId: 'sub_inertia',
      contentVersion: 'ch_v_older_cached_ver',
      answers: passAnswers
    }
  });
  const evtBadComplete = await syncMgr.enqueueOfflineEvent({
    userId: studentAId,
    eventType: 'SUBTOPIC_PROGRESS',
    targetId: String(doc._id),
    payload: { documentId: String(doc._id), subtopicId: 'sub_fma', lessonStatus: 'completed', passed: true }
  });
  const evtLab = await syncMgr.enqueueOfflineEvent({
    userId: studentAId,
    eventType: 'LAB_ACTIVITY_SNAPSHOT',
    targetId: 'phys_ohms_law',
    payload: { experimentId: 'phys_ohms_law', operation: 'bench_action', data: { action: 'place_component', payload: { componentId: 'battery' } } }
  });
  const evtFin = await syncMgr.enqueueOfflineEvent({
    userId: studentAId,
    eventType: 'FINANCE_SIM_SAVED',
    targetId: 'sip_calculator',
    payload: { simulatorType: 'sip', inputs: { monthlyAmountInr: 2000, years: 5, annualReturnPct: 12, inflationPct: 6 } }
  });
  const evtCode = await syncMgr.enqueueOfflineEvent({
    userId: studentAId,
    eventType: 'CODING_PROJECT_SAVED',
    targetId: 'web_offline',
    payload: { title: 'Village Weather App', language: 'web', files: [{ path: 'index.html', content: '<h1>Hello</h1>', isEntry: true }] }
  });

  const queued = await syncMgr.getUserSyncQueue(studentAId);
  assert.equal(queued.length, 5);

  const syncRes = await stuAAgent
    .post('/api/offline/sync')
    .set('x-csrf-token', stuACsrf)
    .send({
      events: queued.map((q) => ({
        eventId: q.eventId,
        eventType: q.eventType,
        targetId: q.targetId,
        contentVersion: q.contentVersion,
        attemptId: q.attemptId,
        deviceId: q.deviceId,
        clientTimestamp: q.clientTimestamp,
        payload: q.payload
      }))
    });
  assert.equal(syncRes.status, 200);
  assert.equal(syncRes.body.data.processedCount, 4);
  assert.equal(syncRes.body.data.rejectedCount, 1, 'Bypassing quiz to mark completed must be rejected');

  const quizOutcome = syncRes.body.data.results.find((r) => r.eventId === evt1.eventId);
  assert.equal(quizOutcome.status, 'conflict_resolved', 'Outdated contentVersion must record conflict_resolved while preserving student attempt');
  assert.equal(quizOutcome.resultSummary.passed, true);

  const planInDb = await PersonalizedLessonPlan.findOne({ studentId: studentAId, documentId: doc._id, subtopicId: 'sub_inertia' }).lean();
  assert.equal(planInDb.quizState.passed, true);
  assert.equal(planInDb.quizState.attemptsCount, 1);

  const finSnapCount = await SkillFinanceSnapshot.countDocuments({ studentId: studentAId });
  assert.equal(finSnapCount, 1);

  // Replaying exact same eventIds MUST be idempotent (duplicate_ignored, 0 duplicate records!)
  const replayRes = await stuAAgent
    .post('/api/offline/sync')
    .set('x-csrf-token', stuACsrf)
    .send({
      events: [evt1, evtLab, evtFin].map((q) => ({
        eventId: q.eventId,
        eventType: q.eventType,
        targetId: q.targetId,
        contentVersion: q.contentVersion,
        attemptId: q.attemptId,
        deviceId: q.deviceId,
        clientTimestamp: q.clientTimestamp,
        payload: q.payload
      }))
    });
  assert.equal(replayRes.status, 200);
  assert.equal(replayRes.body.data.duplicateCount, 3, 'Replay of synced events must be deduplicated cleanly');
  assert.equal(replayRes.body.data.processedCount, 0);
  assert.equal(await SkillFinanceSnapshot.countDocuments({ studentId: studentAId }), 1);

  // Verify coding project conflict-copy behavior when server copy is newer than offline edit
  const createdProjId = syncRes.body.data.results.find((r) => r.eventId === evtCode.eventId).resultSummary.projectId;
  await SkillCodeProject.updateOne({ projectId: createdProjId }, { $set: { updatedAt: new Date(Date.now() + 60000) } });
  const conflictCodeRes = await stuAAgent
    .post('/api/offline/sync')
    .set('x-csrf-token', stuACsrf)
    .send({
      events: [{
        eventId: `sevt_conflict_${RUN}`,
        eventType: 'CODING_PROJECT_SAVED',
        deviceId: 'dev_test',
        clientTimestamp: new Date(Date.now() - 60000).toISOString(),
        payload: { projectId: createdProjId, title: 'Village Weather App', language: 'web', files: [{ path: 'index.html', content: '<h1>Offline Edit</h1>', isEntry: true }] }
      }]
    });
  assert.equal(conflictCodeRes.status, 200);
  assert.equal(conflictCodeRes.body.data.results[0].status, 'conflict_resolved');
  assert.equal(conflictCodeRes.body.data.results[0].resultSummary.conflictCopy, true);

  // Verify Update Detection after teacher updates document
  await EducationalDocument.updateOne({ _id: doc._id }, { $set: { updatedAt: new Date(Date.now() + 5000) } });
  const pkgUpdateCheck = await stuAAgent.get(`/api/offline/packages?versions=${encodeURIComponent(JSON.stringify({ [chPkg.packageId]: chPkg.contentVersion }))}`);
  assert.equal(pkgUpdateCheck.status, 200);
  const updatedEntry = pkgUpdateCheck.body.data.packages.find((p) => p.packageId === chPkg.packageId);
  assert.equal(updatedEntry.updateAvailable, true, 'Server must flag updateAvailable when teacher updates chapter');
});
