process.env.NODE_ENV = 'test';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('../backend/node_modules/mongoose');
const request = require('../backend/node_modules/supertest');

const app = require('../backend/app');
const { runSafeArchitectureMigration } = require('../backend/utils/migrateArchitecture');

const TEST_MONGO_URI = 'mongodb://127.0.0.1:27017/saartha_test_phase2';

function extractCookies(res) {
  const raw = res.headers['set-cookie'] || [];
  return raw.map((c) => c.split(';')[0]).join('; ');
}

describe('SAARTH Streamlined 4-Portal Connectivity & Isolation', () => {
  before(async () => {
    await mongoose.connect(TEST_MONGO_URI);
    await mongoose.connection.db.dropDatabase();
    await runSafeArchitectureMigration();
  });

  after(async () => {
    await mongoose.connection.db.dropDatabase();
    await mongoose.disconnect();
  });

  it('Fast demo flow: Institute ID + Class Code -> instant active Teacher & Student access with strict boundaries', async () => {
    // 1. Institute registers directly -> generates Institution ID (INST-XXXXXXXX)
    const instAReg = await request(app)
      .post('/api/auth/register/institution-admin')
      .send({
        fullName: 'Principal Deshmukh',
        email: 'institute.a@example.com',
        password: 'Password123',
        institutionName: 'Navodaya Model School',
        institutionType: 'school',
        city: 'Bengaluru',
        state: 'Karnataka',
        academicYear: '2026-27'
      });
    assert.equal(instAReg.status, 201);
    const instAId = instAReg.body.data.institution.id;
    const instACode = instAReg.body.data.institution.institutionCode;
    assert.match(instACode, /^INST-[A-F0-9]{8}$/);
    const instACookies = extractCookies(instAReg);
    const instACsrf = instAReg.body.data.csrfToken;

    // Institute B for cross-institution isolation
    const instBReg = await request(app)
      .post('/api/auth/register/institution-admin')
      .send({
        fullName: 'Principal Iyer',
        email: 'institute.b@example.com',
        password: 'Password123',
        institutionName: 'Vidya Kendra School',
        institutionType: 'school',
        academicYear: '2026-27'
      });
    assert.equal(instBReg.status, 201);
    const instBCookies = extractCookies(instBReg);
    const instBCsrf = instBReg.body.data.csrfToken;

    // 2. Institute A creates Class 9 - A and Class 9 - B
    const cls9ARes = await request(app)
      .post('/api/classes')
      .set('Cookie', instACookies)
      .set('X-CSRF-Token', instACsrf)
      .send({
        institutionId: instAId,
        className: 'Class 9',
        section: 'A',
        academicYear: '2026-27',
        subjects: ['Mathematics']
      });
    assert.equal(cls9ARes.status, 201);
    const class9AId = cls9ARes.body.data.classItem._id;
    const class9ACode = cls9ARes.body.data.classItem.classCode;

    const cls9BRes = await request(app)
      .post('/api/classes')
      .set('Cookie', instACookies)
      .set('X-CSRF-Token', instACsrf)
      .send({
        institutionId: instAId,
        className: 'Class 9',
        section: 'B',
        academicYear: '2026-27',
        subjects: ['History']
      });
    assert.equal(cls9BRes.status, 201);
    const class9BId = cls9BRes.body.data.classItem._id;

    // 3. Teacher registers with Institution ID + Class Code -> active immediately (no verification gate)
    const teacherRes = await request(app)
      .post('/api/auth/register/teacher')
      .send({
        fullName: 'Anita Sharma',
        email: 'anita.t@example.com',
        password: 'Password123',
        teachingRole: 'Math Teacher',
        subjectArea: 'Mathematics',
        institutionCode: instACode,
        classCode: class9ACode
      });
    assert.equal(teacherRes.status, 201);
    assert.equal(teacherRes.body.data.user.memberships[0].status, 'active');
    const teacherCookies = extractCookies(teacherRes);
    const teacherCsrf = teacherRes.body.data.csrfToken;

    // Teacher CANNOT create institutions or create arbitrary classes
    const teacherCreateInst = await request(app)
      .post('/api/institutions')
      .set('Cookie', teacherCookies)
      .set('X-CSRF-Token', teacherCsrf)
      .send({ name: 'Rogue School' });
    assert.equal(teacherCreateInst.status, 403);

    const teacherCreateClass = await request(app)
      .post('/api/classes')
      .set('Cookie', teacherCookies)
      .set('X-CSRF-Token', teacherCsrf)
      .send({ institutionId: instAId, className: 'Rogue Class', academicYear: '2026-27' });
    assert.equal(teacherCreateClass.status, 403);

    // Teacher CANNOT access unassigned Class 9 - B
    const unassignedDetail = await request(app)
      .get(`/api/classes/${class9BId}`)
      .set('Cookie', teacherCookies);
    assert.equal(unassignedDetail.status, 403);

    // Teacher publishes resource to Class 9 - A immediately
    const fakePdf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF');
    const pub9A = await request(app)
      .post(`/api/resources/class/${class9AId}`)
      .set('Cookie', teacherCookies)
      .set('X-CSRF-Token', teacherCsrf)
      .field('title', 'Algebra Foundations')
      .field('subject', 'Mathematics')
      .attach('attachment', fakePdf, { filename: 'algebra.pdf', contentType: 'application/pdf' });
    assert.equal(pub9A.status, 201);
    const res9AId = pub9A.body.data.resource._id;

    // Institute publishes resource to Class 9 - B
    const pub9B = await request(app)
      .post(`/api/resources/class/${class9BId}`)
      .set('Cookie', instACookies)
      .set('X-CSRF-Token', instACsrf)
      .send({ title: 'Ancient India Notes', subject: 'History', contentText: 'Harappan civilization.' });
    assert.equal(pub9B.status, 201);

    // 4. Student registers with Institution ID + Class 9 - A Code -> active & enrolled immediately!
    const stuRes = await request(app)
      .post('/api/auth/register/student')
      .send({
        fullName: 'Rohan Verma',
        email: 'rohan.9a@example.com',
        password: 'Password123',
        studentType: 'institution',
        ageRange: '13_to_17',
        institutionCode: instACode,
        classCode: class9ACode
      });
    assert.equal(stuRes.status, 201);
    assert.equal(stuRes.body.data.user.memberships[0].status, 'active');
    const stuId = stuRes.body.data.user.id;
    const stuCookies = extractCookies(stuRes);
    const stuCsrf = stuRes.body.data.csrfToken;

    // Student immediately sees Class 9 - A and Algebra Foundations, NOT Class 9 - B
    const stuDash = await request(app)
      .get('/api/students/dashboard')
      .set('Cookie', stuCookies);
    assert.equal(stuDash.status, 200);
    assert.equal(stuDash.body.data.enrolledClasses.length, 1);
    assert.equal(stuDash.body.data.classResources.length, 1);
    assert.equal(stuDash.body.data.classResources[0].title, 'Algebra Foundations');

    const otherClassDetail = await request(app)
      .get(`/api/classes/${class9BId}`)
      .set('Cookie', stuCookies);
    assert.equal(otherClassDetail.status, 403);

    // 5. Independent learner keeps separate personal library & cannot access Class 9 - A attachment
    const indRes = await request(app)
      .post('/api/auth/register/student')
      .send({
        fullName: 'Meera Independent',
        email: 'meera.ind@example.com',
        password: 'Password123',
        studentType: 'independent',
        ageRange: '18_to_24'
      });
    assert.equal(indRes.status, 201);
    const indCookies = extractCookies(indRes);
    const indCsrf = indRes.body.data.csrfToken;

    const indLibCreate = await request(app)
      .post('/api/resources/independent')
      .set('Cookie', indCookies)
      .set('X-CSRF-Token', indCsrf)
      .send({ title: 'Personal Optics Notes', subject: 'Physics', contentText: 'Snell law.' });
    assert.equal(indLibCreate.status, 201);

    const indDlBlocked = await request(app)
      .get(`/api/resources/${res9AId}/attachment`)
      .set('Cookie', indCookies);
    assert.equal(indDlBlocked.status, 403);

    // 6. Parent link -> student approves -> parent views child's enrolled classes & resources
    const parentRes = await request(app)
      .post('/api/auth/register/parent')
      .send({ fullName: 'Suresh Verma', email: 'suresh.p@example.com', password: 'Password123' });
    const parentCookies = extractCookies(parentRes);
    const parentCsrf = parentRes.body.data.csrfToken;

    const unlinkedChild = await request(app)
      .get(`/api/parents/children/${stuId}`)
      .set('Cookie', parentCookies);
    assert.equal(unlinkedChild.status, 403);

    const linkReq = await request(app)
      .post('/api/guardians/link-request')
      .set('Cookie', parentCookies)
      .set('X-CSRF-Token', parentCsrf)
      .send({ studentIdentifier: 'rohan.9a@example.com' });
    assert.equal(linkReq.status, 201);

    const approveLink = await request(app)
      .patch(`/api/guardians/${linkReq.body.data.relationshipId}/respond`)
      .set('Cookie', stuCookies)
      .set('X-CSRF-Token', stuCsrf)
      .send({ decision: 'approved' });
    assert.equal(approveLink.status, 200);

    const linkedChild = await request(app)
      .get(`/api/parents/children/${stuId}`)
      .set('Cookie', parentCookies);
    assert.equal(linkedChild.status, 200);
    assert.equal(linkedChild.body.data.enrolledClasses[0].className, 'Class 9');

    // 7. Cross-institution access rejected
    const crossProf = await request(app)
      .get(`/api/institutions/${instAId}/profile`)
      .set('Cookie', instBCookies);
    assert.equal(crossProf.status, 403);

    const crossCreateClass = await request(app)
      .post('/api/classes')
      .set('Cookie', instBCookies)
      .set('X-CSRF-Token', instBCsrf)
      .send({ institutionId: instAId, className: 'Cross Class', academicYear: '2026-27' });
    assert.equal(crossCreateClass.status, 403);
  });
});
