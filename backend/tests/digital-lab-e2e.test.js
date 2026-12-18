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
const EducationalDocument = require('../models/EducationalDocument');
const MasterLearningTemplate = require('../models/MasterLearningTemplate');
const KnowledgeGraphNode = require('../models/KnowledgeGraphNode');
const LabSession = require('../models/LabSession');
const LabAssignment = require('../models/LabAssignment');
const TutorConversation = require('../models/TutorConversation');
const TutorLearningEvent = require('../models/TutorLearningEvent');
const AuditLog = require('../models/AuditLog');
const { CNV_DIMENSIONS } = require('../services/assessment/cnvCatalogService');
const { toNaturalVoiceText } = require('../services/tutor/groqTutorService');
const { buildLabAiTutorContext } = require('../services/lab/labContextService');
const { LAB_EXPERIMENTS } = require('../services/lab/labExperimentDefinitions');

const RUN = `lab_e2e_${Date.now()}`;
const PASS = 'LabTestPass!99';

const cleanup = {
  users: [],
  institutions: [],
  classes: [],
  docs: [],
  labSessions: []
};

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
      evidenceConfidence: 0.85,
      confidence: 0.85,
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
    TutorLearningEvent.deleteMany({ studentId: { $in: cleanup.users } }),
    TutorConversation.deleteMany({ studentId: { $in: cleanup.users } }),
    LabSession.deleteMany({ $or: [{ studentId: { $in: cleanup.users } }, { sessionId: { $in: cleanup.labSessions } }] }),
    LabAssignment.deleteMany({ classId: { $in: cleanup.classes } }),
    KnowledgeGraphNode.deleteMany({ primaryDocumentId: { $in: cleanup.docs } }),
    MasterLearningTemplate.deleteMany({ documentId: { $in: cleanup.docs } }),
    EducationalDocument.deleteMany({ _id: { $in: cleanup.docs } }),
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

