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
const GuardianRelationship = require('../models/GuardianRelationship');
const VerificationRequest = require('../models/VerificationRequest');
const AssessmentSession = require('../models/AssessmentSession');
const AssessmentResponse = require('../models/AssessmentResponse');
const AssessmentEvidence = require('../models/AssessmentEvidence');
const CNVProfile = require('../models/CNVProfile');
const LearningPreferenceProfile = require('../models/LearningPreferenceProfile');
const LearningResponseProfile = require('../models/LearningResponseProfile');
const EducationalDocument = require('../models/EducationalDocument');
const MasterLearningTemplate = require('../models/MasterLearningTemplate');
const LearningBlock = require('../models/LearningBlock');
const AuditLog = require('../models/AuditLog');
const { buildAssessmentItems } = require('../services/assessment/assessmentCatalogSeeder');
const { normalizeGoogleLangCode } = require('../services/translation/googleTranslateService');
const { toSarvamLanguageCode } = require('../services/voice/sarvamVoiceService');

const RUN_TAG = `stage1_e2e_${Date.now()}`;
const PASS = 'Stage1TestPass!99';

function extractCookieValue(setCookies, name) {
  for (const raw of (setCookies || [])) {
    if (raw.startsWith(`${name}=`)) {
      return raw.split(';')[0].slice(name.length + 1);
    }
  }
  return '';
}

function buildSmartAnswer(item) {
  if (item.responseType === 'matched_text_audio') {
    return {
      textAnswer: item.correctAnswer.text,
      audioAnswer: item.correctAnswer.audio,
      textLatencyMs: 6500,
      audioLatencyMs: 5200,
      audioPlays: 1
    };
  }
  if (item.responseType === 'two_phase_rule_switch') {
    return {
      phase1Choice: item.correctAnswer.phase1,
      phase2Choice: item.correctAnswer.phase2,
      phase1LatencyMs: 2400,
      phase2LatencyMs: 2900
    };
  }
  if (item.responseType === 'structured_text') {
    return 'Rainwater falls onto the rooftop garden plants and soil, so clean extra water flows through the pipe into the storage tank for cooling and reuse.';
  }
  if (item.responseType === 'timed_target') {
    return { selectedIndices: item.correctAnswer };
  }
  return item.correctAnswer;
}

const createdUserIds = [];
const createdInstitutionIds = [];
const createdClassIds = [];
const createdDocIds = [];

test.before(async () => {
  await mongoose.connect(config.mongoUri);
});

test.after(async () => {
  if (createdDocIds.length) {
    await Promise.all([
      LearningBlock.deleteMany({ documentId: { $in: createdDocIds } }),
      MasterLearningTemplate.deleteMany({ documentId: { $in: createdDocIds } }),
      EducationalDocument.deleteMany({ _id: { $in: createdDocIds } })
    ]);
  }
  if (createdUserIds.length) {
    await Promise.all([
      AssessmentEvidence.deleteMany({ studentId: { $in: createdUserIds } }),
      AssessmentResponse.deleteMany({ studentId: { $in: createdUserIds } }),
      AssessmentSession.deleteMany({ studentId: { $in: createdUserIds } }),
      CNVProfile.deleteMany({ studentId: { $in: createdUserIds } }),
      LearningPreferenceProfile.deleteMany({ studentId: { $in: createdUserIds } }),
      LearningResponseProfile.deleteMany({ studentId: { $in: createdUserIds } }),
      GuardianRelationship.deleteMany({ $or: [{ studentUserId: { $in: createdUserIds } }, { guardianUserId: { $in: createdUserIds } }] }),
      StudentClassEnrolment.deleteMany({ studentId: { $in: createdUserIds } }),
      TeacherClassAssignment.deleteMany({ teacherId: { $in: createdUserIds } }),
      InstitutionMembership.deleteMany({ userId: { $in: createdUserIds } }),
      VerificationRequest.deleteMany({ userId: { $in: createdUserIds } }),
      Session.deleteMany({ userId: { $in: createdUserIds } }),
      AuditLog.deleteMany({ userId: { $in: createdUserIds } }),
      UserProfile.deleteMany({ userId: { $in: createdUserIds } }),
      User.deleteMany({ _id: { $in: createdUserIds } })
    ]);
  }
  if (createdClassIds.length) {
    await ClassModel.deleteMany({ _id: { $in: createdClassIds } });
  }
  if (createdInstitutionIds.length) {
    await Institution.deleteMany({ _id: { $in: createdInstitutionIds } });
  }
  await mongoose.disconnect();
});

