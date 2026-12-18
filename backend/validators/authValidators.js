const { AppError } = require('../utils/errors');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MOBILE_REGEX = /^\+?[1-9]\d{7,14}$/;

function normalizeIdentifier({ email, mobile }) {
  const cleanEmail = email ? String(email).trim().toLowerCase() : null;
  const cleanMobile = mobile ? String(mobile).replace(/[\s-]/g, '').trim() : null;

  if (!cleanEmail && !cleanMobile) {
    throw new AppError('Please provide an email address or mobile number.', 400, 'MISSING_CONTACT');
  }
  if (cleanEmail && !EMAIL_REGEX.test(cleanEmail)) {
    throw new AppError('Please provide a valid email address.', 400, 'INVALID_EMAIL');
  }
  if (cleanMobile && !MOBILE_REGEX.test(cleanMobile)) {
    throw new AppError('Please provide a valid mobile number (8-15 digits, optional + country code).', 400, 'INVALID_MOBILE');
  }

  return { email: cleanEmail, mobile: cleanMobile };
}

function validatePassword(password) {
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
    throw new AppError('Password must be between 8 and 128 characters.', 400, 'WEAK_PASSWORD');
  }
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    throw new AppError('Password must include at least one letter and one number.', 400, 'WEAK_PASSWORD');
  }
}

function resolveAgeAndMinor({ dateOfBirth, ageRange }) {
  let parsedDob = null;
  let computedAge = null;

  if (dateOfBirth) {
    parsedDob = new Date(dateOfBirth);
    if (Number.isNaN(parsedDob.getTime())) {
      throw new AppError('Invalid date of birth.', 400, 'INVALID_DOB');
    }
    const now = new Date();
    computedAge = now.getFullYear() - parsedDob.getFullYear();
    const m = now.getMonth() - parsedDob.getMonth();
    if (m < 0 || (m === 0 && now.getDate() < parsedDob.getDate())) {
      computedAge -= 1;
    }
    if (computedAge < 4 || computedAge > 110) {
      throw new AppError('Please enter a valid date of birth.', 400, 'INVALID_DOB');
    }
  }

  const validRanges = ['under_13', '13_to_17', '18_to_24', '25_plus'];
  let cleanRange = ageRange && validRanges.includes(ageRange) ? ageRange : null;

  if (!cleanRange && computedAge !== null) {
    if (computedAge < 13) cleanRange = 'under_13';
    else if (computedAge < 18) cleanRange = '13_to_17';
    else if (computedAge < 25) cleanRange = '18_to_24';
    else cleanRange = '25_plus';
  }

  const isMinor = (computedAge !== null && computedAge < 18) ||
    cleanRange === 'under_13' ||
    cleanRange === '13_to_17';

  return {
    dateOfBirth: parsedDob,
    ageRange: cleanRange,
    isMinor
  };
}

module.exports = {
  normalizeIdentifier,
  validatePassword,
  resolveAgeAndMinor
};
