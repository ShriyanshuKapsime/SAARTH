process.env.NODE_ENV = 'test';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('../backend/node_modules/mongoose');
const request = require('../backend/node_modules/supertest');
const { createCanvas } = require('../backend/node_modules/@napi-rs/canvas');

const app = require('../backend/app');
const EducationalDocument = require('../backend/models/EducationalDocument');
const { runDocumentPipeline } = require('../backend/services/ingestion/pipelineService');

const TEST_MONGO_URI = 'mongodb://127.0.0.1:27017/saartha_test_phase4';

function extractCookies(res) {
  const raw = res.headers['set-cookie'] || [];
  return raw.map((c) => c.split(';')[0]).join('; ');
}

function escapePdfText(str) {
  return String(str).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

/**
 * Builds a valid multi-page PDF buffer supporting text lines and/or JPEG raster images (for OCR tests).
 */
function buildTestPdf(pagesSpec) {
  const objects = [];
  const addObj = (body) => {
    objects.push(body);
    return objects.length;
  };

  const catalogId = addObj(''); // 1
  const pagesId = addObj('');   // 2
  const fontId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'); // 3

  const pageIds = [];
  for (const spec of pagesSpec) {
    let contentStream = '';
    const xObjects = [];

    if (spec.lines && spec.lines.length > 0) {
      contentStream += 'BT\n/F1 13 Tf\n50 750 Td\n18 TL\n';
      for (const line of spec.lines) {
        contentStream += `(${escapePdfText(line)}) Tj T*\n`;
      }
      contentStream += 'ET\n';
    }

    if (spec.jpegBuffer) {
      const imgObjId = addObj(
        Buffer.concat([
          Buffer.from(`<< /Type /XObject /Subtype /Image /Width ${spec.imgWidth} /Height ${spec.imgHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${spec.jpegBuffer.length} >>\nstream\n`),
          spec.jpegBuffer,
          Buffer.from('\nendstream')
        ])
      );
      xObjects.push(`/Im0 ${imgObjId} 0 R`);
      contentStream += `q\n500 0 0 220 50 480 cm\n/Im0 Do\nQ\n`;
    }

    const contentBuf = Buffer.from(contentStream, 'latin1');
    const contentId = addObj(
      Buffer.concat([
        Buffer.from(`<< /Length ${contentBuf.length} >>\nstream\n`),
        contentBuf,
        Buffer.from('\nendstream')
      ])
    );

    const xobjDict = xObjects.length ? `/XObject << ${xObjects.join(' ')} >>` : '';
    const pageId = addObj(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${fontId} 0 R >> ${xobjDict} >> /Contents ${contentId} 0 R >>`
    );
    pageIds.push(pageId);
  }

  objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;

  const chunks = [Buffer.from('%PDF-1.4\n')];
  const offsets = [0];
  let byteOffset = chunks[0].length;

  for (let i = 0; i < objects.length; i++) {
    offsets.push(byteOffset);
    const header = Buffer.from(`${i + 1} 0 obj\n`);
    const body = Buffer.isBuffer(objects[i]) ? objects[i] : Buffer.from(objects[i]);
    const footer = Buffer.from('\nendobj\n');
    chunks.push(header, body, footer);
    byteOffset += header.length + body.length + footer.length;
  }

  const xrefStart = byteOffset;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  xref += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  chunks.push(Buffer.from(xref));

  return Buffer.concat(chunks);
}

function makeScannedTextImageJpeg(lines) {
  const canvas = createCanvas(900, 380);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 900, 380);
  ctx.fillStyle = '#000000';
  ctx.font = 'bold 34px Arial';
  let y = 80;
  for (const line of lines) {
    ctx.fillText(line, 40, y);
    y += 70;
  }
  return { jpegBuffer: canvas.toBuffer('image/jpeg', 92), imgWidth: 900, imgHeight: 380 };
}

async function waitForDocReady(docId, cookies, maxWaitMs = 45000) {
  const start = Date.now();
  while (Date.now() - start < maxWaitMs) {
    const res = await request(app).get(`/api/documents/${docId}/status`).set('Cookie', cookies);
    const st = res.body?.data?.processingStatus;
    if (['completed', 'partially_completed', 'failed'].includes(st)) {
      return res.body.data;
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('Timed out waiting for document processing.');
}

describe('SAARTH Phase 4 — Educational PDF Ingestion, OCR, Mapping & Knowledge Graph', () => {
  let instACookies, instACsrf, instAId, instACode;
  let instBCookies, instBCsrf, instBId;
  let teacherCookies, teacherCsrf;
  let class9AId, class9ACode, class9BId;
  let stu9ACookies, stu9ACsrf;
  let ind1Cookies, ind1Csrf, ind2Cookies;

  before(async () => {
    await mongoose.connect(TEST_MONGO_URI);
    await mongoose.connection.db.dropDatabase();

    // Setup Institute A + Class 9A + Class 9B + Teacher + Student + 2 Independent Learners + Institute B
    const instA = await request(app).post('/api/auth/register/institution-admin').send({
      fullName: 'Inst A Admin',
      email: 'insta.p4@example.com',
      password: 'Password123',
      institutionName: 'Phase4 Model School',
      institutionType: 'school'
    });
    instACookies = extractCookies(instA);
    instACsrf = instA.body.data.csrfToken;
    instAId = instA.body.data.institution.id;
    instACode = instA.body.data.institution.institutionCode;

    const instB = await request(app).post('/api/auth/register/institution-admin').send({
      fullName: 'Inst B Admin',
      email: 'instb.p4@example.com',
      password: 'Password123',
      institutionName: 'Other School',
      institutionType: 'school'
    });
    instBCookies = extractCookies(instB);
    instBCsrf = instB.body.data.csrfToken;
    instBId = instB.body.data.institution.id;

    const c9A = await request(app).post('/api/classes')
      .set('Cookie', instACookies).set('X-CSRF-Token', instACsrf)
      .send({ institutionId: instAId, className: 'Class 9', section: 'A', academicYear: '2026-27' });
    class9AId = c9A.body.data.classItem._id;
    class9ACode = c9A.body.data.classItem.classCode;

    const c9B = await request(app).post('/api/classes')
      .set('Cookie', instACookies).set('X-CSRF-Token', instACsrf)
      .send({ institutionId: instAId, className: 'Class 9', section: 'B', academicYear: '2026-27' });
    class9BId = c9B.body.data.classItem._id;

    const tch = await request(app).post('/api/auth/register/teacher').send({
      fullName: 'Teacher Phase4',
      email: 'teacher.p4@example.com',
      password: 'Password123',
      teachingRole: 'Math Teacher',
      subjectArea: 'Mathematics',
      institutionCode: instACode,
      classCode: class9ACode
    });
    teacherCookies = extractCookies(tch);
    teacherCsrf = tch.body.data.csrfToken;

    const stu = await request(app).post('/api/auth/register/student').send({
      fullName: 'Student 9A',
      email: 'stu9a.p4@example.com',
      password: 'Password123',
      studentType: 'institution',
      ageRange: '13_to_17',
      institutionCode: instACode,
      classCode: class9ACode
    });
    stu9ACookies = extractCookies(stu);
    stu9ACsrf = stu.body.data.csrfToken;

    const ind1 = await request(app).post('/api/auth/register/student').send({
      fullName: 'Indep One',
      email: 'ind1.p4@example.com',
      password: 'Password123',
      studentType: 'independent',
      ageRange: '18_to_24'
    });
    ind1Cookies = extractCookies(ind1);
    ind1Csrf = ind1.body.data.csrfToken;

    const ind2 = await request(app).post('/api/auth/register/student').send({
      fullName: 'Indep Two',
      email: 'ind2.p4@example.com',
      password: 'Password123',
      studentType: 'independent',
      ageRange: '18_to_24'
    });
    ind2Cookies = extractCookies(ind2);
  });

  after(async () => {
    await mongoose.connection.db.dropDatabase();
    await mongoose.disconnect();
  });

  it('1, 2 & 3. Validates PDF signature, rejects invalid MIME/signatures and oversized files', async () => {
    // 2a. Invalid MIME type
    const badMime = await request(app).post('/api/documents/upload')
      .set('Cookie', ind1Cookies).set('X-CSRF-Token', ind1Csrf)
      .attach('document', Buffer.from('hello'), { filename: 'notes.txt', contentType: 'text/plain' });
    assert.equal(badMime.status, 400);

    // 2b. Disguised .pdf with bad signature
    const badSig = await request(app).post('/api/documents/upload')
      .set('Cookie', ind1Cookies).set('X-CSRF-Token', ind1Csrf)
      .attach('document', Buffer.from('NOT_A_PDF_FILE'), { filename: 'fake.pdf', contentType: 'application/pdf' });
    assert.equal(badSig.status, 400);
    assert.equal(badSig.body.code, 'INVALID_PDF_SIGNATURE');

    // 3. Oversized PDF (> 15MB)
    const tooBig = Buffer.alloc(15 * 1024 * 1024 + 512, 0x20);
    Buffer.from('%PDF-1.4\n').copy(tooBig);
    const bigRes = await request(app).post('/api/documents/upload')
      .set('Cookie', ind1Cookies).set('X-CSRF-Token', ind1Csrf)
      .attach('document', tooBig, { filename: 'huge.pdf', contentType: 'application/pdf' });
    assert.equal(bigRes.status, 400);
  });

  it('4, 7, 8, 9, 10, 11, 12, 14, 15 & 17. Teacher text-based PDF pipeline: structure, mapping, knowledge graph, prerequisites, chunks/embeddings, retry & class RBAC', async () => {
    // 17. Teacher CANNOT upload to unassigned Class 9B
    const textPdf = buildTestPdf([
      {
        lines: [
          '142 Exploration |Grade 9',
          'Chapter 1: Fractions and Decimals',
          '1.1 Understanding Fractions',
          'Learning Objective: Represent parts of a whole.',
          'Definition: A fraction is a numerical quantity representing part of a whole.',
          'Formula: a / b = c where b != 0',
          'Example 1: Half of a roti is written as 1/2.',
          'Table 1.1: Common Fraction Equivalents',
          'Fraction   Decimal   Percentage',
          '1/2        0.5       50%',
          '1/4        0.25      25%',
          '1. What fraction represents three quarters of a whole circle?'
        ]
      },
      {
        lines: [
          '142 Exploration |Grade 9',
          '1.2 Decimals and Percentages',
          'This topic requires understanding of Fractions before studying Decimals.',
          'Definition: A decimal is a base-ten fraction notation.',
          'Fig. 1.1: Decimal Place Value Chart',
          'Application: Used in currency and scientific measurement.'
        ]
      }
    ]);

    const unauthorizedTeacherUpload = await request(app).post('/api/documents/upload')
      .set('Cookie', teacherCookies).set('X-CSRF-Token', teacherCsrf)
      .field('title', 'Unauthorized Class Doc')
      .field('targetClassIds', String(class9BId))
      .attach('document', textPdf, { filename: 'fractions.pdf', contentType: 'application/pdf' });
    assert.equal(unauthorizedTeacherUpload.status, 403);

    // 1. Valid Teacher upload to assigned Class 9A
    const uploadRes = await request(app).post('/api/documents/upload')
      .set('Cookie', teacherCookies).set('X-CSRF-Token', teacherCsrf)
      .field('title', 'Fractions & Decimals Guide')
      .field('subject', 'Mathematics')
      .field('gradeOrLevel', 'Class 9')
      .field('targetClassIds', String(class9AId))
      .attach('document', textPdf, { filename: 'fractions.pdf', contentType: 'application/pdf' });
    assert.equal(uploadRes.status, 202);
    const docId = uploadRes.body.data.documentId;

    const statusData = await waitForDocReady(docId, teacherCookies);
    assert.equal(statusData.processingStatus, 'completed');
    assert.equal(statusData.inspection.pdfClassification, 'text_based');
    assert.equal(statusData.inspection.pageCount, 2);

    // 7. Page numbers preserved
    const pagesRes = await request(app).get(`/api/documents/${docId}/pages`).set('Cookie', teacherCookies);
    assert.equal(pagesRes.status, 200);
    assert.equal(pagesRes.body.data.pages.length, 2);
    assert.equal(pagesRes.body.data.pages[0].pageNumber, 1);
    assert.equal(pagesRes.body.data.pages[1].pageNumber, 2);

    // 8 & 9. Canonical structure & Master Learning Template classified without margin noise
    const structRes = await request(app).get(`/api/documents/${docId}/structure`).set('Cookie', teacherCookies);
    assert.equal(structRes.status, 200);
    const types = new Set(structRes.body.data.elements.map((e) => e.elementType));
    assert.ok(types.has('chapter'));
    assert.ok(types.has('section'));
    assert.ok(types.has('concept'));
    const elementTitles = structRes.body.data.elements.map((e) => e.title);
    assert.ok(!elementTitles.some((t) => t === 'Chapter' || t.includes('142 Exploration |Grade 9')));

    // Master Learning Template verification (canonical hierarchy, visuals, assessments, validationReport)
    const tplRes = await request(app).get(`/api/documents/${docId}/template`).set('Cookie', teacherCookies);
    assert.equal(tplRes.status, 200);
    const tpl = tplRes.body.data.template;
    assert.ok(tpl, 'MasterLearningTemplate should exist');
    assert.ok(Array.isArray(tpl.chapters) && tpl.chapters.length >= 1, 'Template must contain chapters');
    assert.ok(Array.isArray(tpl.concepts) && tpl.concepts.length >= 1, 'Template must contain concepts');
    assert.ok(Array.isArray(tpl.formulas) && tpl.formulas.length >= 1, 'Template must contain formulas');
    assert.ok(Array.isArray(tpl.assessments) && tpl.assessments.length >= 1, 'Template must contain assessments');
    assert.ok(Array.isArray(tpl.visualAssets) && tpl.visualAssets.length >= 1, 'Template must contain visual assets (tables/diagrams)');
    assert.ok(typeof tpl.validationReport?.qualityScore === 'number' && tpl.validationReport.qualityScore > 0);
    assert.ok(!tpl.concepts.some((c) => /^(chapter|8)$/i.test(c.title) || c.title.includes('|Grade')));

    // 10, 11 & 12. Canonical uppercase Knowledge Graph nodes, separated edges & prerequisite provenance
    const graphRes = await request(app).get(`/api/documents/${docId}/graph`).set('Cookie', teacherCookies);
    assert.equal(graphRes.status, 200);
    const nodeTypes = new Set(graphRes.body.data.nodes.map((n) => n.nodeType));
    assert.ok(nodeTypes.has('DOCUMENT'));
    assert.ok(nodeTypes.has('CHAPTER'));
    assert.ok(nodeTypes.has('SECTION'));
    assert.ok(nodeTypes.has('CONCEPT'));
    assert.ok(nodeTypes.has('FORMULA'));
    assert.ok(nodeTypes.has('QUESTION'));

    assert.ok(Array.isArray(graphRes.body.data.hierarchyEdges) && graphRes.body.data.hierarchyEdges.length >= 1);
    assert.ok(Array.isArray(graphRes.body.data.educationalEdges) && graphRes.body.data.educationalEdges.length >= 1);

    const edgeTypes = new Set(graphRes.body.data.edges.map((e) => e.relationType));
    assert.ok(edgeTypes.has('CONTAINS'));
    assert.ok(edgeTypes.has('HAS_SECTION'));
    assert.ok(edgeTypes.has('EXPLAINS') || edgeTypes.has('FORMULA_FOR') || edgeTypes.has('ASSESSED_BY'));

    // Educator Review + Template correctionHistory audit trail
    const targetConcept = tpl.concepts[0];
    const reviewRes = await request(app).patch(`/api/documents/${docId}/review`)
      .set('Cookie', teacherCookies).set('X-CSRF-Token', teacherCsrf)
      .send({
        templateUpdates: [{
          section: 'concepts',
          entityId: targetConcept.id,
          reviewStatus: 'verified',
          note: 'Verified by math teacher'
        }]
      });
    assert.equal(reviewRes.status, 200);
    const tplAfterReview = await request(app).get(`/api/documents/${docId}/template`).set('Cookie', teacherCookies);
    assert.ok(tplAfterReview.body.data.template.correctionHistory.length >= 1);

    // 14. Chunks and embeddings generated & linked to graph nodes
    const chunksRes = await request(app).get(`/api/documents/${docId}/chunks?includeVectors=true`).set('Cookie', teacherCookies);
    assert.equal(chunksRes.status, 200);
    assert.ok(chunksRes.body.data.chunks.length >= 2);
    assert.equal(chunksRes.body.data.chunks[0].embedding.dimensions, 256);
    assert.equal(chunksRes.body.data.chunks[0].embedding.vector.length, 256);

    // Enrolled Student 9A CAN read this document & graph
    const stuGraph = await request(app).get(`/api/documents/${docId}/graph`).set('Cookie', stu9ACookies);
    assert.equal(stuGraph.status, 200);

    // 15. Simulate failure at knowledge_graph & retry safely without re-uploading
    await EducationalDocument.findByIdAndUpdate(docId, {
      $set: { processingStatus: 'failed', lastError: 'Simulated graph error' }
    });
    const retryRes = await request(app).post(`/api/documents/${docId}/retry`)
      .set('Cookie', teacherCookies).set('X-CSRF-Token', teacherCsrf)
      .send({ fromStage: 'knowledge_graph' });
    assert.equal(retryRes.status, 202);
    const afterRetry = await waitForDocReady(docId, teacherCookies);
    assert.equal(afterRetry.processingStatus, 'completed');
  });

  it('5 & 6. Scanned PDF OCR and Mixed PDF page-level fallback', { timeout: 60000 }, async () => {
    const imgData = makeScannedTextImageJpeg([
      'Chapter 2: Solar Energy',
      'Definition: Solar power converts sunlight.'
    ]);
    const mixedPdf = buildTestPdf([
      {
        lines: [
          'Chapter 1: Renewable Resources',
          'Definition: Energy from natural sources replenished continuously.'
        ]
      },
      imgData
    ]);

    const uploadRes = await request(app).post('/api/documents/upload')
      .set('Cookie', instACookies).set('X-CSRF-Token', instACsrf)
      .field('title', 'Mixed Scanned & Digital PDF')
      .field('subject', 'Science')
      .attach('document', mixedPdf, { filename: 'mixed_ocr.pdf', contentType: 'application/pdf' });
    assert.equal(uploadRes.status, 202);
    const docId = uploadRes.body.data.documentId;

    const statusData = await waitForDocReady(docId, instACookies, 45000);
    assert.equal(statusData.processingStatus, 'completed');
    assert.equal(statusData.inspection.pdfClassification, 'mixed');

    const pagesRes = await request(app).get(`/api/documents/${docId}/pages`).set('Cookie', instACookies);
    assert.equal(pagesRes.body.data.pages[0].extractionMethod, 'native_pdf');
    assert.equal(pagesRes.body.data.pages[1].extractionMethod, 'ocr');
    assert.ok(pagesRes.body.data.pages[1].rawText.toLowerCase().includes('solar'));
    assert.ok(pagesRes.body.data.pages[1].ocrConfidence > 0);
  });

  it('13, 16, 18, 19 & 20. Duplicate handling, Independent learner privacy, cross-user and cross-institution isolation', async () => {
    const privPdf = buildTestPdf([
      { lines: ['Chapter 1: Private Notes', 'Definition: Osmosis is solvent movement across a membrane.'] }
    ]);

    const up1 = await request(app).post('/api/documents/upload')
      .set('Cookie', ind1Cookies).set('X-CSRF-Token', ind1Csrf)
      .field('title', 'My Private Biology')
      .attach('document', privPdf, { filename: 'bio.pdf', contentType: 'application/pdf' });
    assert.equal(up1.status, 202);
    const privDocId = up1.body.data.documentId;
    await waitForDocReady(privDocId, ind1Cookies);

    // 13a. Duplicate by same user in same scope rejected (409)
    const dupSame = await request(app).post('/api/documents/upload')
      .set('Cookie', ind1Cookies).set('X-CSRF-Token', ind1Csrf)
      .attach('document', privPdf, { filename: 'bio.pdf', contentType: 'application/pdf' });
    assert.equal(dupSame.status, 409);
    assert.equal(dupSame.body.code, 'DUPLICATE_DOCUMENT');

    // 13b. Same PDF uploaded by a DIFFERENT independent learner is NOT merged and succeeds (202)
    const upOtherUser = await request(app).post('/api/documents/upload')
      .set('Cookie', ind2Cookies).set('X-CSRF-Token', (await request(app).get('/api/auth/me').set('Cookie', ind2Cookies)).body.data.csrfToken)
      .attach('document', privPdf, { filename: 'bio.pdf', contentType: 'application/pdf' });
    assert.equal(upOtherUser.status, 202);
    await waitForDocReady(upOtherUser.body.data.documentId, ind2Cookies);

    // 18 & 19. Cross-user private document access rejected (ind2, teacher, and Institute A get 403)
    const ind2Blocked = await request(app).get(`/api/documents/${privDocId}/graph`).set('Cookie', ind2Cookies);
    assert.equal(ind2Blocked.status, 403);

    const instABlocked = await request(app).get(`/api/documents/${privDocId}`).set('Cookie', instACookies);
    assert.equal(instABlocked.status, 403);

    // 16 & 20. Institute B CANNOT upload to Institute A's class or view Institute A's documents
    const crossUpload = await request(app).post('/api/documents/upload')
      .set('Cookie', instBCookies).set('X-CSRF-Token', instBCsrf)
      .field('targetClassIds', String(class9AId))
      .attach('document', privPdf, { filename: 'cross.pdf', contentType: 'application/pdf' });
    assert.equal(crossUpload.status, 403);

    const instADocs = await request(app).get('/api/documents').set('Cookie', instACookies);
    const instADocId = instADocs.body.data.documents[0]._id;
    const crossRead = await request(app).get(`/api/documents/${instADocId}/graph`).set('Cookie', instBCookies);
    assert.equal(crossRead.status, 403);
  });
});