test('Stage 1 End-to-End: Auth -> Grade-Aware 12-CNV Assessment -> Student Demo -> Teacher/Parent Review & RBAC -> Adapted PDF Chapters', async () => {
  const instAgent = request.agent(app);
  const teacherAgent = request.agent(app);
  const studentAgent = request.agent(app);
  const parentAgent = request.agent(app);
  const outsiderTeacherAgent = request.agent(app);
  const outsiderParentAgent = request.agent(app);

  // 1. Register Institute & Create Class
  const instEmail = `inst_${RUN_TAG}@saartha.test`;
  const instReg = await instAgent.post('/api/auth/register/institution-admin').send({
    fullName: 'Dr. Kavita Rao',
    email: instEmail,
    password: PASS,
    institutionName: `Test Academy ${RUN_TAG}`,
    institutionType: 'school',
    verificationPolicy: 'code_auto_active',
    academicYear: '2026-27'
  });
  assert.equal(instReg.status, 201, `Institute register failed: ${JSON.stringify(instReg.body)}`);
  createdUserIds.push(instReg.body.data.user.id);
  const instId = instReg.body.data.institution.id;
  const instCode = instReg.body.data.institution.institutionCode;
  createdInstitutionIds.push(instId);
  assert.match(instCode, /^INST-/);

  const instLogin = await instAgent.post('/api/auth/login').send({ identifier: instEmail, password: PASS });
  assert.equal(instLogin.status, 200);
  const instCsrf = instLogin.body.data.csrfToken;

  const clsRes = await instAgent
    .post('/api/classes')
    .set('x-csrf-token', instCsrf)
    .send({
      institutionId: instId,
      className: 'Class 9',
      section: 'A',
      academicYear: '2026-27',
      subjects: 'Science, Mathematics'
    });
  assert.equal(clsRes.status, 201, `Create class failed: ${JSON.stringify(clsRes.body)}`);
  const classId = clsRes.body.data.classItem._id;
  const classCode = clsRes.body.data.classItem.classCode;
  createdClassIds.push(classId);

  // 2. Register Teacher -> Login -> Join Class -> Create Published Chapter + LearningBlocks
  const teacherEmail = `teacher_${RUN_TAG}@saartha.test`;
  const tchReg = await teacherAgent.post('/api/auth/register/teacher').send({
    fullName: 'Meera Sharma',
    email: teacherEmail,
    password: PASS,
    institutionCode: instCode,
    teachingRole: 'subject_teacher',
    subjectArea: 'Science'
  });
  assert.equal(tchReg.status, 201);
  const teacherId = tchReg.body.data.user.id;
  createdUserIds.push(teacherId);

  const tchLogin = await teacherAgent.post('/api/auth/login').send({ identifier: teacherEmail, password: PASS });
  assert.equal(tchLogin.status, 200);
  const tchCsrf = tchLogin.body.data.csrfToken;

  const tchJoinCls = await teacherAgent
    .post('/api/classes/teacher-join')
    .set('x-csrf-token', tchCsrf)
    .send({ classCode, subject: 'Science' });
  assert.equal(tchJoinCls.status, 201);

  // Create synthetic processed chapter (zero paid Groq API calls)
  const doc = await EducationalDocument.create({
    title: 'Journey Inside the Atom',
    originalFilename: 'atom_ch8.pdf',
    storageFilename: `test_${RUN_TAG}.pdf`,
    mimeType: 'application/pdf',
    sizeBytes: 12000,
    sha256Hash: `${RUN_TAG}_hash`,
    ownerUserId: teacherId,
    uploadedBy: teacherId,
    uploaderRole: 'teacher',
    scope: 'class',
    institutionId: instId,
    targetClassIds: [classId],
    targetAcademicYears: ['2026-27'],
    visibility: 'assigned_classes',
    publicationStatus: 'published',
    processingStatus: 'completed',
    educationalMetadata: { subject: 'Chemistry', gradeOrLevel: 'Class 9', curriculumOrSyllabus: 'NCERT', language: 'en' }
  });
  createdDocIds.push(doc._id);

  const template = await MasterLearningTemplate.create({
    documentId: doc._id,
    scope: 'class',
    institutionId: instId,
    ownerUserId: teacherId,
    metadata: { title: 'Journey Inside the Atom', subject: 'Chemistry', gradeOrLevel: 'Class 9', language: 'en', pageCount: 12 },
    chapters: [{ chapterId: 'ch_8', title: 'Journey Inside the Atom', chapterNumber: '8', pageStart: 1, pageEnd: 12 }],
    subtopics: [{
      subtopicId: 'sub_rutherford',
      chapterId: 'ch_8',
      sectionCode: '8.2',
      title: 'Rutherford Nuclear Model',
      overview: 'Gold foil alpha scattering revealed a dense central nucleus.',
      detailedExplanation: 'Most alpha particles passed straight through the thin gold foil. A tiny fraction deflected sharply because all positive charge is concentrated in a dense central nucleus.',
      learningObjectives: ['Explain why gold foil scattering ruled out uniform positive distribution'],
      canonicalConceptIds: ['c_nucleus'],
      pageStart: 3,
      pageEnd: 5
    }, {
      subtopicId: 'sub_bohr',
      chapterId: 'ch_8',
      sectionCode: '8.3',
      title: 'Bohr Orbit Model',
      overview: 'Electrons occupy discrete stationary shells K, L, M around the nucleus.',
      detailedExplanation: 'Electrons do not radiate energy while orbiting inside fixed quantised shells with maximum capacity 2n^2.',
      learningObjectives: ['State shell capacity formula 2n^2'],
      canonicalConceptIds: ['c_shells'],
      pageStart: 6,
      pageEnd: 8
    }],
    concepts: [{
      conceptId: 'c_nucleus',
      stableConceptId: 'c_nucleus',
      title: 'Atomic Nucleus',
      summary: 'Dense positively charged core at the center of an atom.',
      description: 'Dense positively charged core at the center of an atom.',
      primarySubtopicId: 'sub_rutherford',
      pageStart: 4,
      pageEnd: 4
    }, {
      conceptId: 'c_shells',
      stableConceptId: 'c_shells',
      title: 'Stationary Energy Shells',
      summary: 'Discrete K, L, M shells holding up to 2n^2 electrons safely.',
      description: 'Discrete K, L, M shells holding up to 2n^2 electrons safely.',
      primarySubtopicId: 'sub_bohr',
      pageStart: 6,
      pageEnd: 7
    }],
    formulas: [{
      formulaId: 'f_mass',
      title: 'Mass Number',
      expression: 'A = Z + N',
      variables: [{ symbol: 'Z', meaning: 'Atomic number' }, { symbol: 'N', meaning: 'Neutron count' }],
      associatedConceptId: 'c_nucleus',
      subtopicId: 'sub_rutherford',
      pageNumber: 5
    }],
    assessments: [
      { questionId: 'qr1', questionText: 'Why did most alpha particles pass straight through?', questionType: 'conceptual', answerOrSolution: 'Atoms are mostly empty space', subtopicId: 'sub_rutherford', pageNumber: 4 },
      { questionId: 'qr2', questionText: 'What sits at the dense center of the atom?', questionType: 'conceptual', answerOrSolution: 'Positively charged atomic nucleus', subtopicId: 'sub_rutherford', pageNumber: 4 },
      { questionId: 'qr3', questionText: 'What is the mass number formula?', questionType: 'numerical', answerOrSolution: 'A = Z + N', subtopicId: 'sub_rutherford', pageNumber: 5 },
      { questionId: 'qb1', questionText: 'What is the maximum electrons formula in shell n?', questionType: 'numerical', answerOrSolution: '2n^2', subtopicId: 'sub_bohr', pageNumber: 7 },
      { questionId: 'qb2', questionText: 'Do electrons lose energy inside stationary Bohr orbits?', questionType: 'conceptual', answerOrSolution: 'No, stationary orbits have fixed energy', subtopicId: 'sub_bohr', pageNumber: 7 }
    ]
  });

  const canonicalExplanation = 'Most alpha particles passed straight through the thin gold foil. Only a tiny fraction bounced back because positive charge and mass sit inside a compact dense nucleus.';
  await LearningBlock.create([{
    blockId: 'blk_rutherford_1',
    documentId: doc._id,
    templateId: template._id,
    chapterId: 'ch_8',
    subtopicId: 'sub_rutherford',
    subtopic: 'Rutherford Nuclear Model',
    scope: 'class',
    institutionId: instId,
    ownerUserId: teacherId,
    targetClassIds: [classId],
    orderIndex: 0,
    title: 'Gold Foil Scattering Observation',
    format: 'detailed_explanation',
    blockType: 'concept_foundation',
    linkedConceptIds: ['c_nucleus'],
    learningObjective: 'Understand why alpha scattering proves atoms have a dense nucleus',
    explanation: canonicalExplanation,
    keyTerminology: [{ term: 'Bioluminescence_Nucleus', definition: 'Compact positive core', sourceDerived: true }],
    formulasAndDerivations: [{ title: 'Mass Number', expression: 'A = Z + N', variables: [{ symbol: 'Z', meaning: 'Protons' }, { symbol: 'N', meaning: 'Neutrons' }], derivationNotes: 'Add protons and neutrons.' }],
    practicalApplications: ['Subatomic particle target scattering probes'],
    practiceQuestions: [{ questionText: 'Why did only 1 in 12,000 alpha particles rebound straight back?', questionType: 'conceptual', answerOrSolution: 'Nucleus occupies tiny volume', solutionSource: 'source_derived' }],
    sourcePages: [3, 4],
    reviewStatus: 'unreviewed',
    publicationState: 'draft'
  }, {
    blockId: 'blk_rutherford_diag',
    documentId: doc._id,
    templateId: template._id,
    chapterId: 'ch_8',
    subtopicId: 'sub_rutherford',
    subtopic: 'Rutherford Nuclear Model',
    scope: 'class',
    institutionId: instId,
    ownerUserId: teacherId,
    targetClassIds: [classId],
    orderIndex: 1,
    title: 'Gold Foil Scattering Diagram',
    format: 'diagram_visual',
    blockType: 'visual_interpretation',
    linkedConceptIds: ['c_nucleus'],
    learningObjective: 'Visualize alpha rays passing through gold foil',
    explanation: 'Labeled diagram showing straight and rebounding alpha trajectories.',
    visualAssets: [{ assetId: 'svg_ruth', assetType: 'svg', diagramKind: 'scientific_model', caption: 'Rutherford Diagram', svgMarkup: '<svg viewBox="0 0 100 40"><text x="10" y="20">Nucleus</text></svg>' }],
    sourcePages: [4],
    reviewStatus: 'unreviewed',
    publicationState: 'draft'
  }, {
    blockId: 'blk_bohr_1',
    documentId: doc._id,
    templateId: template._id,
    chapterId: 'ch_8',
    subtopicId: 'sub_bohr',
    subtopic: 'Bohr Orbit Model',
    scope: 'class',
    institutionId: instId,
    ownerUserId: teacherId,
    targetClassIds: [classId],
    orderIndex: 2,
    title: 'Bohr Discrete Energy Shells',
    format: 'concise_summary',
    blockType: 'retrieval_revision',
    linkedConceptIds: ['c_shells'],
    learningObjective: 'Master discrete shells K, L, M and 2n^2 shell capacity',
    explanation: 'Electrons occupy fixed shells without radiating energy.',
    sourcePages: [6, 7],
    reviewStatus: 'verified',
    publicationState: 'published'
  }]);

  // 3. Register Student (Class 9) & Join Class -> Verify First-Login Status
  const stuEmail = `stu_${RUN_TAG}@saartha.test`;
  const stuReg = await studentAgent.post('/api/auth/register/student').send({
    fullName: 'Aarav Verma',
    email: stuEmail,
    password: PASS,
    studentType: 'institution',
    ageRange: '13_to_17',
    gradeOrCourse: 'Class 9',
    institutionCode: instCode,
    classCode,
    preferredLanguage: 'hi'
  });
  assert.equal(stuReg.status, 201, `Student register failed: ${JSON.stringify(stuReg.body)}`);
  const studentId = stuReg.body.data.user.id;
  createdUserIds.push(studentId);

  const stuLogin = await studentAgent.post('/api/auth/login').send({ identifier: stuEmail, password: PASS });
  assert.equal(stuLogin.status, 200);
  const stuCsrf = stuLogin.body.data.csrfToken;

  const initStatus = await studentAgent.get('/api/assessments/status');
  assert.equal(initStatus.status, 200);
  assert.equal(initStatus.body.data.needsInitialAssessment, true);
  assert.equal(initStatus.body.data.suggestedGradeBand, 'classes_9_10');
  assert.equal(initStatus.body.data.catalogMeta.assessmentStage, 'stage_1');
  assert.equal(initStatus.body.data.catalogMeta.showDemoCnvProfile, true);

  // 4. Start Stage 1 Assessment -> Complete 12 Grade-Aware Tasks (verify Dim coverage + idempotency + Stage 1 purity)
  const startRes = await studentAgent
    .post('/api/assessments/start')
    .set('x-csrf-token', stuCsrf)
    .send({ explicitGradeBand: 'classes_9_10', grade: 'Class 9', preferredLanguage: 'hi' });
  assert.equal(startRes.status, 201);
  const sessionId = startRes.body.data.session._id;

  const catalogById = new Map(buildAssessmentItems().map((i) => [i.itemId, i]));
  let currentItem = startRes.body.data.currentItem;
  const seenItemIds = [];
  const seenDimIds = [];
  let completed = false;
  let lastSubmitBody = null;

  for (let step = 0; step < 15 && !completed; step++) {
    assert.ok(currentItem, `Expected currentItem at step ${step}`);
    seenItemIds.push(currentItem.itemId);
    seenDimIds.push(currentItem.dimensionId);
    const fullItem = catalogById.get(currentItem.itemId);
    assert.ok(fullItem, `Item ${currentItem.itemId} missing from catalog`);

    // Deliberately exercise realistic behavioral telemetry + Dim 12 accessibility signal (large text)
    const payload = {
      itemId: currentItem.itemId,
      rawResponse: buildSmartAnswer(fullItem),
      responseDurationMs: 14000,
      ttsUsed: step === 1,
      accessibilityFlags: step >= 5 ? ['large_text'] : [],
      languageUsed: step % 2 === 0 ? 'hi' : 'en',
      telemetry: {
        mouseClicks: 4,
        erraticClicks: step === 2 ? 1 : 0, // single isolated erratic click must NOT count as cognitive impairment
        answerChanges: 0,
        tabSwitches: step === 3 ? 1 : 0, // single isolated tab switch excluded as noise
        focusChanges: 2,
        hesitationTimeMs: 4500,
        preSubmitPauseMs: 900,
        readingVelocityWpm: 165,
        scrollBehavior: { scrollEvents: 2, totalScrollDistancePx: 180, scrollReversals: 1, maxScrollDepthPct: 60 },
        touchDynamics: { pointerType: 'mouse', touchCount: 0, meanTouchDurationMs: null, touchSlipCount: 0 },
        clickPatterns: { meanInterClickMs: 1800, burstClicksCount: 0, blankAreaClicks: 0 },
        ttsPlayCount: step === 1 ? 1 : 0,
        languagesUsed: [step % 2 === 0 ? 'hi' : 'en']
      }
    };

    const subRes = await studentAgent
      .post(`/api/assessments/${sessionId}/respond`)
      .set('x-csrf-token', stuCsrf)
      .send(payload);
    assert.equal(subRes.status, 200);

    // Verify duplicate submission idempotency on the first step
    if (step === 0) {
      const dupRes = await studentAgent
        .post(`/api/assessments/${sessionId}/respond`)
        .set('x-csrf-token', stuCsrf)
        .send(payload);
      assert.equal(dupRes.status, 200);
      assert.equal(dupRes.body.data.duplicateIgnored, true);
    }

    lastSubmitBody = subRes.body.data;
    completed = Boolean(lastSubmitBody.completed);
    currentItem = lastSubmitBody.currentItem;
  }

  assert.equal(completed, true, 'Assessment should complete cleanly');
  assert.equal(seenItemIds.length, 12, `Expected exact 12 tasks across 12 CNVs, got ${seenItemIds.length}: ${seenItemIds.join(', ')}`);
  assert.equal(new Set(seenDimIds).size, 12, 'All 12 distinct CNV dimensions must be assessed');
  // Verify Grade 9-10 student did NOT get classes_1_2 baby story
  assert.ok(!seenItemIds.includes('v2_d2_lang_1_2'), 'Class 9 student must not receive Class 1-2 comprehension item');

  // Re-check status: completed persisted, idempotent on reload
  const postStatus = await studentAgent.get('/api/assessments/status');
  assert.equal(postStatus.status, 200);
  assert.equal(postStatus.body.data.needsInitialAssessment, false);
  assert.equal(postStatus.body.data.completionStatus, 'completed');
  assert.equal(postStatus.body.data.studentSummary.demoDimensions.length, 12);

  // Verify Student Demo CNV Profile API: all 12 dimensions present, NO Stage 2 clinical leakage
  const stuProfRes = await studentAgent.get('/api/assessments/profile/me');
  assert.equal(stuProfRes.status, 200);
  assert.equal(stuProfRes.body.data.assessmentStage, 'stage_1');
  assert.equal(stuProfRes.body.data.showDemoCnvProfile, true);
  assert.equal(stuProfRes.body.data.studentSummary.demoDimensions.length, 12);
  for (const d of stuProfRes.body.data.studentSummary.demoDimensions) {
    assert.ok(d.learningSupportNeedIndex === null || (d.learningSupportNeedIndex >= 0 && d.learningSupportNeedIndex <= 100));
    assert.ok(typeof d.evidenceConfidence === 'number' && d.evidenceConfidence >= 0 && d.evidenceConfidence <= 1);
    assert.ok(d.educationalInterpretation.length > 5);
  }
  const dim12 = stuProfRes.body.data.studentSummary.demoDimensions.find((d) => d.dimensionId === 12);
  assert.equal(dim12.isSupportDimensionOnly, true);

  // Verify isolated single tab switch is excluded as environmental noise in EF-CSE (low LSNI, not deficit!)
  const dim7 = stuProfRes.body.data.studentSummary.demoDimensions.find((d) => d.dimensionId === 7);
  assert.ok(dim7.learningSupportNeedIndex <= 20, `Single isolated tab switch must keep Attention LSNI low, got ${dim7.learningSupportNeedIndex}`);

  // 5. Teacher reads assigned Student's 12-CNV profile & verifies review (without altering scores)
  const tchDash = await teacherAgent.get('/api/teachers/dashboard');
  assert.equal(tchDash.status, 200);
  assert.equal(tchDash.body.data.students[0].assessmentStatus, 'completed');

  const tchViewProf = await teacherAgent.get(`/api/assessments/profile/${studentId}`);
  assert.equal(tchViewProf.status, 200);
  assert.equal(tchViewProf.body.data.assessmentStage, 'stage_1');
  assert.equal('stage2Recommendations' in tchViewProf.body.data, false, 'Stage 2 recommendations must NOT exist in Stage 1');
  assert.equal(tchViewProf.body.data.dimensions.length, 12);

  const tchReview = await teacherAgent
    .patch(`/api/assessments/profile/${studentId}/review`)
    .set('x-csrf-token', tchCsrf)
    .send({ notes: 'Observed steady conceptual reasoning; will pair diagrams with formulas.' });
  assert.equal(tchReview.status, 200);
  assert.equal(tchReview.body.data.teacherReview.status, 'reviewed');

  // Cross-class outsider teacher must be rejected (403)
  const outTchEmail = `out_tch_${RUN_TAG}@saartha.test`;
  const outTchReg = await outsiderTeacherAgent.post('/api/auth/register/teacher').send({
    fullName: 'Outsider Teacher',
    email: outTchEmail,
    password: PASS,
    teachingRole: 'subject_teacher',
    subjectArea: 'History'
  });
  assert.equal(outTchReg.status, 201, `Outsider teacher register failed: ${JSON.stringify(outTchReg.body)}`);
  createdUserIds.push(outTchReg.body.data.user.id);
  await outsiderTeacherAgent.post('/api/auth/login').send({ identifier: outTchEmail, password: PASS });
  const outTchDenied = await outsiderTeacherAgent.get(`/api/assessments/profile/${studentId}`);
  assert.equal(outTchDenied.status, 403);

  // 6. Parent links with Student -> Views 12-CNV Profile & Acknowledges; Unlinked Parent rejected (403)
  const parEmail = `parent_${RUN_TAG}@saartha.test`;
  const parReg = await parentAgent.post('/api/auth/register/parent').send({
    fullName: 'Sunita Verma',
    email: parEmail,
    password: PASS
  });
  assert.equal(parReg.status, 201);
  createdUserIds.push(parReg.body.data.user.id);
  const parLogin = await parentAgent.post('/api/auth/login').send({ identifier: parEmail, password: PASS });
  const parCsrf = parLogin.body.data.csrfToken;

  const linkReq = await parentAgent
    .post('/api/guardians/link-request')
    .set('x-csrf-token', parCsrf)
    .send({ studentIdentifier: stuEmail });
  assert.equal(linkReq.status, 201);
  const linkId = linkReq.body.data.relationshipId;

  // Before approval, parent must NOT access child CNV profile (403)
  const preApproveDenied = await parentAgent.get(`/api/assessments/profile/${studentId}`);
  assert.equal(preApproveDenied.status, 403);

  // Student approves guardian link
  const stuApprove = await studentAgent
    .patch(`/api/guardians/${linkId}/respond`)
    .set('x-csrf-token', stuCsrf)
    .send({ decision: 'approved' });
  assert.equal(stuApprove.status, 200);

  const parChildDetail = await parentAgent.get(`/api/parents/children/${studentId}`);
  assert.equal(parChildDetail.status, 200);
  assert.equal(parChildDetail.body.data.cnvProfile.dimensions.length, 12);

  const parAck = await parentAgent
    .patch(`/api/assessments/profile/${studentId}/review`)
    .set('x-csrf-token', parCsrf)
    .send({ notes: 'Reviewed home support recommendations.' });
  assert.equal(parAck.status, 200);
  assert.equal(parAck.body.data.parentReview.status, 'acknowledged');

  // Unlinked outsider parent rejected (403)
  const outParEmail = `out_par_${RUN_TAG}@saartha.test`;
  const outParReg = await outsiderParentAgent.post('/api/auth/register/parent').send({
    fullName: 'Stranger Parent',
    email: outParEmail,
    password: PASS
  });
  createdUserIds.push(outParReg.body.data.user.id);
  await outsiderParentAgent.post('/api/auth/login').send({ identifier: outParEmail, password: PASS });
  const outParDenied = await outsiderParentAgent.get(`/api/assessments/profile/${studentId}`);
  assert.equal(outParDenied.status, 403);

  // Teacher approves & publishes the draft learning blocks before student access
  const approveBlk = await teacherAgent
    .post(`/api/documents/${doc._id}/learning-blocks/approve-all`)
    .set('x-csrf-token', tchCsrf)
    .send({ subtopicId: 'sub_rutherford' });
  assert.equal(approveBlk.status, 200);
  assert.equal(approveBlk.body.data.modifiedCount, 2);

  // 7. Teacher-Uploaded Chapter -> Single Primary Block -> Mandatory Quiz -> Remediation -> Chapter Progress
  const stuDash = await studentAgent.get('/api/students/dashboard');
  assert.equal(stuDash.status, 200);
  assert.equal(stuDash.body.data.assignedChapters.length, 1);
  assert.equal(stuDash.body.data.assignedChapters[0].documentId, String(doc._id));
  assert.equal(stuDash.body.data.assignedChapters[0].progressPct, 0);

  const subRes = await studentAgent.get(`/api/documents/${doc._id}/subtopics/sub_rutherford?adapt=true`);
  assert.equal(subRes.status, 200);
  assert.equal(subRes.body.data.studentAdaptation.hasCompletedProfile, true);
  assert.equal(subRes.body.data.studentAdaptation.flags.comfortableText, true, 'Large text behavior during assessment should enable comfortableText default');
  assert.equal(subRes.body.data.learningBlocks.length, 1, 'Student receives ONE primary learning representation, not 5 forced sequential blocks');
  assert.ok(subRes.body.data.alternativeBlocksAvailable.length >= 1, 'Optional alternative explanation must remain available');
  assert.ok(subRes.body.data.cnvPersonalization?.tutorSummary, 'CNV coaching layer must explain adaptation');

  // 7a. Anti-bypass check: student CANNOT mark subtopic complete without passing quiz
  const bypassRes = await studentAgent
    .post(`/api/documents/${doc._id}/subtopics/sub_rutherford/progress`)
    .set('x-csrf-token', stuCsrf)
    .send({ lessonStatus: 'completed', passed: true });
  assert.equal(bypassRes.status, 400);

  // 7b. Student switches explanation optional & leaves midway -> resumes exact activeBlockId
  const altId = subRes.body.data.alternativeBlocksAvailable[0].blockId;
  const swRes = await studentAgent
    .post(`/api/documents/${doc._id}/subtopics/sub_rutherford/progress`)
    .set('x-csrf-token', stuCsrf)
    .send({ action: 'switch_block', blockId: altId });
  assert.equal(swRes.status, 200);
  const resumedSub = await studentAgent.get(`/api/documents/${doc._id}/subtopics/sub_rutherford?adapt=true`);
  assert.equal(resumedSub.status, 200);
  assert.equal(resumedSub.body.data.learningBlocks[0].blockId, altId, 'Must preserve active block when student leaves and returns');

  // 7c. Student opens quiz (answers not exposed) & fails first -> receives remediation block, progress stays 0%
  const quizGet1 = await studentAgent.get(`/api/documents/${doc._id}/subtopics/sub_rutherford/quiz`);
  assert.equal(quizGet1.status, 200);
  assert.ok(quizGet1.body.data.questions.length >= 3);
  assert.equal(quizGet1.body.data.questions[0].correctOption, undefined);

  const failSubmit = await studentAgent
    .post(`/api/documents/${doc._id}/subtopics/sub_rutherford/quiz/submit`)
    .set('x-csrf-token', stuCsrf)
    .send({ answers: quizGet1.body.data.questions.map((q) => ({ questionIndex: q.questionIndex, answer: 'Completely wrong answer xyz' })) });
  assert.equal(failSubmit.status, 200);
  assert.equal(failSubmit.body.data.passed, false);
  assert.ok(failSubmit.body.data.remediationBlock, 'Failing quiz must prescribe an alternative remediation block');
  assert.equal(failSubmit.body.data.chapterProgress.completedSubtopics, 0);

  // 7d. Student asks AI Tutor (zero external paid API call in test mode)
  const tutorRes = await studentAgent
    .post(`/api/documents/${doc._id}/subtopics/sub_rutherford/tutor`)
    .set('x-csrf-token', stuCsrf)
    .send({ question: 'Explain Atomic Nucleus simply', allowExternalApi: false });
  assert.equal(tutorRes.status, 200);
  assert.ok(tutorRes.body.data.answer.length > 10);

  // 7e. Student retries subtopic 1 quiz & passes -> chapter progress becomes 50% (1/2)
  const rutherfordAnswers = [
    { questionIndex: 0, answer: 'Atoms are mostly empty space' },
    { questionIndex: 1, answer: 'Positively charged atomic nucleus' },
    { questionIndex: 2, answer: 'A = Z + N' }
  ];
  const pass1 = await studentAgent
    .post(`/api/documents/${doc._id}/subtopics/sub_rutherford/quiz/submit`)
    .set('x-csrf-token', stuCsrf)
    .send({ answers: rutherfordAnswers });
  assert.equal(pass1.status, 200);
  assert.equal(pass1.body.data.passed, true);
  assert.equal(pass1.body.data.chapterProgress.completedSubtopics, 1);
  assert.equal(pass1.body.data.chapterProgress.progressPct, 50);
  assert.equal(pass1.body.data.chapterProgress.isChapterCompleted, false);

  // 7f. Student passes subtopic 2 quiz -> chapter progress becomes 100% (2/2)
  const quizGet2 = await studentAgent.get(`/api/documents/${doc._id}/subtopics/sub_bohr/quiz`);
  assert.equal(quizGet2.status, 200);
  const bohrAnswers = [
    { questionIndex: 0, answer: '2n^2' },
    { questionIndex: 1, answer: 'No, stationary orbits have fixed energy' },
    { questionIndex: 2, answer: 'Discrete K, L, M shells holding up to 2n^2 electrons safely.' }
  ];
  const pass2 = await studentAgent
    .post(`/api/documents/${doc._id}/subtopics/sub_bohr/quiz/submit`)
    .set('x-csrf-token', stuCsrf)
    .send({ answers: bohrAnswers });
  assert.equal(pass2.status, 200);
  assert.equal(pass2.body.data.passed, true);
  assert.equal(pass2.body.data.chapterProgress.completedSubtopics, 2);
  assert.equal(pass2.body.data.chapterProgress.progressPct, 100);
  assert.equal(pass2.body.data.chapterProgress.isChapterCompleted, true);

  const dashDone = await studentAgent.get('/api/students/dashboard');
  assert.equal(dashDone.status, 200);
  assert.equal(dashDone.body.data.assignedChapters[0].progressPct, 100);
  assert.equal(dashDone.body.data.assignedChapters[0].isChapterCompleted, true);

  // 8. Verify Demo Feature Flag cleanly hides student CNV scores when toggled off without removing adaptations
  const origFlag = config.features.showStudentDemoCnvProfile;
  config.features.showStudentDemoCnvProfile = false;
  try {
    const hiddenFlagProf = await studentAgent.get('/api/assessments/profile/me');
    assert.equal(hiddenFlagProf.status, 200);
    assert.equal(hiddenFlagProf.body.data.showDemoCnvProfile, false);
    assert.equal(hiddenFlagProf.body.data.studentSummary.demoDimensions, null);
    assert.ok(hiddenFlagProf.body.data.studentSummary.summary.headline.length > 5);
  } finally {
    config.features.showStudentDemoCnvProfile = origFlag;
  }
});

