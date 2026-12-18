process.env.NODE_ENV = 'test';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('../backend/node_modules/mongoose');
const request = require('../backend/node_modules/supertest');
const sharp = require('../backend/node_modules/sharp');

const app = require('../backend/app');
const User = require('../backend/models/User');
const Institution = require('../backend/models/Institution');
const InstitutionMembership = require('../backend/models/InstitutionMembership');
const UserProfile = require('../backend/models/UserProfile');

const TEST_MONGO_URI = 'mongodb://127.0.0.1:27017/saartha_test';

function extractCookies(res) {
  const raw = res.headers['set-cookie'] || [];
  return raw.map((c) => c.split(';')[0]).join('; ');
}

describe('SAARTH Phase 1 — Auth, RBAC, Uploads & Isolation', () => {
  before(async () => {
    await mongoose.connect(TEST_MONGO_URI);
    await mongoose.connection.db.dropDatabase();
  });

  after(async () => {
    await mongoose.connection.db.dropDatabase();
    await mongoose.disconnect();
  });

  it('1 & 3. Registers an independent student without school ID or photograph', async () => {
    const res = await request(app)
      .post('/api/auth/register/student')
      .send({
        fullName: 'Aarav Independent',
        email: 'aarav.ind@example.com',
        password: 'Password123',
        studentType: 'independent',
        ageRange: '18_to_24',
        preferredLanguage: 'kn',
        educationalStage: 'College / University'
      });

    assert.equal(res.status, 201);
    assert.equal(res.body.success, true);
    assert.equal(res.body.data.user.activeRole, 'student');
    assert.equal(res.body.data.user.studentProfile.studentType, 'independent');
    assert.equal(res.body.data.user.avatarUrl, null);
    assert.equal(res.body.data.user.memberships.length, 0);
  });

  it('2. Registers an institution-associated student with optional ID (pending approval)', async () => {
    const inst = await Institution.create({
      name: 'Vidya Mandir High School',
      normalizedName: 'vidya mandir high school',
      institutionType: 'school',
      verificationPolicy: 'admin_approval',
      status: 'active'
    });

    const res = await request(app)
      .post('/api/auth/register/student')
      .send({
        fullName: 'Diya School',
        email: 'diya.school@example.com',
        password: 'Password123',
        studentType: 'institution',
        ageRange: '13_to_17',
        institutionCode: inst.institutionCode,
        gradeOrCourse: 'Grade 9',
        institutionalIdProvided: 'VMHS-09-42'
      });

    assert.equal(res.status, 201);
    assert.equal(res.body.data.user.isMinor, true);
    assert.equal(res.body.data.user.minorConsentStatus, 'pending_guardian');
    assert.equal(res.body.data.user.memberships.length, 1);
    assert.equal(res.body.data.user.memberships[0].status, 'pending');
  });

  it('4. Registers a student with a valid PNG photograph and serves it safely', async () => {
    const validPng = await sharp({
      create: { width: 64, height: 64, channels: 3, background: { r: 218, g: 148, b: 97 } }
    }).png().toBuffer();

    const res = await request(app)
      .post('/api/auth/register/student')
      .field('fullName', 'Meera Photo')
      .field('email', 'meera.photo@example.com')
      .field('password', 'Password123')
      .field('studentType', 'independent')
      .field('ageRange', '18_to_24')
      .attach('avatar', validPng, { filename: 'meera.png', contentType: 'image/png' });

    assert.equal(res.status, 201);
    assert.ok(res.body.data.user.avatarUrl);
    assert.match(res.body.data.user.avatarUrl, /^\/api\/uploads\/avatars\/avatar-.*\.webp$/);

    const cookies = extractCookies(res);
    const imgRes = await request(app)
      .get(res.body.data.user.avatarUrl)
      .set('Cookie', cookies);
    assert.equal(imgRes.status, 200);
    assert.equal(imgRes.headers['content-type'], 'image/webp');
    assert.equal(imgRes.headers['x-content-type-options'], 'nosniff');
  });

  it('5. Rejects invalid/disguised image uploads', async () => {
    const fakePng = Buffer.from('<script>alert("xss")</script>');
    const res = await request(app)
      .post('/api/auth/register/student')
      .field('fullName', 'Bad Upload')
      .field('email', 'bad.upload@example.com')
      .field('password', 'Password123')
      .field('studentType', 'independent')
      .attach('avatar', fakePng, { filename: 'evil.png', contentType: 'image/png' });

    assert.equal(res.status, 400);
    assert.equal(res.body.code, 'INVALID_IMAGE_CONTENT');
  });

  it('6, 9 & 10. Enforces teacher pending verification, blocks students from teacher APIs, and blocks cross-school access', async () => {
    const schoolAlpha = await Institution.create({
      name: 'School Alpha',
      normalizedName: 'school alpha',
      institutionType: 'school',
      verificationPolicy: 'admin_approval',
      status: 'active'
    });

    const teacherRes = await request(app)
      .post('/api/auth/register/teacher')
      .send({
        fullName: 'Ramesh Teacher',
        email: 'ramesh.t@example.com',
        password: 'Password123',
        teachingRole: 'Science Teacher',
        subjectArea: 'Physics',
        institutionCode: schoolAlpha.institutionCode
      });

    assert.equal(teacherRes.status, 201);
    const teacherCookies = extractCookies(teacherRes);
    const schoolAlphaId = teacherRes.body.data.user.memberships[0].institutionId;

    // Pending teacher cannot access School Alpha student records
    const deniedPending = await request(app)
      .get(`/api/teachers/institutions/${schoolAlphaId}/students`)
      .set('Cookie', teacherCookies);
    assert.equal(deniedPending.status, 403);
    assert.equal(deniedPending.body.code, 'INSTITUTION_ACCESS_DENIED');

    // Approve teacher at School Alpha
    await InstitutionMembership.findOneAndUpdate(
      { userId: teacherRes.body.data.user.id, institutionId: schoolAlphaId },
      { $set: { status: 'active', approvedAt: new Date() } }
    );
    await UserProfile.findOneAndUpdate(
      { userId: teacherRes.body.data.user.id },
      { $set: { 'teacherProfile.verificationStatus': 'verified' } }
    );

    // Approved teacher CAN access School Alpha
    const allowedAlpha = await request(app)
      .get(`/api/teachers/institutions/${schoolAlphaId}/students`)
      .set('Cookie', teacherCookies);
    assert.equal(allowedAlpha.status, 200);

    // Approved teacher CANNOT access unrelated School Beta
    const schoolBeta = await Institution.create({
      name: 'School Beta',
      normalizedName: 'school beta',
      institutionType: 'school',
      status: 'active'
    });
    const deniedBeta = await request(app)
      .get(`/api/teachers/institutions/${schoolBeta._id}/students`)
      .set('Cookie', teacherCookies);
    assert.equal(deniedBeta.status, 403);

    // Student cannot access teacher APIs
    const stuLogin = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'aarav.ind@example.com', password: 'Password123' });
    const stuCookies = extractCookies(stuLogin);
    const stuToTeacher = await request(app)
      .get('/api/teachers/dashboard')
      .set('Cookie', stuCookies);
    assert.equal(stuToTeacher.status, 403);
    assert.equal(stuToTeacher.body.code, 'FORBIDDEN');
  });

  it('7 & 8. Parent registration, guardian link request, unverified denial, student approval, and revocation', async () => {
    const parentRes = await request(app)
      .post('/api/auth/register/parent')
      .send({
        fullName: 'Kavita Parent',
        email: 'kavita.p@example.com',
        password: 'Password123',
        preferredLanguage: 'hi'
      });
    assert.equal(parentRes.status, 201);
    const parentCookies = extractCookies(parentRes);
    const parentCsrf = parentRes.body.data.csrfToken;

    const studentUser = await User.findOne({ email: 'diya.school@example.com' });

    // Unverified parent cannot view student data
    const unverifiedAccess = await request(app)
      .get(`/api/parents/children/${studentUser._id}`)
      .set('Cookie', parentCookies);
    assert.equal(unverifiedAccess.status, 403);

    // Request link
    const linkReq = await request(app)
      .post('/api/guardians/link-request')
      .set('Cookie', parentCookies)
      .set('X-CSRF-Token', parentCsrf)
      .send({ studentIdentifier: 'diya.school@example.com' });
    assert.equal(linkReq.status, 201);
    const relId = linkReq.body.data.relationshipId;

    // Still pending -> parent still blocked
    const stillPending = await request(app)
      .get(`/api/parents/children/${studentUser._id}`)
      .set('Cookie', parentCookies);
    assert.equal(stillPending.status, 403);

    // Student logs in and approves
    const stuLogin = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'diya.school@example.com', password: 'Password123' });
    const stuCookies = extractCookies(stuLogin);
    const stuCsrf = stuLogin.body.data.csrfToken;

    const approveRes = await request(app)
      .patch(`/api/guardians/${relId}/respond`)
      .set('Cookie', stuCookies)
      .set('X-CSRF-Token', stuCsrf)
      .send({ decision: 'approved' });
    assert.equal(approveRes.status, 200);

    // Approved parent CAN view linked child
    const approvedAccess = await request(app)
      .get(`/api/parents/children/${studentUser._id}`)
      .set('Cookie', parentCookies);
    assert.equal(approvedAccess.status, 200);
    assert.equal(approvedAccess.body.data.student.fullName, 'Diya School');

    // Student revokes access -> parent blocked again
    const revokeRes = await request(app)
      .delete(`/api/guardians/${relId}`)
      .set('Cookie', stuCookies)
      .set('X-CSRF-Token', stuCsrf);
    assert.equal(revokeRes.status, 200);

    const afterRevoke = await request(app)
      .get(`/api/parents/children/${studentUser._id}`)
      .set('Cookie', parentCookies);
    assert.equal(afterRevoke.status, 403);
  });

  it('11, 12, 13, 14, 15 & 18. Login/logout, invalid creds, password recovery, session revocation, multi-role, and unauthenticated denial', async () => {
    // 18. Unauthenticated access denied
    const unauth = await request(app).get('/api/students/dashboard');
    assert.equal(unauth.status, 401);

    // 12. Invalid credentials
    const badLogin = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'aarav.ind@example.com', password: 'WrongPassword1' });
    assert.equal(badLogin.status, 401);

    // 11. Login & logout
    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'aarav.ind@example.com', password: 'Password123' });
    assert.equal(loginRes.status, 200);
    const cookies = extractCookies(loginRes);
    const csrf = loginRes.body.data.csrfToken;

    // 15. Multi-role add & switch
    const addRole = await request(app)
      .post('/api/auth/add-role')
      .set('Cookie', cookies)
      .set('X-CSRF-Token', csrf)
      .send({ role: 'parent' });
    assert.equal(addRole.status, 200);
    assert.ok(addRole.body.data.roles.includes('parent'));

    const switchRes = await request(app)
      .post('/api/auth/switch-role')
      .set('Cookie', cookies)
      .set('X-CSRF-Token', csrf)
      .send({ role: 'parent' });
    assert.equal(switchRes.status, 200);
    assert.equal(switchRes.body.data.activeRole, 'parent');

    // 14. Logout revokes session
    const logoutRes = await request(app)
      .post('/api/auth/logout')
      .set('Cookie', cookies)
      .set('X-CSRF-Token', csrf);
    assert.equal(logoutRes.status, 200);

    const afterLogout = await request(app)
      .get('/api/auth/me')
      .set('Cookie', cookies);
    assert.equal(afterLogout.status, 401);

    // 13. Password recovery revokes old sessions
    const freshLogin = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'aarav.ind@example.com', password: 'Password123' });
    const oldCookies = extractCookies(freshLogin);

    const forgotRes = await request(app)
      .post('/api/auth/forgot-password')
      .send({ identifier: 'aarav.ind@example.com' });
    assert.equal(forgotRes.status, 200);
    const devToken = forgotRes.body.data.recovery.devToken;
    assert.ok(devToken);

    const resetRes = await request(app)
      .post('/api/auth/reset-password')
      .send({ token: devToken, newPassword: 'NewPassword456' });
    assert.equal(resetRes.status, 200);

    // Old session revoked
    const oldSessionCheck = await request(app)
      .get('/api/auth/me')
      .set('Cookie', oldCookies);
    assert.equal(oldSessionCheck.status, 401);

    // New password works
    const newLogin = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'aarav.ind@example.com', password: 'NewPassword456' });
    assert.equal(newLogin.status, 200);
  });
});