test('Digital Laboratory Full Flow: Syllabus & KG Discovery, Ohm Law, Pendulum, Acid-Base, Titration, CNV, Tutor, Security & Teacher RBAC', async () => {
  const instAgent = request.agent(app);
  const teacherAgent = request.agent(app);
  const outsiderTeacherAgent = request.agent(app);
  const studentAAgent = request.agent(app);
  const studentBAgent = request.agent(app);
  const juniorStudentAgent = request.agent(app);

  // 1. Institution + Class 9 (Chemistry subject only initially, Physics unassigned)
  const instReg = await instAgent.post('/api/auth/register/institution-admin').send({
    fullName: 'Lab Principal',
    email: `inst_${RUN}@saartha.test`,
    password: PASS,
    institutionName: `Lab Academy ${RUN}`,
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
    subjects: 'Chemistry'
  });
  assert.equal(clsRes.status, 201);
  const classId = clsRes.body.data.classItem._id;
  const classCode = clsRes.body.data.classItem.classCode;
  cleanup.classes.push(classId);

  // 2. Teacher + Outsider Teacher
  const tchReg = await teacherAgent.post('/api/auth/register/teacher').send({
    fullName: 'Lab Teacher',
    email: `tch_${RUN}@saartha.test`,
    password: PASS,
    institutionCode: instCode,
    teachingRole: 'subject_teacher',
    subjectArea: 'Science'
  });
  assert.equal(tchReg.status, 201);
  const teacherId = tchReg.body.data.user.id;
  cleanup.users.push(teacherId);
  const tchLogin = await teacherAgent.post('/api/auth/login').send({ identifier: `tch_${RUN}@saartha.test`, password: PASS });
  const tchCsrf = tchLogin.body.data.csrfToken;
  await teacherAgent.post('/api/classes/teacher-join').set('x-csrf-token', tchCsrf).send({ classCode, subject: 'Science' });

  const outReg = await outsiderTeacherAgent.post('/api/auth/register/teacher').send({
    fullName: 'Outsider Teacher',
    email: `out_${RUN}@saartha.test`,
    password: PASS,
    institutionCode: instCode,
    teachingRole: 'subject_teacher',
    subjectArea: 'History'
  });
  assert.equal(outReg.status, 201);
  cleanup.users.push(outReg.body.data.user.id);
  const outLogin = await outsiderTeacherAgent.post('/api/auth/login').send({ identifier: `out_${RUN}@saartha.test`, password: PASS });
  const outCsrf = outLogin.body.data.csrfToken;

  // 3. Students: Student A (Class 9 + CNV profile), Student B (Class 9 isolate), Junior Student (Class 5)
  const stuAReg = await studentAAgent.post('/api/auth/register/student').send({
    fullName: 'Student Alpha',
    email: `stua_${RUN}@saartha.test`,
    password: PASS,
    studentType: 'institution',
    ageRange: '13_to_17',
    gradeOrCourse: 'Class 9',
    institutionCode: instCode,
    classCode,
    preferredLanguage: 'hi'
  });
  assert.equal(stuAReg.status, 201);
  const studentAId = stuAReg.body.data.user.id;
  cleanup.users.push(studentAId);
  const stuALogin = await studentAAgent.post('/api/auth/login').send({ identifier: `stua_${RUN}@saartha.test`, password: PASS });
  const stuACsrf = stuALogin.body.data.csrfToken;

  const stuBReg = await studentBAgent.post('/api/auth/register/student').send({
    fullName: 'Student Beta',
    email: `stub_${RUN}@saartha.test`,
    password: PASS,
    studentType: 'independent',
    ageRange: '13_to_17',
    gradeOrCourse: 'Class 9',
    preferredLanguage: 'en'
  });
  assert.equal(stuBReg.status, 201);
  cleanup.users.push(stuBReg.body.data.user.id);
  const stuBLogin = await studentBAgent.post('/api/auth/login').send({ identifier: `stub_${RUN}@saartha.test`, password: PASS });
  const stuBCsrf = stuBLogin.body.data.csrfToken;

  const jrReg = await juniorStudentAgent.post('/api/auth/register/student').send({
    fullName: 'Junior Class5',
    email: `stujr_${RUN}@saartha.test`,
    password: PASS,
    studentType: 'independent',
    ageRange: 'under_13',
    gradeOrCourse: 'Class 5',
    preferredLanguage: 'en'
  });
  assert.equal(jrReg.status, 201);
  cleanup.users.push(jrReg.body.data.user.id);
  await juniorStudentAgent.post('/api/auth/login').send({ identifier: `stujr_${RUN}@saartha.test`, password: PASS });

  await CNVProfile.create({
    studentId: studentAId,
    assessmentCompletionStatus: 'completed',
    gradeContext: { gradeBand: 'classes_9_10', grade: 'Class 9', boardOrCurriculum: 'NCERT' },
    languageContext: { preferredLanguage: 'hi' },
    accessibilityRequirements: ['benefited_from_audio_narration', 'preferred_larger_text_during_tasks'],
    dimensions: makeCnvDims({
      workingMemory: { score: 74 },
      numericalProcessing: { score: 66 },
      visualSpatialProcessing: { score: 62 }
    })
  });

  // 4. Seed real KG concept linked to Acid-Base Chemistry doc
  const chemDoc = await EducationalDocument.create({
    title: 'Acids, Bases and Salts',
    originalFilename: 'acids.pdf',
    storageFilename: `${RUN}_chem.pdf`,
    mimeType: 'application/pdf',
    sizeBytes: 12000,
    sha256Hash: `${RUN}_chem_hash`,
    ownerUserId: teacherId,
    uploadedBy: teacherId,
    uploaderRole: 'teacher',
    scope: 'class',
    institutionId: instId,
    targetClassIds: [classId],
    visibility: 'assigned_classes',
    publicationStatus: 'published',
    processingStatus: 'completed',
    educationalMetadata: { subject: 'Chemistry', gradeOrLevel: 'Class 9', curriculumOrSyllabus: 'NCERT', language: 'en' }
  });
  cleanup.docs.push(chemDoc._id);

  await MasterLearningTemplate.create({
    documentId: chemDoc._id,
    scope: 'class',
    institutionId: instId,
    ownerUserId: teacherId,
    metadata: { title: 'Acids, Bases and Salts', subject: 'Chemistry', gradeOrLevel: 'Class 9' },
    chapters: [{ id: 'ch2', title: 'Acids, Bases and Salts', pageStart: 1, pageEnd: 10 }]
  });
  await KnowledgeGraphNode.create({
    stableId: 'concept_acid_litmus',
    nodeKey: `CONCEPT:acid_litmus_${RUN}`,
    nodeType: 'CONCEPT',
    label: 'Acid Base Litmus Indicator',
    normalizedLabel: 'acid base litmus indicator',
    scope: 'class',
    institutionId: instId,
    ownerUserId: teacherId,
    targetClassIds: [classId],
    primaryDocumentId: chemDoc._id,
    sources: [{ documentId: chemDoc._id, pageStart: 2, pageEnd: 2, supportingText: 'Acids turn blue litmus red', extractionMethod: 'native_pdf' }]
  });

  // 5. Catalog Verification: Honest Syllabus Status + Junior Grade Filtering + No Raw CNV Scores Exposed
  const catPreAssign = await studentAAgent.get('/api/labs/catalog');
  assert.equal(catPreAssign.status, 200);
  const expsPre = catPreAssign.body.data.experiments;
  const chemExpPre = expsPre.find((e) => e.experimentId === 'chem_acid_base_indicators');
  const ohmExpPre = expsPre.find((e) => e.experimentId === 'phys_ohms_law');
  assert.equal(chemExpPre.syllabusStatus, 'syllabus_kg_linked');
  assert.ok(chemExpPre.linkedKgConcepts.some((k) => k.conceptId === 'concept_acid_litmus'));
  assert.equal(ohmExpPre.syllabusStatus, 'requires_teacher_config', 'Unmapped Physics must honestly state requires_teacher_config');
  assert.equal(catPreAssign.body.data.cnvAdaptations.flags.stepRecapPinned, true);
  assert.equal(catPreAssign.body.data.cnvAdaptations.flags.comfortableText, true);
  assert.ok(!JSON.stringify(catPreAssign.body.data.cnvAdaptations).includes('74'), 'Raw CNV scores must NEVER be exposed in Lab UI');

  const jrCatalog = await juniorStudentAgent.get('/api/labs/catalog');
  assert.equal(jrCatalog.status, 200);
  assert.equal(jrCatalog.body.data.experiments.length, 0, 'Class 5 student must not receive Class 7-12 lab experiments');

  // Teacher assigns Ohm's Law to Class 9 -> immediately becomes teacher_assigned
  const outAssign = await outsiderTeacherAgent.post('/api/labs/teacher/assignments').set('x-csrf-token', outCsrf).send({
    classId,
    experimentId: 'phys_ohms_law'
  });
  assert.equal(outAssign.status, 403);
  const tchAssign = await teacherAgent.post('/api/labs/teacher/assignments').set('x-csrf-token', tchCsrf).send({
    classId,
    experimentId: 'phys_ohms_law',
    instructions: 'Complete 3 trials and compute R.'
  });
  assert.equal(tchAssign.status, 201);

  const catPostAssign = await studentAAgent.get('/api/labs/catalog?assignedOnly=true');
  assert.equal(catPostAssign.status, 200);
  assert.equal(catPostAssign.body.data.experiments.length, 1);
  assert.equal(catPostAssign.body.data.experiments[0].experimentId, 'phys_ohms_law');
  assert.equal(catPostAssign.body.data.experiments[0].syllabusStatus, 'teacher_assigned');

  // 6. FULL PHYSICS 1: OHM'S LAW SIMULATION, MISTAKE FEEDBACK, CALCULATION & REPORT
  const startOhm = await studentAAgent.post('/api/labs/sessions').set('x-csrf-token', stuACsrf).send({ experimentId: 'phys_ohms_law' });
  assert.equal(startOhm.status, 200);
  const ohmSid = startOhm.body.data.session.sessionId;
  cleanup.labSessions.push(ohmSid);
  assert.equal(startOhm.body.data.session.benchState.trueResistanceOhm, undefined, 'Must hide secret true R from client');

  for (const comp of ['battery', 'resistor', 'ammeter', 'voltmeter', 'switch_key']) {
    await studentAAgent.post(`/api/labs/sessions/${ohmSid}/apparatus`).set('x-csrf-token', stuACsrf).send({ apparatusId: comp });
    await studentAAgent.post(`/api/labs/sessions/${ohmSid}/action`).set('x-csrf-token', stuACsrf).send({
      action: 'place_component',
      payload: { componentId: comp }
    });
  }

  // Test Mistake 1: Ammeter in Parallel -> short-circuit fault & trial rejected
  await studentAAgent.post(`/api/labs/sessions/${ohmSid}/action`).set('x-csrf-token', stuACsrf).send({
    action: 'connect_wire', payload: { meter: 'ammeter', mode: 'parallel' }
  });
  await studentAAgent.post(`/api/labs/sessions/${ohmSid}/action`).set('x-csrf-token', stuACsrf).send({
    action: 'connect_wire', payload: { meter: 'voltmeter', mode: 'parallel' }
  });
  const shortRes = await studentAAgent.post(`/api/labs/sessions/${ohmSid}/action`).set('x-csrf-token', stuACsrf).send({
    action: 'toggle_switch', payload: { closed: true }
  });
  assert.equal(shortRes.body.data.isError, true);
  assert.match(shortRes.body.data.feedback, /short-circuit/i);
  const badTrial = await studentAAgent.post(`/api/labs/sessions/${ohmSid}/trials`).set('x-csrf-token', stuACsrf).send({});
  assert.equal(badTrial.status, 400);

  // Test Mistake 2: Voltmeter in Series -> open path zero current
  await studentAAgent.post(`/api/labs/sessions/${ohmSid}/action`).set('x-csrf-token', stuACsrf).send({
    action: 'connect_wire', payload: { meter: 'ammeter', mode: 'series' }
  });
  const vmErr = await studentAAgent.post(`/api/labs/sessions/${ohmSid}/action`).set('x-csrf-token', stuACsrf).send({
    action: 'connect_wire', payload: { meter: 'voltmeter', mode: 'series' }
  });
  assert.equal(vmErr.body.data.session.benchState.measuredCurrentA, 0);

  // Verify option index diversity across all 16 questions & session option ordering
  const nonZeroIndices = [];
  for (const expDef of Object.values(LAB_EXPERIMENTS)) {
    for (const q of expDef.assessmentQuestions || []) {
      nonZeroIndices.push(q.options.indexOf(q.correctAnswer));
    }
  }
  assert.ok(nonZeroIndices.filter((i) => i > 0).length >= 10, 'Majority of assessment answers must not sit on Option A');
  assert.equal(toNaturalVoiceText('Welcome to SAARTH Digital Lab'), 'Welcome to Saarth Digital Lab');

  // Test terminal-to-terminal wire topology wiring + duplicate-voltage rejection
  const wireTopoRes = await studentAAgent.post(`/api/labs/sessions/${ohmSid}/action`).set('x-csrf-token', stuACsrf).send({
    action: 'connect_wire',
    payload: {
      wires: [
        { from: 'battery_pos', to: 'switch_in' },
        { from: 'switch_out', to: 'ammeter_pos' },
        { from: 'ammeter_neg', to: 'resistor_in' },
        { from: 'voltmeter_pos', to: 'resistor_in' },
        { from: 'voltmeter_neg', to: 'resistor_out' }
      ]
    }
  });
  assert.equal(wireTopoRes.body.data.session.benchState.circuitValid, true);

  const ratios = [];
  for (const vVal of [2.0, 4.0, 6.0]) {
    const vRes = await studentAAgent.post(`/api/labs/sessions/${ohmSid}/action`).set('x-csrf-token', stuACsrf).send({
      action: 'set_voltage', payload: { voltageV: vVal }
    });
    assert.equal(vRes.body.data.session.benchState.circuitValid, true);
    const recRes = await studentAAgent.post(`/api/labs/sessions/${ohmSid}/trials`).set('x-csrf-token', stuACsrf).send({});
    assert.equal(recRes.status, 200);
    ratios.push(recRes.body.data.trialRecorded.calculated.ratioR);
    if (vVal === 2.0) {
      const dupTrialRes = await studentAAgent.post(`/api/labs/sessions/${ohmSid}/trials`).set('x-csrf-token', stuACsrf).send({});
      assert.equal(dupTrialRes.status, 400);
      assert.match(dupTrialRes.body.message || '', /adjust the dc voltage dial/i);
    }
  }
  const meanR = Number((ratios.reduce((a, b) => a + b, 0) / ratios.length).toFixed(2));

  // Verify wrong calculation flagged, accurate calculation accepted
  const wrongCalc = await studentAAgent.post(`/api/labs/sessions/${ohmSid}/calculate`).set('x-csrf-token', stuACsrf).send({
    submittedResult: 999
  });
  assert.equal(wrongCalc.body.data.calculationResult.isWithinTolerance, false);
  const goodCalc = await studentAAgent.post(`/api/labs/sessions/${ohmSid}/calculate`).set('x-csrf-token', stuACsrf).send({
    submittedResult: meanR,
    substitutionText: 'R = mean(V/I)'
  });
  assert.equal(goodCalc.body.data.calculationResult.isWithinTolerance, true);

  const concRes = await studentAAgent.post(`/api/labs/sessions/${ohmSid}/conclusion`).set('x-csrf-token', stuACsrf).send({
    observationSummary: 'Current I increased linearly with voltage V across three trials.',
    relationshipEstablished: 'V is directly proportional to I (V = I * R).',
    finalResultStatement: `Resistance R = ${meanR} Ohm`
  });
  assert.equal(concRes.status, 200);

  const assessRes = await studentAAgent.post(`/api/labs/sessions/${ohmSid}/assessment`).set('x-csrf-token', stuACsrf).send({
    answers: [
      { questionIndex: 0, answer: 'Ammeter in series; Voltmeter in parallel across R' },
      { questionIndex: 1, answer: 'Excessive short-circuit current bypasses R and risks damaging the ammeter' },
      { questionIndex: 2, answer: '5.0 Ω' },
      { questionIndex: 3, answer: 'To prevent heating of the resistor coil so temperature and R stay constant' }
    ]
  });
  assert.equal(assessRes.status, 200);
  assert.equal(assessRes.body.data.passed, true);
  assert.equal(assessRes.body.data.scorePct, 100);
  assert.equal(assessRes.body.data.session.status, 'completed');
  assert.ok(assessRes.body.data.report.trialsRecorded === 3);
  const lastAnswers = assessRes.body.data.session.assessmentState.lastAnswers || [];
  assert.equal(lastAnswers.length, 4);
  assert.ok(lastAnswers.every((a) => a.isCorrect === true && Boolean(a.submittedAnswer) && Boolean(a.expectedAnswer)));

  // Persistence check: leaving and returning retrieves completed session & report
  const persistRes = await studentAAgent.get(`/api/labs/sessions/${ohmSid}`);
  assert.equal(persistRes.status, 200);
  assert.equal(persistRes.body.data.session.status, 'completed');

  // Contextual Lab AI Tutor (Hindi + live experiment context, offline/free test mode)
  const labTutorRes = await studentAAgent.post(`/api/labs/sessions/${ohmSid}/tutor`).set('x-csrf-token', stuACsrf).send({
    question: 'Ammeter को series में क्यों जोड़ते हैं?',
    allowExternalApi: false
  });
  assert.equal(labTutorRes.status, 200);
  assert.equal(labTutorRes.body.data.reply.language, 'hi');

  // Security & Cross-Student Isolation (Student B must get 403 on Student A's lab session!)
  const crossLab = await studentBAgent.get(`/api/labs/sessions/${ohmSid}`);
  assert.equal(crossLab.status, 403);
  const crossAction = await studentBAgent.post(`/api/labs/sessions/${ohmSid}/action`).set('x-csrf-token', stuBCsrf).send({
    action: 'reset_bench'
  });
  assert.equal(crossAction.status, 403);

  // 7. PHYSICS 2: SIMPLE PENDULUM (Angle warning, L vs T^2 physics, calc g)
  const startPend = await studentAAgent.post('/api/labs/sessions').set('x-csrf-token', stuACsrf).send({ experimentId: 'phys_simple_pendulum' });
  const pendSid = startPend.body.data.session.sessionId;
  cleanup.labSessions.push(pendSid);
  await studentAAgent.post(`/api/labs/sessions/${pendSid}/action`).set('x-csrf-token', stuACsrf).send({ action: 'place_apparatus' });
  const angWarn = await studentAAgent.post(`/api/labs/sessions/${pendSid}/action`).set('x-csrf-token', stuACsrf).send({
    action: 'set_angle', payload: { angleDeg: 30 }
  });
  assert.equal(angWarn.body.data.isError, true);
  await studentAAgent.post(`/api/labs/sessions/${pendSid}/action`).set('x-csrf-token', stuACsrf).send({
    action: 'set_angle', payload: { angleDeg: 10 }
  });
  const gVals = [];
  for (const len of [0.5, 0.8, 1.2]) {
    await studentAAgent.post(`/api/labs/sessions/${pendSid}/action`).set('x-csrf-token', stuACsrf).send({
      action: 'set_length', payload: { lengthM: len }
    });
    await studentAAgent.post(`/api/labs/sessions/${pendSid}/action`).set('x-csrf-token', stuACsrf).send({
      action: 'run_oscillations', payload: { oscillationsN: 20 }
    });
    const tRec = await studentAAgent.post(`/api/labs/sessions/${pendSid}/trials`).set('x-csrf-token', stuACsrf).send({});
    assert.equal(tRec.status, 200);
    gVals.push(tRec.body.data.trialRecorded.calculated.calcG);
  }
  const meanG = Number((gVals.reduce((a, b) => a + b, 0) / gVals.length).toFixed(2));
  assert.ok(meanG > 9.3 && meanG < 10.3, `Expected g near 9.81 m/s^2, got ${meanG}`);

  // 8. CHEMISTRY 1: ACID-BASE INDICATORS (PPE guard, cross-contamination guard, authentic color rules)
  const startAb = await studentAAgent.post('/api/labs/sessions').set('x-csrf-token', stuACsrf).send({ experimentId: 'chem_acid_base_indicators' });
  const abSid = startAb.body.data.session.sessionId;
  cleanup.labSessions.push(abSid);

  const ppeDeny = await studentAAgent.post(`/api/labs/sessions/${abSid}/action`).set('x-csrf-token', stuACsrf).send({
    action: 'add_indicator', payload: { sampleId: 'S1', indicator: 'blue_litmus' }
  });
  assert.equal(ppeDeny.body.data.isError, true);
  await studentAAgent.post(`/api/labs/sessions/${abSid}/action`).set('x-csrf-token', stuACsrf).send({ action: 'wear_ppe' });

  const s1Res = await studentAAgent.post(`/api/labs/sessions/${abSid}/action`).set('x-csrf-token', stuACsrf).send({
    action: 'add_indicator', payload: { sampleId: 'S1', indicator: 'blue_litmus' }
  });
  assert.match(s1Res.body.data.session.benchState.tubes.S1.observedColorName, /Red/i);
  const contamErr = await studentAAgent.post(`/api/labs/sessions/${abSid}/action`).set('x-csrf-token', stuACsrf).send({
    action: 'add_indicator', payload: { sampleId: 'S1', indicator: 'phenolphthalein' }
  });
  assert.equal(contamErr.body.data.isError, true);
  await studentAAgent.post(`/api/labs/sessions/${abSid}/trials`).set('x-csrf-token', stuACsrf).send({});

  await studentAAgent.post(`/api/labs/sessions/${abSid}/action`).set('x-csrf-token', stuACsrf).send({
    action: 'add_indicator', payload: { sampleId: 'S3', indicator: 'universal_ph' }
  });
  await studentAAgent.post(`/api/labs/sessions/${abSid}/trials`).set('x-csrf-token', stuACsrf).send({});

  await studentAAgent.post(`/api/labs/sessions/${abSid}/action`).set('x-csrf-token', stuACsrf).send({
    action: 'add_indicator', payload: { sampleId: 'S4', indicator: 'phenolphthalein' }
  });
  await studentAAgent.post(`/api/labs/sessions/${abSid}/trials`).set('x-csrf-token', stuACsrf).send({});

  const abCalc = await studentAAgent.post(`/api/labs/sessions/${abSid}/calculate`).set('x-csrf-token', stuACsrf).send({
    classifications: { S1: 'strong_acid', S3: 'neutral', S4: 'strong_base' }
  });
  assert.equal(abCalc.body.data.calculationResult.isWithinTolerance, true);

  // 9. CHEMISTRY 2: TITRATION (Blind overshoot without indicator, then accurate pale pink endpoint)
  const startTit = await studentAAgent.post('/api/labs/sessions').set('x-csrf-token', stuACsrf).send({ experimentId: 'chem_titration' });
  const titSid = startTit.body.data.session.sessionId;
  cleanup.labSessions.push(titSid);
  await studentAAgent.post(`/api/labs/sessions/${titSid}/action`).set('x-csrf-token', stuACsrf).send({ action: 'wear_ppe' });
  await studentAAgent.post(`/api/labs/sessions/${titSid}/action`).set('x-csrf-token', stuACsrf).send({ action: 'rinse_and_fill_burette' });
  await studentAAgent.post(`/api/labs/sessions/${titSid}/action`).set('x-csrf-token', stuACsrf).send({ action: 'pipette_analyte' });
  await studentAAgent.post(`/api/labs/sessions/${titSid}/action`).set('x-csrf-token', stuACsrf).send({ action: 'add_indicator' });

  // Release 0.5 mL increments until pale_pink_endpoint is detected cleanly
  let endpointFound = false;
  let finalVol = 0;
  for (let i = 0; i < 65; i++) {
    const stepRes = await studentAAgent.post(`/api/labs/sessions/${titSid}/action`).set('x-csrf-token', stuACsrf).send({
      action: 'release_titrant', payload: { volumeMl: 0.5 }
    });
    const st = stepRes.body.data.session.benchState;
    if (st.endpointStatus === 'pale_pink_endpoint') {
      endpointFound = true;
      finalVol = st.currentVolumeAddedMl;
      break;
    }
  }
  assert.equal(endpointFound, true, 'Titration must cleanly detect pale pink equivalence endpoint');
  const titTrial1 = await studentAAgent.post(`/api/labs/sessions/${titSid}/trials`).set('x-csrf-token', stuACsrf).send({});
  assert.equal(titTrial1.status, 200);
  await studentAAgent.post(`/api/labs/sessions/${titSid}/action`).set('x-csrf-token', stuACsrf).send({ action: 'reset_flask_next_trial' });
  await studentAAgent.post(`/api/labs/sessions/${titSid}/action`).set('x-csrf-token', stuACsrf).send({ action: 'pipette_analyte' });
  await studentAAgent.post(`/api/labs/sessions/${titSid}/action`).set('x-csrf-token', stuACsrf).send({ action: 'add_indicator' });
  for (let i = 0; i < 65; i++) {
    const stepRes = await studentAAgent.post(`/api/labs/sessions/${titSid}/action`).set('x-csrf-token', stuACsrf).send({
      action: 'release_titrant', payload: { volumeMl: 0.5 }
    });
    if (stepRes.body.data.session.benchState.endpointStatus === 'pale_pink_endpoint') break;
  }
  await studentAAgent.post(`/api/labs/sessions/${titSid}/trials`).set('x-csrf-token', stuACsrf).send({});
  const calcM1 = Number(((0.10 * finalVol) / 20.0).toFixed(3));
  const titCalc = await studentAAgent.post(`/api/labs/sessions/${titSid}/calculate`).set('x-csrf-token', stuACsrf).send({
    submittedResult: calcM1
  });
  assert.equal(titCalc.body.data.calculationResult.isWithinTolerance, true);

  // 10. Teacher Overview Permission & Visibility Check
  const tchView = await teacherAgent.get('/api/labs/teacher/overview');
  assert.equal(tchView.status, 200);
  assert.ok(tchView.body.data.studentProgress.some((p) => p.experimentId === 'phys_ohms_law' && p.assessmentPassed === true));

  // Verify Stage 6 conclusion context enables Socratic non-spoiler constraint
  const latestOhmSession = await LabSession.findOne({ sessionId: ohmSid }).lean();
  const socraticCtx = await buildLabAiTutorContext({
    studentUserId: latestOhmSession.studentId,
    session: { ...latestOhmSession, currentStage: 'conclusion' },
    question: 'What did I observe in this experiment?'
  });
  assert.equal(socraticCtx.tutorContext.grounded.isLabContext, true);
  assert.match(socraticCtx.tutorContext.grounded.socraticPromptHint, /NEVER write out their Result\/Conclusion summary/i);
});
