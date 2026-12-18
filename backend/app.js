const path = require('path');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const mongoose = require('mongoose');

const config = require('./config/env');
const { errorHandler } = require('./utils/errors');

const authRoutes = require('./routes/authRoutes');
const userRoutes = require('./routes/userRoutes');
const studentRoutes = require('./routes/studentRoutes');
const teacherRoutes = require('./routes/teacherRoutes');
const parentRoutes = require('./routes/parentRoutes');
const institutionRoutes = require('./routes/institutionRoutes');
const classRoutes = require('./routes/classRoutes');
const resourceRoutes = require('./routes/resourceRoutes');
const documentRoutes = require('./routes/documentRoutes');
const guardianRoutes = require('./routes/guardianRoutes');
const uploadRoutes = require('./routes/uploadRoutes');
const assessmentRoutes = require('./routes/assessmentRoutes');
const tutorRoutes = require('./routes/tutorRoutes');
const labRoutes = require('./routes/labRoutes');
const skillRoutes = require('./routes/skillRoutes');
const sarthiRoutes = require('./routes/sarthiRoutes');
const offlineRoutes = require('./routes/offlineRoutes');
const translateRoutes = require('./routes/translateRoutes');

const app = express();

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", "data:", "blob:"],
      mediaSrc: ["'self'", "data:", "blob:"],
      connectSrc: ["'self'", "http:", "https:"],
      fontSrc: ["'self'"],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"]
    }
  },
  crossOriginEmbedderPolicy: false
}));

app.use(cors({
  origin: config.frontendOrigin,
  credentials: true
}));

app.use(express.json({ limit: '100kb' }));
app.use(express.urlencoded({ extended: true, limit: '100kb' }));
app.use(cookieParser(config.sessionCookieSecret));

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/students', studentRoutes);
app.use('/api/teachers', teacherRoutes);
app.use('/api/parents', parentRoutes);
app.use('/api/institutions', institutionRoutes);
app.use('/api/classes', classRoutes);
app.use('/api/resources', resourceRoutes);
app.use('/api/documents', documentRoutes);
app.use('/api/guardians', guardianRoutes);
app.use('/api/uploads', uploadRoutes);
app.use('/api/assessments', assessmentRoutes);
app.use('/api/tutor', tutorRoutes);
app.use('/api/labs', labRoutes);
app.use('/api/skills', skillRoutes);
app.use('/api/sarthi', sarthiRoutes);
app.use('/api/offline', offlineRoutes);
app.use('/api/hub', offlineRoutes);
app.use('/api/translate', translateRoutes);

app.get('/api/health', (req, res) => {
  res.json({
    success: true,
    service: 'SAARTH Backend',
    dbConnected: mongoose.connection.readyState === 1
  });
});

// Serve static frontend files (always revalidate so SW/browser never serve stale UI mixes)
const frontendDir = path.resolve(__dirname, '../frontend');
app.use(express.static(frontendDir, {
  setHeaders(res, filePath) {
    if (/\.(html|css|js|webmanifest)$/i.test(filePath)) {
      res.setHeader('Cache-Control', 'no-cache, must-revalidate');
    }
  }
}));

app.use('/api/*', (req, res) => {
  res.status(404).json({
    success: false,
    code: 'NOT_FOUND',
    message: 'API endpoint not found.'
  });
});

app.use(errorHandler);

module.exports = app;
