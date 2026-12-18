import { apiRequest } from '../services/apiClient.js';
import { getPortalUrl, bindTenDigitMobileInputs, validateTenDigitMobileForm } from '../core/authState.js';
import { initSiteTranslator } from '../components/siteTranslator.js';

initSiteTranslator();

const roleTabs = document.querySelectorAll('.role-tab');
const formStudent = document.getElementById('form-student');
const formTeacher = document.getElementById('form-teacher');
const formParent = document.getElementById('form-parent');
const formInstitute = document.getElementById('form-institute');
const alertBox = document.getElementById('register-alert');

function showAlert(type, message) {
  alertBox.className = `alert alert--${type}`;
  alertBox.textContent = message;
  alertBox.classList.remove('hidden');
}

function selectRole(role) {
  roleTabs.forEach((tab) => {
    tab.setAttribute('aria-selected', String(tab.dataset.role === role));
  });
  formStudent.classList.toggle('hidden', role !== 'student');
  formTeacher.classList.toggle('hidden', role !== 'teacher');
  formParent.classList.toggle('hidden', role !== 'parent');
  if (formInstitute) formInstitute.classList.toggle('hidden', role !== 'institute');
  alertBox.classList.add('hidden');
}

roleTabs.forEach((tab) => {
  tab.addEventListener('click', () => selectRole(tab.dataset.role));
});

const urlRole = new URLSearchParams(window.location.search).get('role');
if (['student', 'teacher', 'parent', 'institute'].includes(urlRole)) {
  selectRole(urlRole);
}

const pathwayBtns = document.querySelectorAll('.pathway-option');
const studentTypeInput = document.getElementById('studentType');
const independentFields = document.getElementById('independent-fields');
const institutionFields = document.getElementById('institution-fields');

pathwayBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    const pathway = btn.dataset.pathway;
    studentTypeInput.value = pathway;
    pathwayBtns.forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
    independentFields.classList.toggle('hidden', pathway !== 'independent');
    institutionFields.classList.toggle('hidden', pathway !== 'institution');
  });
});

document.getElementById('stu-age-range').addEventListener('change', (e) => {
  const isMinor = ['under_13', '13_to_17'].includes(e.target.value);
  document.getElementById('minor-consent-box').classList.toggle('hidden', !isMinor);
});

bindTenDigitMobileInputs([formStudent, formTeacher, formParent, formInstitute]);
const validateStrictMobileForm = (formEl) =>
  validateTenDigitMobileForm(formEl, (msg) => showAlert('error', msg));

async function handleMultipartSubmit(endpoint, formEl) {
  alertBox.classList.add('hidden');
  if (!validateStrictMobileForm(formEl)) return;
  const formData = new FormData(formEl);
  try {
    const res = await apiRequest(endpoint, {
      method: 'POST',
      body: formData
    });
    const role = res.data.user.activeRole;
    window.location.assign(getPortalUrl(role));
  } catch (err) {
    showAlert('error', err.message || 'Registration failed.');
  }
}

formStudent.addEventListener('submit', (e) => {
  e.preventDefault();
  handleMultipartSubmit('/auth/register/student', formStudent);
});

formTeacher.addEventListener('submit', (e) => {
  e.preventDefault();
  handleMultipartSubmit('/auth/register/teacher', formTeacher);
});

formParent.addEventListener('submit', async (e) => {
  e.preventDefault();
  alertBox.classList.add('hidden');
  if (!validateStrictMobileForm(formParent)) return;
  const body = Object.fromEntries(new FormData(formParent).entries());
  try {
    const res = await apiRequest('/auth/register/parent', {
      method: 'POST',
      body: JSON.stringify(body)
    });
    window.location.assign(getPortalUrl(res.data.user.activeRole));
  } catch (err) {
    showAlert('error', err.message || 'Registration failed.');
  }
});

if (formInstitute) {
  formInstitute.addEventListener('submit', async (e) => {
    e.preventDefault();
    alertBox.classList.add('hidden');
    if (!validateStrictMobileForm(formInstitute)) return;
    const body = Object.fromEntries(new FormData(formInstitute).entries());
    try {
      const res = await apiRequest('/auth/register/institution-admin', {
        method: 'POST',
        body: JSON.stringify(body)
      });
      window.location.assign(getPortalUrl(res.data.user.activeRole));
    } catch (err) {
      showAlert('error', err.message || 'Institute registration failed.');
    }
  });
}
