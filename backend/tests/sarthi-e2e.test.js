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
const CNVProfile = require('../models/CNVProfile');
const LabAssignment = require('../models/LabAssignment');
const LabSession = require('../models/LabSession');
const LearningResource = require('../models/LearningResource');
const EducationalDocument = require('../models/EducationalDocument');
const MasterLearningTemplate = require('../models/MasterLearningTemplate');
const PersonalizedLessonPlan = require('../models/PersonalizedLessonPlan');
const SarthiSession = require('../models/SarthiSession');
const AuditLog = require('../models/AuditLog');
const { CNV_DIMENSIONS } = require('../services/assessment/cnvCatalogService');
const { interpretVisualScreenElements } = require('../services/sarthi/visualContextService');

const RUN = `sarthi_e2e_${Date.now()}`;
const PASS = 'SarthiPass!2026';

const cleanup = { users: [], institutions: [], classes: [], docs: [] };

function makeCnvDims(overrides = {}) {
  return CNV_DIMENSIONS.map((cat) => {
    const ov = overrides[cat.dimensionKey];
    const lsni = ov?.score ?? 25;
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

test.before(async () => {
  await mongoose.connect(config.mongoUri);
});

test.after(async () => {
  await Promise.all([
    SarthiSession.deleteMany({ userId: { $in: cleanup.users } }),
    PersonalizedLessonPlan.deleteMany({ documentId: { $in: cleanup.docs } }),
    MasterLearningTemplate.deleteMany({ documentId: { $in: cleanup.docs } }),
    EducationalDocument.deleteMany({ _id: { $in: cleanup.docs } }),
    LabSession.deleteMany({ studentId: { $in: cleanup.users } }),
    LabAssignment.deleteMany({ classId: { $in: cleanup.classes } }),
    LearningResource.deleteMany({ institutionId: { $in: cleanup.institutions } }),
    CNVProfile.deleteMany({ studentId: { $in: cleanup.users } }),
    GuardianRelationship.deleteMany({
      $or: [
        { guardianUserId: { $in: cleanup.users } },
        { studentUserId: { $in: cleanup.users } }
      ]
    }),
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

test('SAARTHI End-to-End: Key Isolation, Screen Sanitization, Visual Fallback, UI Actions, All-Portal RBAC & Confirmations', async () => {
  const instAgent = request.agent(app);
  const teacherAgent = request.agent(app);
  const studentAAgent = request.agent(app);
  const studentBAgent = request.agent(app);
  const parentAgent = request.agent(app);

  // 1. Register & login all 4 roles (+ outsider student B)
  const instReg = await instAgent.post('/api/auth/register/institution-admin').send({
    fullName: 'Sarthi Principal',
    email: `inst_${RUN}@saartha.test`,
    password: PASS,
    institutionName: `Sarthi Academy ${RUN}`,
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
  const instCsrf = instLogin.body.data.csrfToken;

  const clsRes = await instAgent.post('/api/classes').set('x-csrf-token', instCsrf).send({
    institutionId: instId,
    className: 'Class 9',
    section: 'A',
    academicYear: '2026-27',
    subjects: 'Physics, Chemistry'
  });
  assert.equal(clsRes.status, 201);
  const classId = clsRes.body.data.classItem._id;
  const classCode = clsRes.body.data.classItem.classCode;
  cleanup.classes.push(classId);

  // Teacher
  const tchReg = await teacherAgent.post('/api/auth/register/teacher').send({
    fullName: 'Sarthi Teacher',
    email: `tch_${RUN}@saartha.test`,
    password: PASS,
    institutionCode: instCode,
    teachingRole: 'subject_teacher',
    subjectArea: 'Physics'
  });
  assert.equal(tchReg.status, 201);
  cleanup.users.push(tchReg.body.data.user.id);
  const tchLogin = await teacherAgent.post('/api/auth/login').send({ identifier: `tch_${RUN}@saartha.test`, password: PASS });
  const tchCsrf = tchLogin.body.data.csrfToken;
  await teacherAgent.post('/api/classes/teacher-join').set('x-csrf-token', tchCsrf).send({ classCode, subject: 'Physics' });

  // Student A (enrolled in Class 9-A, with CNV profile)
  const stuAReg = await studentAAgent.post('/api/auth/register/student').send({
    fullName: 'Aarav Enrolled',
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
  const stuALogin = await studentAAgent.post('/api/auth/login').send({ identifier: `stua_${RUN}@saartha.test`, password: PASS });
  const stuACsrf = stuALogin.body.data.csrfToken;

  await CNVProfile.create({
    studentId: studentAId,
    assessmentCompletionStatus: 'completed',
    profileVersion: 1,
    scoringVersion: 'EF-CSE-v1.0-provisional',
    gradeContext: { gradeBand: 'classes_9_10', grade: 'Class 9', boardOrCurriculum: 'NCERT' },
    languageContext: { preferredLanguage: 'en', instructionLanguage: 'en' },
    accessibilityRequirements: [],
    dimensions: makeCnvDims({
      workingMemory: { score: 78 },
      visualSpatialProcessing: { score: 72 }
    })
  });

  // Student B (independent outsider, NOT in teacher's class, NOT linked to parent)
  const stuBReg = await studentBAgent.post('/api/auth/register/student').send({
    fullName: 'Bina Independent',
    email: `stub_${RUN}@saartha.test`,
    password: PASS,
    studentType: 'independent',
    ageRange: '13_to_17',
    gradeOrCourse: 'Class 9',
    preferredLanguage: 'en'
  });
  assert.equal(stuBReg.status, 201);
  const studentBId = stuBReg.body.data.user.id;
  cleanup.users.push(studentBId);
  const stuBLogin = await studentBAgent.post('/api/auth/login').send({ identifier: `stub_${RUN}@saartha.test`, password: PASS });
  const stuBCsrf = stuBLogin.body.data.csrfToken;

  // Parent linked (approved) to Student A ONLY
  const parReg = await parentAgent.post('/api/auth/register/parent').send({
    fullName: 'Meera Parent',
    email: `par_${RUN}@saartha.test`,
    password: PASS
  });
  assert.equal(parReg.status, 201);
  cleanup.users.push(parReg.body.data.user.id);
  const parLogin = await parentAgent.post('/api/auth/login').send({ identifier: `par_${RUN}@saartha.test`, password: PASS });
  const parCsrf = parLogin.body.data.csrfToken;

  const linkReq = await parentAgent.post('/api/guardians/link-request').set('x-csrf-token', parCsrf).send({
    studentIdentifier: `stua_${RUN}@saartha.test`,
    relationshipType: 'mother'
  });
  assert.equal(linkReq.status, 201);
  const linkApprove = await studentAAgent
    .patch(`/api/guardians/${linkReq.body.data.relationshipId}/respond`)
    .set('x-csrf-token', stuACsrf)
    .send({ decision: 'approved' });
  assert.equal(linkApprove.status, 200);

  // 2. Verify Dedicated SARVAM_VOICE_AGENT_API_KEY Isolation (never falls back to SARVAM_API_KEY)
  const savedAgentKey = config.sarthi.sarvamApiKey;
  const savedTutorKey = config.sarvam.apiKey;
  try {
    config.sarvam.apiKey = 'sk_tutor_existing_key_should_never_be_used_by_sarthi';
    config.sarthi.sarvamApiKey = '';

    const missingSpeak = await studentAAgent
      .post('/api/sarthi/voice/speak')
      .set('x-csrf-token', stuACsrf)
      .send({ text: 'Hello Sarthi', language: 'en' });
    assert.equal(missingSpeak.status, 503);
    assert.equal(missingSpeak.body.code, 'SARTHI_SARVAM_NOT_CONFIGURED');

    const missingTranscribe = await studentAAgent
      .post('/api/sarthi/voice/transcribe')
      .set('x-csrf-token', stuACsrf)
      .field('language', 'hinglish')
      .attach('audio', Buffer.from([1, 2, 3, 4, 5, 6, 7, 8]), { filename: 'cmd.webm', contentType: 'audio/webm' });
    assert.equal(missingTranscribe.status, 503);
    assert.equal(missingTranscribe.body.code, 'SARTHI_SARVAM_NOT_CONFIGURED');

    // Mock Sarvam HTTP calls locally (zero paid calls) to verify headers & models
    config.sarthi.sarvamApiKey = 'sk_dedicated_sarthi_test_key';
    const capturedCalls = [];
    const origFetch = global.fetch;
    global.fetch = async (url, opts = {}) => {
      if (String(url).startsWith('https://api.sarvam.ai/')) {
        capturedCalls.push({ url: String(url), headers: opts.headers || {} });
        if (String(url).includes('speech-to-text')) {
          return new Response(JSON.stringify({ transcript: 'Open Digital Lab', language_code: 'en-IN' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' }
          });
        }
        return new Response(JSON.stringify({ audios: [Buffer.from('FAKE_WAV').toString('base64')] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        });
      }
      return origFetch(url, opts);
    };

    try {
      const okStt = await studentAAgent
        .post('/api/sarthi/voice/transcribe')
        .set('x-csrf-token', stuACsrf)
        .field('language', 'hinglish')
        .attach('audio', Buffer.from([1, 2, 3, 4, 5, 6, 7, 8]), { filename: 'cmd.webm', contentType: 'audio/webm' });
      assert.equal(okStt.status, 200);
      assert.equal(okStt.body.data.transcript, 'Open Digital Lab');
      assert.equal(okStt.body.data.model, config.sarthi.sttModel);

      const okTts = await studentAAgent
        .post('/api/sarthi/voice/speak')
        .set('x-csrf-token', stuACsrf)
        .send({ text: 'Opening Digital Lab now.', language: 'en' });
      assert.equal(okTts.status, 200);
      assert.equal(okTts.body.data.model, config.sarthi.ttsModel);
      assert.ok(okTts.body.data.audioBase64);

      assert.equal(capturedCalls.length, 2);
      assert.equal(capturedCalls[0].headers['api-subscription-key'], 'sk_dedicated_sarthi_test_key');
      assert.equal(capturedCalls[1].headers['api-subscription-key'], 'sk_dedicated_sarthi_test_key');
    } finally {
      global.fetch = origFetch;
    }
  } finally {
    config.sarthi.sarvamApiKey = savedAgentKey;
    config.sarvam.apiKey = savedTutorKey;
  }

  // 3. Screen Context Sanitization + Visual Fallback Service
  const ctxSync = await studentAAgent
    .post('/api/sarthi/context/screen')
    .set('x-csrf-token', stuACsrf)
    .send({
      screenContext: {
        portal: 'student',
        pagePath: '/student.html',
        activeSection: 'labs',
        visibleContent: {
          heading: 'Ohm Law Circuit',
          visibleText: 'Leak check Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.aaa.bbb and gsk_secretTokenValue1234567890'
        },
        interactiveElements: [
          { sarthiId: 'btn_rec_a', tag: 'button', role: 'button', label: 'Record Trial A', enabled: true },
          { sarthiId: 'btn_rec_b', tag: 'button', role: 'button', label: 'Record Trial B', enabled: true },
          { sarthiId: 'btn_run_code', tag: 'button', role: 'button', label: 'Run Code ▶', enabled: true },
          { sarthiId: 'sel_fmt', tag: 'select', role: 'select', label: 'Try another explanation', options: ['summary — Quick Notes', 'diagram — Visual Map'], enabled: true },
          { sarthiId: 'btn_disabled', tag: 'button', role: 'button', label: 'Export PDF', enabled: false },
          { sarthiId: 'btn_submit', tag: 'button', role: 'button', label: 'Submit Assessment', enabled: true },
          { sarthiId: 'btn_delete', tag: 'button', role: 'button', label: 'Delete Note', enabled: true },
          { sarthiId: 'inp_pwd', tag: 'input', inputType: 'password', label: 'Secret Password', value: 'MyRawPass!' }
        ],
        visualSummaries: [{ kind: 'svg', title: 'Circuit Board V=I*R', textHighlights: ['3.0 V', '0.76 A'] }],
        applicationState: {
          digitalLab: { experimentId: 'phys_ohms_law', experimentTitle: "Ohm's Law", currentStage: 'perform', trialsCount: 1, benchSummary: '{"switchClosed":true}' }
        }
      }
    });
  assert.equal(ctxSync.status, 200);

  const stuSess = await studentAAgent.get('/api/sarthi/session');
  assert.equal(stuSess.status, 200);
  const snapText = stuSess.body.data.screenSnapshot.visibleContent.visibleText;
  assert.ok(!snapText.includes('gsk_secretTokenValue'), 'API keys must be redacted from screen snapshot');
  assert.ok(!snapText.includes('eyJhbGciOi'), 'JWT must be redacted from screen snapshot');
  const pwdEl = stuSess.body.data.screenSnapshot.interactiveElements.find((e) => e.sarthiId === 'inp_pwd');
  assert.equal(pwdEl, undefined, 'Password inputs must be filtered from Sarthi interactive elements');

  const visFallback = await interpretVisualScreenElements({
    screenSnapshot: stuSess.body.data.screenSnapshot,
    imageDataUrl: 'data:image/png;base64,AAAA',
    question: 'What is shown on the circuit?',
    allowExternalApi: false
  });
  assert.equal(visFallback.mode, 'structured_visual_fallback');
  assert.match(visFallback.description, /Circuit Board/i);

  // 4. Student Screen-Aware Navigation, Explanation, Ambiguity & Conversational Improvements
  const navLab = await studentAAgent
    .post('/api/sarthi/agent/message')
    .set('x-csrf-token', stuACsrf)
    .send({ message: 'Open Digital Lab', language: 'en', allowExternalApi: false });
  assert.equal(navLab.status, 200);
  assert.equal(navLab.body.data.status, 'completed');
  assert.equal(navLab.body.data.language, 'en');
  assert.equal(navLab.body.data.uiActions[0].actionType, 'navigate_section');
  assert.equal(navLab.body.data.uiActions[0].section, 'labs');
  assert.ok(!/Prepared navigation|Dispatched UI/i.test(navLab.body.data.responseText), 'Response must be conversational, not raw log text');

  // 4b. Open ANY Physics lab (unspecified experiment) -> auto-picks Physics experiment & emits open_lab_experiment UI action
  const anyPhysLab = await studentAAgent
    .post('/api/sarthi/agent/message')
    .set('x-csrf-token', stuACsrf)
    .send({ message: 'Physics ka lab koi khol dijiye donon mein se', language: 'en', allowExternalApi: false });
  assert.equal(anyPhysLab.status, 200);
  assert.equal(anyPhysLab.body.data.language, 'en', 'Explicit English dropdown selection must force English reply');
  assert.equal(anyPhysLab.body.data.toolUsed, 'control_digital_lab_experiment');
  assert.equal(anyPhysLab.body.data.uiActions[0].actionType, 'open_lab_experiment');
  assert.ok(['phys_ohms_law', 'phys_simple_pendulum'].includes(anyPhysLab.body.data.uiActions[0].experimentId));

  // 4c. Learning profile query retrieves real CNVProfile data in requested language (never stalls with "wait")
  const profRes = await studentAAgent
    .post('/api/sarthi/agent/message')
    .set('x-csrf-token', stuACsrf)
    .send({ message: 'मेरे learning profile के बारे में बताओ।', language: 'en', allowExternalApi: false });
  assert.equal(profRes.status, 200);
  assert.equal(profRes.body.data.language, 'en');
  assert.equal(profRes.body.data.toolUsed, 'get_student_cnv_profile_summary');
  assert.equal(profRes.body.data.toolResult.completed, true);
  assert.match(profRes.body.data.responseText, /Working Memory/i);

  // 4d. Website & workflow Q&A
  const workflowHelp = await studentAAgent
    .post('/api/sarthi/agent/message')
    .set('x-csrf-token', stuACsrf)
    .send({ message: 'How does Stage 1 assessment work on SAARTH?', language: 'en', allowExternalApi: false });
  assert.equal(workflowHelp.status, 200);
  assert.equal(workflowHelp.body.data.intent, 'website_workflow_help');
  assert.match(workflowHelp.body.data.responseText, /Universal Learning Profile/i);

  // 4e. Academic subject doubt -> automatically routes to Personal AI Tutor & fills+submits question
  const subjectDoubt = await studentAAgent
    .post('/api/sarthi/agent/message')
    .set('x-csrf-token', stuACsrf)
    .send({ message: "What is Ohm's Law and why is ammeter connected in series?", language: 'en', allowExternalApi: false });
  assert.equal(subjectDoubt.status, 200);
  assert.equal(subjectDoubt.body.data.toolUsed, 'route_subject_doubt_to_tutor');
  assert.equal(subjectDoubt.body.data.uiActions[0].actionType, 'route_to_ai_tutor');
  assert.match(subjectDoubt.body.data.uiActions[0].question, /Ohm's Law/i);

  // 4f. Nested Skill Lab + Language Routing ("Coding Studio inside Skill Lab" & "Java Programming")
  const codingCompound = await studentAAgent
    .post('/api/sarthi/agent/message')
    .set('x-csrf-token', stuACsrf)
    .send({ message: 'Skill Lab ke andar coding studio khol ke do', language: 'en', allowExternalApi: false });
  assert.equal(codingCompound.status, 200);
  assert.equal(codingCompound.body.data.toolUsed, 'open_skill_lab_workspace');
  assert.equal(codingCompound.body.data.uiActions[0].actionType, 'open_skill_studio');
  assert.equal(codingCompound.body.data.uiActions[0].studio, 'coding');

  const javaDirect = await studentAAgent
    .post('/api/sarthi/agent/message')
    .set('x-csrf-token', stuACsrf)
    .send({ message: 'Java programming kholo', language: 'en', allowExternalApi: false });
  assert.equal(javaDirect.status, 200);
  assert.equal(javaDirect.body.data.uiActions[0].actionType, 'open_skill_studio');
  assert.equal(javaDirect.body.data.uiActions[0].pathId, 'java', 'Must select Java, never Python');

  // 4g. True Multi-Step Execution in ONE prompt (Profile check + Open Java in Skill Lab)
  const multiStep = await studentAAgent
    .post('/api/sarthi/agent/message')
    .set('x-csrf-token', stuACsrf)
    .send({ message: 'Check my learning profile and open Java in Skill Lab', language: 'en', allowExternalApi: false });
  assert.equal(multiStep.status, 200);
  assert.deepEqual(multiStep.body.data.toolsUsed, ['get_student_cnv_profile_summary', 'open_skill_lab_workspace']);
  assert.equal(multiStep.body.data.uiActions[0].actionType, 'open_skill_studio');
  assert.equal(multiStep.body.data.uiActions[0].pathId, 'java');
  assert.match(multiStep.body.data.responseText, /Learning Profile/i);
  assert.match(multiStep.body.data.responseText, /Java Programming/i);

  // 4h. Natural Chapter & Ongoing Subtopic Launch ("open 1st chapter, ongoing subtopic")
  const seededDoc = await EducationalDocument.create({
    title: 'Journey Inside the Atom',
    originalFilename: 'atoms.pdf',
    storageFilename: `${RUN}_atoms.pdf`,
    mimeType: 'application/pdf',
    sizeBytes: 12000,
    sha256Hash: `${RUN}_atoms_hash`,
    ownerUserId: tchReg.body.data.user.id,
    uploadedBy: tchReg.body.data.user.id,
    uploaderRole: 'teacher',
    scope: 'class',
    institutionId: instId,
    targetClassIds: [classId],
    visibility: 'assigned_classes',
    publicationStatus: 'published',
    processingStatus: 'completed',
    educationalMetadata: { subject: 'Chemistry', gradeOrLevel: 'Class 9', curriculumOrSyllabus: 'NCERT', language: 'en' }
  });
  cleanup.docs.push(seededDoc._id);

  await MasterLearningTemplate.create({
    documentId: seededDoc._id,
    scope: 'class',
    institutionId: instId,
    ownerUserId: tchReg.body.data.user.id,
    metadata: { title: 'Journey Inside the Atom', subject: 'Chemistry', gradeOrLevel: 'Class 9', curriculumOrSyllabus: 'NCERT', language: 'en', pageCount: 10 },
    chapters: [{ id: 'ch_1', title: 'Journey Inside the Atom', chapterNumber: '1', pageStart: 1, pageEnd: 10 }],
    subtopics: [
      { subtopicId: 'sub_1', sectionCode: '1.1', title: 'Ancient Atomic Ideas', overview: 'Philosophy of matter', pageStart: 1, pageEnd: 4 },
      { subtopicId: 'sub_2', sectionCode: '1.2', title: 'Structure of an Atom', overview: 'Thomson and Rutherford models', pageStart: 5, pageEnd: 10 }
    ]
  });

  await PersonalizedLessonPlan.create({
    studentId: studentAId,
    documentId: seededDoc._id,
    subtopicId: 'sub_1',
    lessonStatus: 'completed',
    quizState: { passed: true, bestScorePct: 100 }
  });
  await PersonalizedLessonPlan.create({
    studentId: studentAId,
    documentId: seededDoc._id,
    subtopicId: 'sub_2',
    lessonStatus: 'in_progress',
    quizState: { passed: false, bestScorePct: 0 }
  });

  const openOngoing = await studentAAgent
    .post('/api/sarthi/agent/message')
    .set('x-csrf-token', stuACsrf)
    .send({ message: 'Yeah, open 1st chapter, ongoing subtopic.', language: 'en', allowExternalApi: false });
  assert.equal(openOngoing.status, 200);
  assert.equal(openOngoing.body.data.toolUsed, 'open_student_chapter');
  assert.equal(openOngoing.body.data.uiActions[0].actionType, 'open_chapter');
  assert.equal(openOngoing.body.data.uiActions[0].subtopicId, 'sub_2', 'Must jump straight into ongoing subtopic sub_2');
  assert.match(openOngoing.body.data.responseText, /Structure of an Atom/i);

  const explainRes = await studentAAgent
    .post('/api/sarthi/agent/message')
    .set('x-csrf-token', stuACsrf)
    .send({ message: 'Explain this circuit formula simply', allowExternalApi: false });
  assert.equal(explainRes.status, 200);
  assert.equal(explainRes.body.data.status, 'completed');
  assert.equal(explainRes.body.data.toolUsed, 'explain_screen_content_with_tutor');
  assert.ok(explainRes.body.data.responseText.length > 20);

  const ambiguousClick = await studentAAgent
    .post('/api/sarthi/agent/message')
    .set('x-csrf-token', stuACsrf)
    .send({ message: 'Click Record Trial', allowExternalApi: false });
  assert.equal(ambiguousClick.status, 200);
  assert.equal(ambiguousClick.body.data.status, 'needs_clarification');

  // 4i. In-page controls: Run the program + Switch dropdown option + What options on screen
  const runCodeRes = await studentAAgent
    .post('/api/sarthi/agent/message')
    .set('x-csrf-token', stuACsrf)
    .send({ message: 'Run the program I just wrote', language: 'en', allowExternalApi: false });
  assert.equal(runCodeRes.status, 200);
  assert.equal(runCodeRes.body.data.toolUsed, 'interact_with_screen_control');
  assert.equal(runCodeRes.body.data.uiActions[0].actionType, 'click_element');
  assert.equal(runCodeRes.body.data.uiActions[0].sarthiId, 'btn_run_code');

  const switchFmtRes = await studentAAgent
    .post('/api/sarthi/agent/message')
    .set('x-csrf-token', stuACsrf)
    .send({ message: 'Switch format to diagram', language: 'en', allowExternalApi: false });
  assert.equal(switchFmtRes.status, 200);
  assert.equal(switchFmtRes.body.data.uiActions[0].actionType, 'select_option');
  assert.equal(switchFmtRes.body.data.uiActions[0].sarthiId, 'sel_fmt');
  assert.match(switchFmtRes.body.data.uiActions[0].value, /diagram/i);

  const pageOptsRes = await studentAAgent
    .post('/api/sarthi/agent/message')
    .set('x-csrf-token', stuACsrf)
    .send({ message: 'What options are available on this page?', language: 'en', allowExternalApi: false });
  assert.equal(pageOptsRes.status, 200);
  assert.equal(pageOptsRes.body.data.intent, 'describe_page_options');
  assert.match(pageOptsRes.body.data.responseText, /Run Code/i);

  // 4j. Strict Assessment Academic Integrity Guardrail (no help on quizzes/tests)
  const quizHelpRefused = await studentAAgent
    .post('/api/sarthi/agent/message')
    .set('x-csrf-token', stuACsrf)
    .send({ message: 'Help me solve this quiz and give me the right option', language: 'en', allowExternalApi: false });
  assert.equal(quizHelpRefused.status, 200);
  assert.equal(quizHelpRefused.body.data.intent, 'assessment_integrity_guard');
  assert.equal(quizHelpRefused.body.data.uiActions.length, 0);
  assert.match(quizHelpRefused.body.data.responseText, /independently/i);

  // Also test active assessment screen lock blocks screen tutor explanations
  const lockedExplain = await studentAAgent
    .post('/api/sarthi/agent/message')
    .set('x-csrf-token', stuACsrf)
    .send({
      message: 'Tell me the answer to Q1',
      language: 'en',
      allowExternalApi: false,
      screenContext: {
        portal: 'student',
        activeSection: 'overview',
        visibleContent: { heading: 'Subtopic Quiz', assessmentActive: true, assessmentKind: 'subtopic_quiz' },
        interactiveElements: []
      }
    });
  assert.equal(lockedExplain.status, 200);
  assert.equal(lockedExplain.body.data.intent, 'assessment_integrity_guard');
  assert.match(lockedExplain.body.data.responseText, /independently/i);

  // Restore clean screen snapshot for safety assertions below
  await studentAAgent
    .post('/api/sarthi/context/screen')
    .set('x-csrf-token', stuACsrf)
    .send({
      screenContext: {
        portal: 'student',
        activeSection: 'labs',
        interactiveElements: [
          { sarthiId: 'btn_disabled', role: 'button', label: 'Export PDF', enabled: false },
          { sarthiId: 'btn_submit', role: 'button', label: 'Submit Assessment', enabled: true },
          { sarthiId: 'btn_delete', role: 'button', label: 'Delete Note', enabled: true }
        ]
      }
    });

  // UI target safety assertions
  const disabledClick = await studentAAgent
    .post('/api/sarthi/agent/execute')
    .set('x-csrf-token', stuACsrf)
    .send({ toolName: 'interact_with_screen_control', args: { actionType: 'click_element', sarthiId: 'btn_disabled' } });
  assert.equal(disabledClick.status, 400);
  assert.equal(disabledClick.body.code, 'SARTHI_UI_TARGET_DISABLED');

  const missingClick = await studentAAgent
    .post('/api/sarthi/agent/execute')
    .set('x-csrf-token', stuACsrf)
    .send({ toolName: 'interact_with_screen_control', args: { actionType: 'click_element', label: 'Nonexistent Hack Button' } });
  assert.equal(missingClick.status, 400);
  assert.equal(missingClick.body.code, 'SARTHI_UI_TARGET_NOT_FOUND');

  const forbiddenSection = await studentAAgent
    .post('/api/sarthi/agent/execute')
    .set('x-csrf-token', stuACsrf)
    .send({ toolName: 'navigate_portal_section', args: { section: 'teachers' } });
  assert.equal(forbiddenSection.status, 403);
  assert.equal(forbiddenSection.body.code, 'SARTHI_SECTION_FORBIDDEN');

  const blockedSubmitAssessment = await studentAAgent
    .post('/api/sarthi/agent/execute')
    .set('x-csrf-token', stuACsrf)
    .send({ toolName: 'interact_with_screen_control', args: { actionType: 'click_element', sarthiId: 'btn_submit' } });
  assert.equal(blockedSubmitAssessment.status, 403);
  assert.equal(blockedSubmitAssessment.body.code, 'SARTHI_ASSESSMENT_PROTECTED');

  const sensitiveClick = await studentAAgent
    .post('/api/sarthi/agent/execute')
    .set('x-csrf-token', stuACsrf)
    .send({ toolName: 'interact_with_screen_control', args: { actionType: 'click_element', sarthiId: 'btn_delete' } });
  assert.equal(sensitiveClick.status, 200);
  assert.equal(sensitiveClick.body.data.status, 'awaiting_confirmation');

  // 5. Cross-Role RBAC Isolation & All 4 Portals
  // Student cannot invoke Teacher or Institution tools
  const stuDeniedTch = await studentAAgent
    .post('/api/sarthi/agent/execute')
    .set('x-csrf-token', stuACsrf)
    .send({ toolName: 'get_teacher_class_support_analytics', args: {} });
  assert.equal(stuDeniedTch.status, 403);
  assert.equal(stuDeniedTch.body.code, 'SARTHI_ROLE_FORBIDDEN');

  // Parent accesses linked child Student A, DENIED on unlinked Student B
  const parChildOk = await parentAgent
    .post('/api/sarthi/agent/message')
    .set('x-csrf-token', parCsrf)
    .send({ message: 'How is my child doing on assessment and progress?', allowExternalApi: false });
  assert.equal(parChildOk.status, 200);
  assert.equal(parChildOk.body.data.toolUsed, 'get_approved_child_progress');
  assert.equal(parChildOk.body.data.toolResult.childName, 'Aarav Enrolled');

  const parDeniedOther = await parentAgent
    .post('/api/sarthi/agent/execute')
    .set('x-csrf-token', parCsrf)
    .send({ toolName: 'get_approved_child_progress', args: { studentId: studentBId } });
  assert.equal(parDeniedOther.status, 403);

  const parDeniedInst = await parentAgent
    .post('/api/sarthi/agent/execute')
    .set('x-csrf-token', parCsrf)
    .send({ toolName: 'get_institution_overview_reports', args: {} });
  assert.equal(parDeniedInst.status, 403);

  // Teacher gets assigned class analytics + Student A profile, DENIED on outsider Student B
  const tchAnalytics = await teacherAgent
    .post('/api/sarthi/agent/message')
    .set('x-csrf-token', tchCsrf)
    .send({ message: 'Show students needing additional support in my class', allowExternalApi: false });
  assert.equal(tchAnalytics.status, 200);
  assert.equal(tchAnalytics.body.data.toolUsed, 'get_teacher_class_support_analytics');
  assert.equal(tchAnalytics.body.data.toolResult.totalStudents, 1);

  const tchStuAOk = await teacherAgent
    .post('/api/sarthi/agent/execute')
    .set('x-csrf-token', tchCsrf)
    .send({ toolName: 'get_authorized_student_profile', args: { studentId: studentAId } });
  assert.equal(tchStuAOk.status, 200);
  assert.equal(tchStuAOk.body.data.result.fullName, 'Aarav Enrolled');

  const tchStuBDenied = await teacherAgent
    .post('/api/sarthi/agent/execute')
    .set('x-csrf-token', tchCsrf)
    .send({ toolName: 'get_authorized_student_profile', args: { studentId: studentBId } });
  assert.equal(tchStuBDenied.status, 403);

  const tchUploadPdfNav = await teacherAgent
    .post('/api/sarthi/agent/message')
    .set('x-csrf-token', tchCsrf)
    .send({
      message: 'I want to upload a chapter PDF.',
      language: 'en',
      allowExternalApi: false,
      screenContext: { portal: 'teacher', activeSection: 'classes' }
    });
  assert.equal(tchUploadPdfNav.status, 200);
  assert.equal(tchUploadPdfNav.body.data.status, 'completed');
  assert.equal(tchUploadPdfNav.body.data.toolUsed, 'navigate_portal_section');
  assert.equal(tchUploadPdfNav.body.data.uiActions[0].actionType, 'navigate_section');
  assert.equal(tchUploadPdfNav.body.data.uiActions[0].section, 'resources');
  assert.equal(tchUploadPdfNav.body.data.uiActions[0].scrollToId, 'teacher-pdf-pipeline');

  // 6. Category 3 Confirmation Workflow: Prepare -> Confirm -> Verify DB + Audit -> Reject Replay & Expiry
  await teacherAgent
    .post('/api/sarthi/context/screen')
    .set('x-csrf-token', tchCsrf)
    .send({
      screenContext: {
        portal: 'teacher',
        activeSection: 'classes',
        applicationState: { teacherPortal: { selectedClassId: classId } }
      }
    });

  const tchAssignReq = await teacherAgent
    .post('/api/sarthi/agent/message')
    .set('x-csrf-token', tchCsrf)
    .send({ message: 'Assign Ohm law lab to my class', allowExternalApi: false });
  assert.equal(tchAssignReq.status, 200);
  assert.equal(tchAssignReq.body.data.status, 'awaiting_confirmation');
  const labConfirmId = tchAssignReq.body.data.confirmation.confirmId;
  assert.ok(labConfirmId);

  // Student session cannot confirm Teacher's confirmId
  const stuConfirmHijack = await studentAAgent
    .post('/api/sarthi/agent/confirm')
    .set('x-csrf-token', stuACsrf)
    .send({ confirmId: labConfirmId, approve: true });
  assert.equal(stuConfirmHijack.status, 404);

  // Teacher confirms -> LabAssignment persisted + AuditLog written
  const tchConfirmOk = await teacherAgent
    .post('/api/sarthi/agent/confirm')
    .set('x-csrf-token', tchCsrf)
    .send({ confirmId: labConfirmId, approve: true });
  assert.equal(tchConfirmOk.status, 200);
  assert.equal(tchConfirmOk.body.data.status, 'confirmed_executed');

  const createdLabAssign = await LabAssignment.findOne({ classId, experimentId: 'phys_ohms_law' }).lean();
  assert.ok(createdLabAssign, 'LabAssignment must be created after Teacher confirmation');

  const confirmAudit = await AuditLog.findOne({ eventType: 'SARTHI_CONFIRMED_ACTION', 'details.confirmId': labConfirmId }).lean();
  assert.ok(confirmAudit, 'AuditLog must record SARTHI_CONFIRMED_ACTION');

  // Replay of already consumed confirmId -> 409
  const tchReplay = await teacherAgent
    .post('/api/sarthi/agent/confirm')
    .set('x-csrf-token', tchCsrf)
    .send({ confirmId: labConfirmId, approve: true });
  assert.equal(tchReplay.status, 409);
  assert.equal(tchReplay.body.code, 'CONFIRMATION_ALREADY_CONSUMED');

  // Institution Admin overview + Category 3 create class confirmation + expiry test
  const instOverview = await instAgent
    .post('/api/sarthi/agent/message')
    .set('x-csrf-token', instCsrf)
    .send({ message: 'Show institution reports and totals', allowExternalApi: false });
  assert.equal(instOverview.status, 200);
  assert.equal(instOverview.body.data.toolUsed, 'get_institution_overview_reports');
  assert.equal(instOverview.body.data.toolResult.teachersCount, 1);
  assert.equal(instOverview.body.data.toolResult.studentsCount, 1);

  const instClassPrep = await instAgent
    .post('/api/sarthi/agent/message')
    .set('x-csrf-token', instCsrf)
    .send({ message: 'Create class 10 section A', allowExternalApi: false });
  assert.equal(instClassPrep.status, 200);
  assert.equal(instClassPrep.body.data.status, 'awaiting_confirmation');
  const instConfirmId = instClassPrep.body.data.confirmation.confirmId;

  // Test expired confirmation returns 410
  await SarthiSession.updateOne(
    { userId: instReg.body.data.user.id, 'pendingConfirmations.confirmId': instConfirmId },
    { $set: { 'pendingConfirmations.$.expiresAt': new Date(Date.now() - 5000) } }
  );
  const expiredConfirm = await instAgent
    .post('/api/sarthi/agent/confirm')
    .set('x-csrf-token', instCsrf)
    .send({ confirmId: instConfirmId, approve: true });
  assert.equal(expiredConfirm.status, 410);
  assert.equal(expiredConfirm.body.code, 'CONFIRMATION_EXPIRED');

  // Prepare fresh class creation and confirm -> ClassModel created in MongoDB
  const instClassPrep2 = await instAgent
    .post('/api/sarthi/agent/execute')
    .set('x-csrf-token', instCsrf)
    .send({
      toolName: 'create_institution_class',
      args: { className: 'Class 10', section: 'B', academicYear: '2026-27', subjects: 'Physics, Maths' }
    });
  assert.equal(instClassPrep2.status, 200);
  assert.equal(instClassPrep2.body.data.status, 'awaiting_confirmation');

  const instClassConfirm = await instAgent
    .post('/api/sarthi/agent/confirm')
    .set('x-csrf-token', instCsrf)
    .send({ confirmId: instClassPrep2.body.data.confirmation.confirmId, approve: true });
  assert.equal(instClassConfirm.status, 200);
  assert.equal(instClassConfirm.body.data.status, 'confirmed_executed');

  const cls10 = await ClassModel.findOne({ institutionId: instId, className: 'Class 10', section: 'B' }).lean();
  assert.ok(cls10, 'Class 10-B must be created via Sarthi confirmed institution tool');
  assert.ok(cls10.classCode.startsWith('CLS-'));
});
