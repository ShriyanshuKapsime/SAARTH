# SAARTH — System for Accessible, Adaptive, Responsive and Transformative Holistic Learning

> *"Your journey. Your pace. Your potential."*

SAARTH is an institution-connected, multilingual, voice-first, offline-capable adaptive educational platform designed for school students, independent learners, teachers, parents/guardians, and educational institutions. It transforms uploaded educational PDFs into canonical Master Learning Templates and Knowledge Graphs, evaluates each student's Stage 1 Learning Profile across 12 Cognitive and Neurodevelopmental Variation (CNV) dimensions using the Evidence-Fused Cognitive Support Estimator (EF-CSE), and personalizes lessons, AI tutoring, interactive Physics/Chemistry Digital Labs, and Coding/Financial Skill Labs without sacrificing canonical academic rigor.

---

## Table of Contents

1. [System Architecture](#1-system-architecture)
2. [Project Directory Structure](#2-project-directory-structure)
3. [Role Hierarchy and Portal Workflows](#3-role-hierarchy-and-portal-workflows)
4. [Document Intelligence: PDF Ingestion, OCR, Knowledge Graph and Learning Blocks](#4-document-intelligence-pdf-ingestion-ocr-knowledge-graph-and-learning-blocks)
5. [Stage 1 Assessment, EF-CSE, LSNI and Algorithms](#5-stage-1-assessment-ef-cse-lsni-and-algorithms)
6. [CNV Content Adaptation and Adaptive Block Selection](#6-cnv-content-adaptation-and-adaptive-block-selection)
7. [Multilingual Voice AI Architecture (AI Tutor and Sarthi)](#7-multilingual-voice-ai-architecture-ai-tutor-and-sarthi)
8. [Sarthi: Voice-First, Screen-Aware Application Controller](#8-sarthi-voice-first-screen-aware-application-controller)
9. [Interactive Digital Laboratory (Physics and Chemistry)](#9-interactive-digital-laboratory-physics-and-chemistry)
10. [Skill Lab (Coding Studio and Finance Studio)](#10-skill-lab-coding-studio-and-finance-studio)
11. [Three-Level Offline-First Architecture](#11-three-level-offline-first-architecture)
12. [Frontend Design System and Interactive UX](#12-frontend-design-system-and-interactive-ux)
13. [API Surface Reference](#13-api-surface-reference)
14. [Database Models Catalog](#14-database-models-catalog)
15. [Security, Authentication and RBAC](#15-security-authentication-and-rbac)
16. [Environment Configuration](#16-environment-configuration)
17. [Running Locally and Running Tests](#17-running-locally-and-running-tests)

---

## 1. System Architecture

SAARTH uses a decoupled vanilla frontend + Node.js/Express REST & SSE backend + MongoDB database architecture, avoiding external frontend build toolchains so the application serves cleanly online, over a local school hub LAN, and offline via Service Worker + IndexedDB.

```text
+-----------------------------------------------------------------------------------+
|                               FRONTEND (Vanilla PWA)                              |
|  HTML5 / CSS3 (tokens, portals, landing) / ES6+ Modules / Ace IDE / Canvas2D/SVG  |
|  Service Worker (sw.js) + IndexedDB (localDb.js) + Telemetry Capture + Translator |
+-----------------------------------------+-----------------------------------------+
                                          | HTTPS / HTTP REST + SSE + Web Audio
                                          v
+-----------------------------------------------------------------------------------+
|                        BACKEND (Node.js + Express + Helmet)                       |
|  Auth & RBAC (Argon2id + HttpOnly JWT + Mongo Sessions + CSRF)                    |
|                                                                                   |
|  +-----------------------+  +------------------------+  +----------------------+  |
|  | PDF Ingestion & KG    |  | Stage 1 Assessment     |  | Multilingual AI      |  |
|  | pdfjs-dist + Canvas   |  | EF-CSE Scoring Engine  |  | AI Tutor (Qwen3.8)   |  |
|  | + Tesseract OCR       |  | Log-Normal RT Norm     |  | Sarthi Agent         |  |
|  | + GPT-OSS-120B (<=6)  |  | 2PL IRT + Telemetry    |  | Sarvam STT & TTS     |  |
|  +-----------------------+  +------------------------+  +----------------------+  |
|                                                                                   |
|  +-----------------------+  +------------------------+  +----------------------+  |
|  | CNV Personalization   |  | Interactive Labs       |  | Offline Sync Engine  |  |
|  | Adaptive Block Ranker |  | Physics & Chem Physics |  | Idempotent Queue     |  |
|  | Presentation Adapter  |  | Coding IDE + Finance   |  | School Hub Mode      |  |
|  +-----------------------+  +------------------------+  +----------------------+  |
+-----------------------------------------+-----------------------------------------+
                                          | Mongoose 8
                                          v
+-----------------------------------------------------------------------------------+
|                      PERSISTENCE (MongoDB + File Storage)                         |
|  40 Mongoose Models (Users, Institutions, Classes, Master Templates, KG,          |
|  LearningBlocks, CNVProfiles, LabSessions, SkillProgress, SyncEventRecords, etc.) |
+-----------------------------------------------------------------------------------+
```

### Technology Stack

- **Frontend:** Vanilla HTML5, modular CSS3 (`tokens.css`, `base.css`, `layout.css`, `components.css`, `landing.css`, `auth.css`, `portals.css`, `responsive.css`), native ES6 modules, Ace Editor (`ace-builds`), SVG/Canvas2D interactive simulations and physics.
- **Backend:** Node.js, Express (`^4.21.2`), Mongoose (`^8.9.5`), Helmet, CORS, Express Rate Limit, Cookie Parser, Multer, Sharp.
- **Document Extraction & OCR:** `pdfjs-dist`, `@napi-rs/canvas`, `tesseract.js`.
- **LLM & Speech Integrations:**
  - Document Parsing / Master Template / Knowledge Graph / Learning Block Generation: Groq (`openai/gpt-oss-120b`, dedicated `GROQ_INGESTION_API_KEY`).
  - AI Tutor & Sarthi Agent Reasoning: Groq (`qwen/qwen3.8-27b`, dedicated `GROQ_TUTOR_API_KEY`).
  - Multilingual Speech-to-Text & Text-to-Speech: Sarvam AI (`saaras:v4` STT, `bulbul:v4-flash` TTS).
  - UI & Content Translation: Google Translation API (with client/server caching and script protection).
- **Code Execution Sandboxes (Coding Studio):** Browser iframe sandbox (HTML/CSS/JS), Judge0 / Piston API, or isolated Docker containers (`python:3.12-alpine`, `gcc:13`, etc.).

---

## 2. Project Directory Structure

```text
saartha/
├── .env.example
├── README.md
├── storage/uploads/                     # Uploaded avatars, documents, extracted diagrams, resources
├── frontend/
│   ├── index.html                       # Editorial landing page (Staircase preloader, Vignette Bloom Canvas2D, Login/Sign Up modals)
│   ├── login.html / register.html
│   ├── student.html / teacher.html / parent.html / institution.html
│   ├── manifest.webmanifest             # PWA manifest
│   ├── sw.js                            # Versioned Network-First Service Worker (SHELL_CACHE)
│   ├── css/                             # Design tokens (#ffe1a8 base), portal shell, labs, IDE, responsive rules
│   └── js/
│       ├── config/appConfig.js          # Language registry (English + 15 Indian languages + Hinglish), portal routes
│       ├── core/authState.js            # Session guards, role resolution, offline user fallback
│       ├── services/apiClient.js        # Unified REST client with CSRF header & auto refresh retry
│       ├── components/
│       │   ├── portalShell.js           # Collapsible/pinnable sidebar, topbar, Sarthi & translator mounting
│       │   ├── ambientBackdrop.js       # Topographic contours + Canvas2D 3D touch/scroll stationery physics
│       │   ├── siteTranslator.js        # Site-wide contextual UI translation
│       │   ├── universalAssessment.js   # Stage 1 interactive activities + 8-signal behavioral telemetry capture
│       │   ├── cnvProfileView.js        # 12-CNV LSNI cards, confidence & evidence views (student/teacher/parent)
│       │   ├── studentChapterReader.js  # Primary CNV-selected block + alternative views + mandatory quiz gate
│       │   ├── blockRenderers.js        # Dedicated renderers (SVG diagrams, Mermaid graphs, tables, audio, formulas)
│       │   ├── studentDigitalLab.js     # Interactive 3D SVG Physics & Chemistry workbenches
│       │   ├── studentSkillLab.js / skillCodingStudio.js / skillFinanceStudio.js
│       │   ├── studentAiTutor.js        # Full-screen ChatGPT-style multilingual text + voice AI tutor
│       │   ├── studentNotesWidget.js    # Topbar quick capture (text, voice STT, PDF/image upload)
│       │   └── documentManager.js       # Teacher PDF pipeline, Knowledge Inspector, block editor & publisher
│       ├── sarthi/                      # sarthiWidget.js, screenContextCollector.js, uiActionExecutor.js
│       ├── offline/                     # localDb.js, capabilityManager.js, syncManager.js, downloadManager.js, offlineUi.js
│       └── pages/                       # student.js, teacher.js, parent.js, institution.js, publicShell.js
└── backend/
    ├── server.js / app.js
    ├── config/env.js
    ├── middleware/                      # auth.js, upload.js, rateLimit.js
    ├── models/                          # 40 Mongoose schemas
    ├── routes/                          # 18 REST route modules (/api/*)
    ├── controllers/                     # auth, portal, institution, class, resource, document, assessment, tutor, lab, skill, sarthi, offline, translate
    ├── services/
    │   ├── ingestion/                   # PDF layout inspection, OCR, educational mapping, KG, learning blocks, TF-IDF hash embeddings
    │   ├── assessment/                  # efCseScoringService, scoringEngineService, cnvCatalogService, assessmentCatalogSeeder
    │   ├── personalization/             # adaptiveBlockSelectorService, cnvContentAdapterService
    │   ├── tutor/                       # groqTutorService, tutorRetrievalService, tutorPersonalizationService, sarvamSTT/TTS
    │   ├── sarthi/                      # groqAgentService, sarthiOrchestrator, role tools, safety & UI validators
    │   ├── lab/                         # labExperimentDefinitions, labSimulationService, labProgressService, labAssessmentService
    │   ├── skill/                       # skillCatalogDefinitions, skillCodeExecutionService, skillFinanceEngineService
    │   ├── offline/                     # capabilityService, offlinePackageService, syncEngineService
    │   ├── translation/                 # contextualTranslatorService, googleTranslateService
    │   └── voice/                       # sarvamVoiceService.js
    └── tests/                           # 8 automated Node E2E & unit test suites
```

---

## 3. Role Hierarchy and Portal Workflows

SAARTH strictly supports **four portals** with no global super-admin hierarchy:

```text
1. Institute Portal (institution.html)
   ├── Registers directly -> generates unique Institution ID (e.g., INST-XXXXXXXX)
   ├── Manages Academic Years, Classes, Sections, Subjects & Class Codes
   ├── Manages Teacher & Student memberships and assigns Teachers to Classes/Subjects
   └── Oversees class-wise Learning Resources, Parent verifications, and Institutional Reports

2. Teacher Portal (teacher.html)
   ├── Joins an Institution using Institution ID and accesses assigned classes
   ├── Uploads Chapter PDFs -> inspects Master Template, Knowledge Graph & generated Learning Blocks
   ├── Edits, approves & publishes chapter resources and class notes/files
   ├── Assigns Digital Lab experiments and monitors Stage 1 CNV profiles & class support plans

3. Student Portal (student.html)
   ├── Joins an Institution via Institution Code and enrols in Classes via Class Code (or operates as Independent Learner)
   ├── Completes Stage 1 Universal Learning Profile -> unlocks CNV-tailored learning
   ├── Continue Learning: studies assigned chapters via primary CNV-matched Learning Block + mandatory subtopic quiz
   ├── Digital Lab: runs interactive 3D Physics & Chemistry experiments
   ├── Skill Lab: practices coding in Coding Studio & financial modeling in Finance Studio
   ├── AI Tutor: multilingual voice + text academic companion
   └── Personal Library + Topbar Quick Notes (voice/text/PDF/image capture)

4. Parent Portal (parent.html)
   ├── Links with a Student via GuardianRelationship
   └── Reviews approved child learning progress, Stage 1 educational support guidance, and activity summaries
```

### Data Hierarchy

```text
Institution (INST-XXXXXXXX)
  └── Class / Section + Subjects + Class Code + Academic Year
       ├── TeacherClassAssignment (Teacher <-> Class & Subject)
       ├── StudentClassEnrolment (Student <-> Class)
       ├── EducationalDocument -> MasterLearningTemplate -> KnowledgeGraph -> LearningBlocks
       ├── LearningResource (Class materials, notes, attachments)
       └── LabAssignment -> LabSession

GuardianRelationship (Parent <-> Student)
Independent Learners -> Separate LearningResource scope ('independent') + Personal Library
```

---

## 4. Document Intelligence: PDF Ingestion, OCR, Knowledge Graph and Learning Blocks

Implemented across `backend/services/ingestion/`:

### Six-Stage Pipeline (`pipelineService.js`)

1. **`pdf_inspection` (`pdfExtractorService.js`):** Evaluates every page (`MAX_PDF_PAGES` default 100, `MAX_PDF_BYTES` default 15 MB) to classify native selectable text density vs scanned/mixed/diagram pages.
2. **`text_extraction_ocr` (`pdfExtractorService.js`):** Extracts native PDF text using `pdfjs-dist` with coordinate line sorting (`joinLineItems`). Pages falling below `OCR_MIN_TEXT_CHARS_PER_PAGE` (default `40`) are rendered via `@napi-rs/canvas` and processed through `tesseract.js` OCR, storing extracted page text and diagram snapshots in `DocumentPage` and `EducationalElement`.
3. **`structure_reconstruction` (`educationalMapperService.js` & `templateValidatorService.js`):** Uses Groq `openai/gpt-oss-120b` under a strict **API Call Budget Manager** (`GROQ_MAX_CALLS`, capped at `<= 6` LLM calls per document) to construct a learner-independent canonical **Master Learning Template** (`MasterLearningTemplate`) organized strictly as:
   `Document -> Chapter -> Subtopics -> Canonical Concepts (definitions, explanations, formulas, worked examples, questions, source page refs)`.
4. **`learning_blocks` (`learningBlockService.js` & `blockAssetGeneratorService.js`):** Generates multiple pedagogical representations per subtopic while preserving complete concept coverage per block (detailed explanation, concise summary, story/narrative, SVG/Mermaid diagrams, structured comparison tables, worked examples, formula derivations, audio lesson + script, guided practice, quiz, flashcards). Generated blocks remain teacher-reviewable drafts until approved and published.
5. **`knowledge_graph` (`knowledgeGraphService.js`):** Builds `KnowledgeGraphNode` and `KnowledgeGraphEdge` records linking chapters, subtopics, canonical concepts, prerequisite chains, formulas, and page evidence.
6. **`chunking_embedding` (`chunkEmbeddingService.js`):** Segments educational elements cleanly along chapter/section/topic boundaries (`maxChars = 1200`) and builds 256-dimensional normalized deterministic SHA-256 hashed vectors (`buildLocalHashedVector`) stored in `DocumentChunk` for fast grounded retrieval.

---

## 5. Stage 1 Assessment, EF-CSE, LSNI and Algorithms

SAARTH evaluates **12 Cognitive and Neurodevelopmental Variation (CNV) dimensions** in Stage 1 (`cnvCatalogService.js`). Stage 1 explicitly avoids clinical/diagnostic labeling (`ADHD`, `Dyslexia`, `Autism` diagnoses are excluded) and converts academic, behavioral, and scaffolding signals into an actionable instructional index called **LSNI**.

### The 12 CNV Dimensions

1. `phonologicalProcessing` — Phonological Processing
2. `languageComprehension` — Language Comprehension
3. `readingAndDecoding` — Reading and Decoding
4. `writtenExpression` — Written Expression
5. `numericalProcessing` — Numerical Processing
6. `workingMemory` — Working Memory
7. `attentionRegulation` — Attention Regulation
8. `executiveFunction` — Executive Function
9. `processingSpeedAndAutomaticity` — Processing Speed and Automaticity
10. `fluidReasoningAndTransfer` — Fluid Reasoning and Transfer
11. `visualSpatialProcessing` — Visual-Spatial Processing
12. `sensoryAndAccessSupport` — Sensory and Access Support (support-need only; never inferred from accuracy as a cognitive deficit)

### What is LSNI?

**LSNI** stands for **Learning Support Need Index** (`0` to `100`, persisted as `learningSupportNeedIndex` in `CNVProfile.dimensions`).

- **Lower LSNI (`0–21`) — `Minimal Support`:** Indicates strong observed evidence on that dimension; standard clear presentation suffices.
- **Moderate LSNI (`22–44`) — `Mild Support`:** Mild situational scaffolding may assist (`>= 30` triggers active adaptation flags in `learningSupportPlan`; `>= 35` activates block adaptation rules).
- **Elevated LSNI (`45–100`) — `Higher Support`:** Priority area for structured scaffolding (worked step breakdowns, chunked sentences, syllable cues, audio pairing, or visual-first presentation).
- **`null` — `insufficient_evidence`:** Missing or unanswered tasks are strictly excluded rather than defaulted to `0/100` or `100/100`.

### Algorithm 1: Log-Normal Response Time Normalization (`efCseScoringService.js`)

Raw response times cannot be compared directly across ages, task formats, or modalities (reading vs audio vs voice). `normalizeResponseTime()` converts latency into a standardized log-normal z-score:

1. **Noise Filtering:** Marks timing invalid (`valid: false`) if `interrupted === true`, `deviceLagDetected === true`, `tabSwitches >= 3`, missing timestamp, or `responseDurationMs` is outside `(0, 600000]`.
2. **Instruction Time Subtraction:**
   `effectiveT = max(500, rawMs - min(0.7 * rawMs, instructionTimeMs))`
3. **Reference Parameter Lookup (`getNormalizationParams`):**
   - `mu = TASK_BASE_LOG_MS[taskType].mu + GRADE_LOG_OFFSET[gradeBand] + MODALITY_LOG_OFFSET[modality]`
   - `sigma = TASK_BASE_LOG_MS[taskType].sigma`
4. **Z-Score Calculation:**
   `z = (ln(effectiveT) - mu) / sigma`

`GRADE_LOG_OFFSET` shifts expected latency from younger bands (`classes_1_2: +0.38`, `classes_3_5: +0.20`, `classes_6_8: 0.0`) to senior learners (`classes_9_10: -0.08`, `classes_11_12: -0.15`, `adults: -0.18`). `MODALITY_LOG_OFFSET` accounts for spoken/audio overhead (`visual: -0.05`, `text/interactive: 0.0`, `audio: +0.18`, `voice: +0.25`).

### Algorithm 2: Evidence-Fused Cognitive Support Estimator (EF-CSE) (`efCseScoringService.js`)

For each CNV dimension `k`, `computeEfCseProfiles()` fuses three independent evidence streams (`P_k`, `B_k`, `L_k`) across primary (`rRel = 1.0`) and secondary (`rRel = 0.45`) tasks:

1. **Direct Performance Evidence (`P_k`, weight `spec.weights.perf`):**
   - Derived from task accuracy `rawTaskScore01`, item complexity floor (`diffFloor = 0.03 * max(0, difficulty - 1)`), response quality, and feedback improvement (`improvement01`).
   - Even `100%` accuracy never collapses support blindly to `0`, and `0%` accuracy on hard tasks is cushioned rather than collapsing to `100`. For `sensoryAndAccessSupport`, accuracy contributes only weak transfer context (`0.18 + (1 - score01) * 0.35`).
2. **Task-Normalized Behavioral Telemetry Evidence (`B_k`, weight `spec.weights.beh`):**
   - Captured per task in `universalAssessment.js` across 8 signals: mouse clicks/bursts/erratic clicks, scroll reversals (`>= 4` triggers reading re-check signal), reading velocity WPM (`< 75 WPM` chunked pace or `> 360 WPM` with comprehension drop), touch dynamics (touch slips excluded cleanly from spatial deficit if `>= 2`), focus/tab switches (single isolated switch excluded; `>= 2` across multiple tasks signals attention shift), hesitation timing, answer revisions (`>= 2`), and TTS replays (`>= 2`).
   - Latency z-scores are interpreted jointly with accuracy (e.g., slow + accurate is `"Deliberate accurate pace"`, whereas very fast + low accuracy flags impulsive scanning).
3. **Learning Response Evidence (`L_k`, weight `spec.weights.learn`):**
   - Measures response to feedback, retries (`attempts > 1`), hints used, and matched-passage Text vs Audio comprehension gains (`matchedAudioScore > matchedTextScore`).

**Fusion Formula (`R_k` and `LSNI_k`):**

Each observation `j` carries relevance `r_j`, quality `q_j`, and contextual validity `c_j` (discounted if task was interrupted `0.50`, experienced device lag `0.72`, or used non-English voice STT `0.90`).

```text
w_j   = r_j * q_j * c_j
R_k   = sum(w_j * e_j) / sum(w_j)          (bounded to [0, 1])
LSNI_k = round(100 * R_k)
```

**Evidence Confidence & Sufficiency Gate (`Q_k`):**

```text
coverageK        = clamp01(validPrimaryCount * 0.60 + min(2, validSecondaryCount) * 0.25 + (sourceDiversity / 3) * 0.25)
consistencyFactor = clamp01(1 - maxSpread(answeredTaskScores) * 0.35)
reliabilityK     = clamp01(mean(q_j * c_j) * consistencyFactor)
Q_k              = coverageK * reliabilityK
```

A dimension is scored (`provisional_sufficient` or `sufficient_evidence`) **only if** `validTasksTotal > 0`, `validPrimaryCount >= 1`, and `Q_k >= MIN_SUFFICIENCY_CONFIDENCE` (`0.28`). Full sufficiency requires `validTasksTotal >= 2` and `Q_k >= 0.65`.

### Algorithm 3: 2-Parameter Logistic (2PL) IRT Adaptive Selection (`scoringEngineService.js`)

While EF-CSE computes the multi-evidence LSNI and Confidence, `scoringEngineService.js` maintains an ability parameter `theta` per dimension using 2PL Item Response Theory:

```text
P(theta, a, b) = 1 / (1 + exp(-a * (theta - b)))
I(theta, a, b) = a^2 * P * (1 - P)                  (Fisher Information)
```

- `selectNextAssessmentItem()` selects the next uncompleted item in the student's grade band maximizing Fisher Information `I(theta, a, b)` at the current `theta`.
- `deriveAndPersistProfiles()` runs behavioral aggregations, invokes `computeEfCseProfiles()`, infers preferred language & modality from behavior (not self-report questionnaires), computes trend (`improving`, `stable`, `declining` at `+/- 8` LSNI delta vs prior profile), and persists `CNVProfile`, `LearningPreferenceProfile`, and `LearningResponseProfile`.

---

## 6. CNV Content Adaptation and Adaptive Block Selection

### Primary Block Selection (`adaptiveBlockSelectorService.js`)

Students are never forced to read five redundant formats sequentially per subtopic. Instead:

1. `determinePrimaryFormatPreference(cnvProfile)` filters dimensions passing confidence (`>= 0.28`) and need (`LSNI >= 35`), ranks them by `LSNI * Confidence`, and maps the dominant dimension through `CNV_PRIMARY_FORMAT_MAP` (for example: Visual-Spatial -> `diagram_visual`, Phonological/Sensory -> `audio_lesson`, Numerical -> `worked_example`, Executive Function -> `guided_practice`, Working Memory -> `concise_summary`, Language Comprehension -> `story_narrative`).
2. `scoreBlockSuitability()` scores candidate `LearningBlock` records using:
   ```text
   BlockSuitability = sum over valid k [ (LSNI_k / 100) * BlockRelevance(block, k) * EvidenceConfidence_k ]
   ```
   plus historical `LearningEffectivenessRecord` signals.
3. The top-ranked block is served as the primary study representation (`PersonalizedLessonPlan`), while alternative representations remain optional via `"Try another explanation"`. Every subtopic ends with a mandatory independent quiz (`SUBTOPIC_QUIZ_PASS_PCT`, default `60%`).

### Non-Destructive Content Presentation Adapter (`cnvContentAdapterService.js`)

`adaptSubtopicForStudent()` applies presentation flags (`syllableCues`, `plainLanguageBridge`, `chunkedReading`, `writingScaffolds`, `expandedFormulaSteps`, `pinnedMemoryAnchor`, `focusedTaskBounds`, `explicitSequenceChecklist`, `visualFocusFirst`, `comfortableText`, `highContrast`, `audioPreferred`) governed strictly by each block's `personalization.scope` and `minConfidence` (`>= 0.28`), ensuring canonical curriculum concepts and formulas remain untouched.

### AI Tutor Pedagogy Mapping (`tutorPersonalizationService.js`)

`interpretCnvProfileForTutor()` translates validated CNV scores (`>= 30` LSNI priority supports, or `20–29` moderate fallback) and recorded accessibility preferences into concrete LLM pedagogy rules inside `CNV_TUTOR_PEDAGOGY_MAP` (e.g., breaking numerical steps explicitly, limiting chunk size to 2–4 points for working memory, avoiding speed pressure, offering syllable cues).

---

## 7. Multilingual Voice AI Architecture (AI Tutor and Sarthi)

### Supported Languages (`appConfig.js` and `sarvamVoiceService.js`)

SAARTH supports **English**, **Hinglish**, and **15 Indian languages**: Hindi (`hi-IN`), Kannada (`kn-IN`), Tamil (`ta-IN`), Telugu (`te-IN`), Malayalam (`ml-IN`), Marathi (`mr-IN`), Bengali (`bn-IN`), Gujarati (`gu-IN`), Punjabi (`pa-IN`), Odia (`od-IN`), Assamese (`as-IN`), Urdu (`ur-IN`), Nepali (`ne-IN`), Konkani (`kok-IN`), and Sanskrit (`sa-IN`).

### Voice Input & Synthesis Flow

```text
[Browser Mic (MediaRecorder WebM/Opus)]
   -> POST /api/tutor/voice/transcribe  (or /api/sarthi/voice/transcribe)
   -> Sarvam STT (saaras:v4, multipart audio upload, auto/language-hinted)
   -> Script & Language Detection (detectScriptLanguage / detectRequestedLanguage)
   -> Grounded LLM Reasoning (Groq qwen/qwen3.8-27b)
      ├── AI Tutor: RAG over DocumentChunks + MasterLearningTemplate + KnowledgeGraph + CNVProfile
      └── Sarthi: Intent Plan -> RBAC Tool Execution -> UI Action Dispatch -> Feminine Hindi Guard
   -> Speech Cleanup (toNaturalVoiceText -> strips markdown/symbols/em dashes)
   -> POST /api/tutor/voice/synthesize (or /api/sarthi/voice/speak)
   -> Sarvam TTS (bulbul:v4-flash, configurable speaker & pace) -> Audio Blob Playback
```

### Grounded AI Tutor Pipeline (`backend/services/tutor/`)

- **Retrieval (`tutorRetrievalService.js`):** Performs syllabus-aware token + hashed-vector retrieval across `EducationalDocument`, `MasterLearningTemplate`, `LearningBlock`, `KnowledgeGraphNode`/`Edge`, and `DocumentChunk`, with prompt-injection guards and off-topic/above-grade scope boundaries.
- **Streaming & Continuity (`groqTutorService.js`):** Streams structured pedagogical turns (`SSE` via `/api/tutor/chat/stream`), enforces consistent feminine voice grammar when replying in Hindi/Hinglish/Marathi, honors on-the-fly language switching into any Indian script without refusing regional languages, and remembers conversation history (`TutorConversation`).

---

## 8. Sarthi: Voice-First, Screen-Aware Application Controller

Sarthi (`frontend/js/sarthi/` and `backend/services/sarthi/`) acts as an application-wide voice and UI operator embedded as a **draggable, viewport-clamped floating panel** across all four portals:

1. **Live Screen Context (`screenContextCollector.js` & `sarthiScreenContextService.js`):** Captures active portal, section, heading, visible interactive elements (buttons, tabs, selects with options, sliders with min/max, checkboxes), and workspace state (`digitalLab`, `codingStudio`, `financeStudio`), while sanitizing out assessment questions/options (`assessmentActive`) so test integrity is preserved.
2. **Instant Fast-Path + Groq Planner (`groqAgentService.js`):**
   - Direct navigation/control intents execute immediately (`<150ms` deterministic fast-path) without waiting on two LLM calls.
   - Multi-step or conversational queries route through `qwen/qwen3.8-27b` (`planSarthiAction`) -> authorized tools (`studentTools.js`, `teacherTools.js`, `institutionTools.js`, `parentTools.js`, `navigationTools.js`, `digitalLabTools.js`, `skillLabTools.js`, `tutorTools.js`).
3. **Allowlisted UI Action Executor (`uiActionExecutor.js`):** Only executes server-validated allowlisted actions (`navigate_section`, `click_element`, `select_option`, `fill_input`, `toggle_panel`, `scroll_to`), refuses interaction inside quiz/assessment forms, verifies DOM state after execution, and requests explicit user confirmation (`Confirmation` TTL 180s) for state-mutating Category-3 actions (e.g., publishing resources, creating classes, assigning labs).
4. **Persona & Output Alignment:** Enforces feminine Hindi/Hinglish grammar (`toFeminineVoiceHindi`) matching the spoken voice and answers student queries including classmate rosters, chapters, CNV summaries, and doubt routing into the AI Tutor.

---

## 9. Interactive Digital Laboratory (Physics and Chemistry)

Implemented in `backend/services/lab/` and `frontend/js/components/studentDigitalLab.js`:

- **4 Realistic 8-Stage Experiments** (`introduction -> apparatus -> perform -> observations -> calculations -> conclusion -> assessment -> completed`):
  1. `phys_ohms_law`: Interactive DC supply, plug switch, series ammeter, parallel voltmeter across nichrome resistor with drag-and-drop placement, brass terminal wiring, short-circuit fault detection, and live needle/current animations.
  2. `phys_simple_pendulum`: Retort stand & brass bob setup, adjustable string length `L` and release angle `theta`, live SHM swing animation, 1/10/20 oscillation stopwatch timing, and `L vs T^2` graphing.
  3. `chem_acid_base_indicators`: Safety PPE check, wash bottle, 4 unknown test-tube samples (`S1–S4`), pointer-dragged litmus strips, phenolphthalein, methyl orange, and universal pH indicators.
  4. `chem_titration`: Volumetric `0.10 M NaOH` burette vs `20.0 mL HCl` flask, PPE & indicator verification, stopcock drop dispensing (`+5.0`, `+2.0`, `+0.5`, `+0.1 mL`), pale-pink endpoint detection, and overshoot flagging.
- **Side-by-Side Sticky Workbench:** Drag tray sits beside the compact SVG workbench for scroll-free mouse/touch dragging.
- **CNV Integration & Lab Mentor:** Adjusts text size, contrast, step recaps, and contextual AI Lab Mentor scaffolding, ending with randomized MCQ evaluation showing full answer review.

---

## 10. Skill Lab (Coding Studio and Finance Studio)

Implemented in `backend/services/skill/` and `frontend/js/components/studentSkillLab.js`:

### Coding Studio (`skillCodingStudio.js` and `skillCodeExecutionService.js`)

- **6 Guided Tracks:** Programming Fundamentals (Python), C Programming, Python Development, Java & OOP, Web Development (HTML/CSS/JS), and Data Structures & Algorithms.
- **IDE Workspace:** Multi-file project tree, Ace editor with Light/Dark IDE toggle, multi-language sandbox execution (iframe sandbox for Web, Piston/Judge0/Docker sandboxes for Python, C, C++, Java), STDIN input, automated test-case verification, saved workspaces (`SkillCodeProject`), and progressive 5-tier hint Mentor (`skillMentorService.js`).

### Finance Studio (`skillFinanceStudio.js` and `skillFinanceEngineService.js`)

- **Interactive Modules & Deterministic Engines:** SIP Projection Calculator (with SVG compounding vs inflation real-purchasing-power charts), Simple vs Compound vs Idle Cash simulator, Fictional Educational Mutual Fund trade-off evaluator, Synthetic Market Portfolio Stress Simulator, and Risk-Return Decision Challenge (`SkillFinanceSnapshot`).

---

## 11. Three-Level Offline-First Architecture

Implemented across `frontend/js/offline/`, `frontend/sw.js`, and `backend/services/offline/`:

| Level | Operating Mode | Storage & Execution | Sync & Capabilities |
|---|---|---|---|
| **Level 1** | **Device Offline** | Service Worker (`saarth-shell-v25`, Network-First HTML/JS/CSS) + IndexedDB (`localDb.js`) + `localAssessmentEngine.js` | Offline access to downloaded Chapters, Digital Labs, and Skill Lab packs; local quiz/lab/assessment evaluation and queued events (`SyncEventRecord`) |
| **Level 2** | **School Local Network (Hub)** | Express server running with `SAARTH_HUB_MODE=true` on school Wi-Fi/LAN (`/api/hub/*`) | Serves cached institutional curriculum and receives LAN sync batches without internet access |
| **Level 3** | **Cloud Connected** | Full cloud APIs (`Groq`, `Sarvam`, `Google Translate`) | Automatic idempotent background sync (`syncEngineService.js`, conflict-checked by `eventId` and `contentVersion`) |

---

## 12. Frontend Design System and Interactive UX

- **Editorial Color Palette (`frontend/css/tokens.css`):** Warm parchment base `#ffe1a8`, card surface `#fff3da`, coral terracotta accent `#e26d5c`, plum `#723d46`, sage `#c9cba3`, and espresso ink `#472d30`, paired with Garamond serif typography on the public landing page and clean accessible UI sans/serif hierarchy across portals.
- **Landing Page Interactions (`frontend/index.html`, `preloader.js`, `scrollPath.js`, `vignetteBloomCanvas.js`, `textScrollParallax.js`):**
  - Stepped staircase preloader revealing SAARTH left-to-right before raising stairs.
  - Scroll-driven continuous SVG path stroke (`journey-path-stroke`) flowing under text across workflow and portal sections.
  - Animated Canvas2D Vignette Bloom halftone canvas (`hero-toward-light.jpg`) paired with Login / Sign Up modal dialogs.
- **Ambient Topographic Contours & 3D Stationery Physics (`frontend/js/components/ambientBackdrop.js`):**
  - Scroll-linked minimalist SVG topographic elevation contours positioned cleanly behind page content (`z-index: 0; pointer-events: none`).
  - Offscreen pre-rendered 3D-shaded sprites (open books, closed textbooks, pencils, fountain pens, pocket notebooks, ink nibs) animated via zero-allocation `Float32Array` Canvas2D physics with pairwise soft elastic separation, pointer/touch orbital swirl halo, swipe wake impulses, and scroll-depth parallax.
- **Collapsible Icon Rail Sidebar & Global Floating Study Notes (`portalShell.js`, `studentNotesWidget.js`):**
  - Hover-expanding icon rail sidebar across all 4 portals with minimalist pin toggle.
  - Persistent topbar `Notes` button opening a quick-capture drawer (text, multilingual voice STT, and PDF/image attachment upload to `LearningResource` independent scope), synced directly with the `Personal Library` tab.

---

## 13. API Surface Reference

All backend routes are mounted in `backend/app.js` under `/api`:

| Base Path | Route Module | Primary Responsibilities |
|---|---|---|
| `/api/auth` | `authRoutes.js` | Registration (Institution, Teacher, Student, Independent, Parent), login, token refresh, logout, role switching |
| `/api/users` | `userRoutes.js` | Profile read/update, language & accessibility preferences, session revocation |
| `/api/students` | `studentRoutes.js` | Student dashboard (enrolled classes, teachers, classmates, assigned chapters, independent library, guardians) |
| `/api/teachers` | `teacherRoutes.js` | Teacher dashboard, assigned classes, class student rosters, Stage 1 CNV review |
| `/api/parents` | `parentRoutes.js` | Parent dashboard, linked children progress, guardian acknowledgement |
| `/api/institutions` | `institutionRoutes.js` | Institute setup (`INST-XXXXXXXX`), membership joins, teacher/student roster management, institutional reports |
| `/api/classes` | `classRoutes.js` | Class/section CRUD, class codes, teacher subject assignments, student class enrolments |
| `/api/resources` | `resourceRoutes.js` | Class materials, independent student study notes & file attachments (`/independent`, `/my`, `/:id/attachment`, `DELETE /:id`) |
| `/api/documents` | `documentRoutes.js` | PDF upload, 6-stage ingestion status, Master Template, Knowledge Graph nodes/edges, block approval/publishing, student adaptive reader & quizzes |
| `/api/guardians` | `guardianRoutes.js` | Guardian link requests, student/institute approvals, revocation |
| `/api/uploads` | `uploadRoutes.js` | Authenticated avatar & resource file serving |
| `/api/assessments` | `assessmentRoutes.js` | Stage 1 blueprints, adaptive item delivery, telemetry submission, Sarvam STT/TTS, EF-CSE & CNV profile endpoints |
| `/api/tutor` | `tutorRoutes.js` | AI Tutor context, multi-turn SSE streaming chat, Sarvam STT/TTS voice endpoints, comprehension feedback |
| `/api/labs` | `labRoutes.js` | Digital Lab catalog, session start/resume, apparatus challenge, interactive bench actions, trial logging, calculation/conclusion, lab tutor, MCQ assessment |
| `/api/skills` | `skillRoutes.js` | Coding Studio & Finance Studio overview, code execution, evaluation, project persistence, SIP/interest/portfolio simulations, 5-tier AI Mentor |
| `/api/sarthi` | `sarthiRoutes.js` | Sarthi session state, screen context sync, agent reasoning + tool execution, pending confirmation handling, voice STT/TTS |
| `/api/offline`, `/api/hub` | `offlineRoutes.js` | Device/Hub capability probes, offline learning bundle downloads, idempotent sync batch upload (`SyncEventRecord`) |
| `/api/translate` | `translateRoutes.js` | Batch UI & content translation via Google Translation API |
| `/api/health` | `app.js` | Service and MongoDB readiness healthcheck |

---

## 14. Database Models Catalog

SAARTH uses 40 Mongoose schemas inside `backend/models/`:

| Domain | Models |
|---|---|
| **Identity, Institutions & Classrooms** | `User`, `UserProfile`, `Session`, `Institution`, `InstitutionMembership`, `Class`, `TeacherClassAssignment`, `StudentClassEnrolment`, `GuardianRelationship`, `VerificationRequest`, `AuditLog` |
| **Document Intelligence & Knowledge Graph** | `EducationalDocument`, `DocumentPage`, `EducationalElement`, `MasterLearningTemplate`, `LearningBlock`, `KnowledgeGraphNode`, `KnowledgeGraphEdge`, `DocumentChunk` |
| **Stage 1 Assessment & CNV Personalization** | `AssessmentBlueprint`, `AssessmentItem`, `AssessmentSession`, `AssessmentResponse`, `AssessmentEvidence`, `AssessmentRecommendation`, `CNVProfile`, `LearningPreferenceProfile`, `LearningResponseProfile`, `PersonalizedLessonPlan`, `LearningEffectivenessRecord` |
| **AI Tutor & Sarthi Agent** | `TutorConversation`, `TutorLearningEvent`, `SarthiSession` |
| **Digital Lab & Skill Lab** | `LabAssignment`, `LabSession`, `SkillProgress`, `SkillCodeProject`, `SkillFinanceSnapshot` |
| **Resources & Offline Sync** | `LearningResource`, `SyncEventRecord` |

---

## 15. Security, Authentication and RBAC

- **Password Security:** Argon2id hashing (`argon2`).
- **Session & Token Architecture:** Short-lived JWT access tokens + HTTP-only cookies backed by MongoDB-stored revocable `Session` documents, CSRF token validation (`requireCsrf`) on mutating routes, and role-scoped authorization (`requireRole`).
- **Input, Upload & Header Hardening:** `helmet` strict CSP, `cors` origin pinning, `express-rate-limit` per endpoint class (auth, AI tutor chat/voice, PDF ingestion), `multer` + `sharp` magic-byte image/PDF validation (`upload.js`), and centralized audit trails (`AuditLog`).
- **Academic Integrity Controls:** Assessment endpoints and `uiActionExecutor.js` block Sarthi from viewing live quiz questions or interacting with quiz/assessment controls.

---

## 16. Environment Configuration

Copy `.env.example` to `.env` inside `saartha/` (or `saartha/backend/.env`) and configure:

| Variable Group | Keys | Notes |
|---|---|---|
| **Server & DB** | `PORT`, `NODE_ENV`, `MONGO_URI`, `FRONTEND_ORIGIN` | Defaults: port `5001`, `mongodb://127.0.0.1:27017/saartha_dev` |
| **Secrets** | `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `SESSION_COOKIE_SECRET` | Minimum 32 characters required in production |
| **Groq (Ingestion)** | `GROQ_INGESTION_API_KEY`, `GROQ_INGESTION_MODEL`, `GROQ_MAX_CALLS` | Default model: `openai/gpt-oss-120b`; max 6 calls per PDF |
| **Groq (Tutor & Sarthi)** | `GROQ_TUTOR_API_KEY`, `GROQ_TUTOR_MODEL`, `GROQ_TIMEOUT_MS` | Default model: `qwen/qwen3.8-27b` |
| **Sarvam Speech** | `SARVAM_API_KEY`, `SARVAM_VOICE_AGENT_API_KEY`, `SARVAM_STT_MODEL`, `SARVAM_TTS_MODEL`, `SARVAM_TTS_SPEAKER` | Models: `saaras:v4` (STT), `bulbul:v4-flash` (TTS) |
| **Translation** | `GOOGLE_TRANSLATE_API_KEY` | Powers multilingual UI and content translation |
| **OCR & PDF** | `PDF_STORAGE_DIR`, `MAX_PDF_BYTES`, `MAX_PDF_PAGES`, `OCR_ENABLED`, `OCR_LANGUAGES`, `OCR_MIN_TEXT_CHARS_PER_PAGE` | OCR falls back automatically when page text `< 40` chars |
| **Code Sandboxes** | `CODE_EXECUTION_PROVIDER`, `PISTON_API_URL`, `JUDGE0_API_URL`, `JUDGE0_API_KEY`, `DOCKER_EXECUTION_ENABLED`, `CODE_EXEC_TIMEOUT_MS`, `CODE_EXEC_MEMORY_MB` | Supports `auto`, `piston`, `judge0`, `docker`, `disabled` |
| **Offline School Hub** | `SAARTH_HUB_MODE`, `SAARTH_HUB_ID`, `SAARTH_HUB_NAME`, `SAARTH_CLOUD_SYNC_URL`, `OFFLINE_MAX_SYNC_BATCH` | Enables Level-2 local LAN hub mode when `SAARTH_HUB_MODE=true` |

---

## 17. Running Locally and Running Tests

### Prerequisites

- Node.js 18+
- MongoDB running locally (or remote `MONGO_URI`)

### Start the Application

```bash
cd saartha/backend
npm install
npm start
```

For auto-reload during development:

```bash
cd saartha/backend
npm run dev
```

Open `http://localhost:5001` in your browser.

### Run the Test Suites

Automated test suites reside in `saartha/backend/tests/` (`ai-tutor-e2e.test.js`, `digital-lab-e2e.test.js`, `ef-cse-and-adaptive.test.js`, `offline-first-e2e.test.js`, `sarthi-e2e.test.js`, `skill-lab-e2e.test.js`, `stage1-e2e.test.js`, `translate-contextual.test.js`). Run with `NODE_ENV=test` so test rate limits apply and offline deterministic fallbacks execute without charging external AI/voice APIs:

```powershell
# PowerShell (Windows)
cd saartha/backend
$env:NODE_ENV="test"
npm test
```

```bash
# POSIX / Bash
cd saartha/backend
NODE_ENV=test npm test
```