test('Grade-Aware Item Selection: Classes 1-2 receives distinct Foundation items vs Classes 9-10', async () => {
  const elemAgent = request.agent(app);
  const elemEmail = `elem_${RUN_TAG}@saartha.test`;
  const reg = await elemAgent.post('/api/auth/register/student').send({
    fullName: 'Ria Foundation',
    email: elemEmail,
    password: PASS,
    studentType: 'independent',
    gradeOrCourse: 'Class 2',
    ageRange: 'under_13'
  });
  assert.equal(reg.status, 201);
  createdUserIds.push(reg.body.data.user.id);

  const login = await elemAgent.post('/api/auth/login').send({ identifier: elemEmail, password: PASS });
  const csrf = login.body.data.csrfToken;
  const st = await elemAgent.get('/api/assessments/status');
  assert.equal(st.body.data.suggestedGradeBand, 'classes_1_2');

  const start = await elemAgent
    .post('/api/assessments/start')
    .set('x-csrf-token', csrf)
    .send({ explicitGradeBand: 'classes_1_2', grade: 'Class 2' });
  assert.equal(start.status, 201);
  assert.equal(start.body.data.currentItem.itemId, 'v2_d1_phon_1_2');

  // Unrelated student must not view another student's profile or private/class documents
  const otherId = createdUserIds.find((id) => id !== reg.body.data.user.id);
  const deniedProfile = await elemAgent.get(`/api/assessments/profile/${otherId}`);
  assert.equal(deniedProfile.status, 403);
  if (createdDocIds.length) {
    const deniedDoc = await elemAgent.get(`/api/documents/${createdDocIds[0]}/subtopics/sub_rutherford?adapt=true`);
    assert.equal(deniedDoc.status, 403);
  }

  // Verify Google Translation API endpoint & Sarvam language code normalization (Hindi & Kannada)
  assert.equal(normalizeGoogleLangCode('Hindi'), 'hi');
  assert.equal(normalizeGoogleLangCode('Kannada'), 'kn');
  assert.equal(toSarvamLanguageCode('Hindi'), 'hi-IN');
  assert.equal(toSarvamLanguageCode('Kannada'), 'kn-IN');

  const hiRes = await elemAgent
    .post('/api/assessments/translate')
    .set('x-csrf-token', csrf)
    .send({
      targetLanguage: 'hi',
      sourceLanguage: 'en',
      texts: ['Examine the rooftop rainwater garden system.', 'Next →', 'Steam']
    });
  assert.equal(hiRes.status, 200);
  assert.equal(hiRes.body.data.targetLanguage, 'hi');
  assert.equal(hiRes.body.data.translations.length, 3);
  assert.match(hiRes.body.data.translations[0], /[\u0900-\u097F]/, 'Expected Devanagari translation for Hindi');

  const knRes = await elemAgent
    .post('/api/assessments/translate')
    .set('x-csrf-token', csrf)
    .send({
      targetLanguage: 'kn',
      sourceLanguage: 'en',
      texts: ['Examine the rooftop rainwater garden system.']
    });
  assert.equal(knRes.status, 200);
  assert.equal(knRes.body.data.targetLanguage, 'kn');
  assert.match(knRes.body.data.translations[0], /[\u0C80-\u0CFF]/, 'Expected Kannada script translation for Kannada');
});
