const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const config = require('../../config/env');
const { AppError } = require('../../utils/errors');

const MAX_FILES = 12;
const MAX_TOTAL_SOURCE_BYTES = 65536;
const MAX_STDIN_BYTES = 8192;

const LANGUAGE_SPECS = {
  python: {
    id: 'python',
    label: 'Python 3',
    supported: true,
    compiled: false,
    defaultEntry: 'main.py',
    pistonLang: 'python',
    pistonVersion: '3.10.0',
    judge0Id: 100,
    dockerImage: 'python:3.12-alpine',
    supportedTerminalHelp: 'Isolated Python 3.12 container sandbox supporting STDIN and standard library modules (math, json, collections).'
  },
  c: {
    id: 'c',
    label: 'C (GCC)',
    supported: true,
    compiled: true,
    defaultEntry: 'main.c',
    pistonLang: 'c',
    pistonVersion: '10.2.0',
    judge0Id: 50,
    dockerImage: 'gcc:13',
    supportedTerminalHelp: 'Isolated GCC C compiler (compile then execute) supporting STDIN and C11 headers (<stdio.h>, <stdlib.h>, <math.h>, <string.h>).'
  },
  cpp: {
    id: 'cpp',
    label: 'C++ (G++)',
    supported: true,
    compiled: true,
    defaultEntry: 'main.cpp',
    pistonLang: 'cpp',
    pistonVersion: '10.2.0',
    judge0Id: 54,
    dockerImage: 'gcc:13',
    supportedTerminalHelp: 'Isolated G++ C++17 compiler supporting STL containers (<vector>, <string>, <algorithm>) and STDIN.'
  },
  java: {
    id: 'java',
    label: 'Java (JDK 17)',
    supported: true,
    compiled: true,
    defaultEntry: 'Main.java',
    pistonLang: 'java',
    pistonVersion: '15.0.2',
    judge0Id: 91,
    dockerImage: 'eclipse-temurin:21-jdk-alpine',
    supportedTerminalHelp: 'Isolated JDK 17 compiler (javac Main.java && java Main) supporting java.util / java.io / java.lang and STDIN.'
  },
  javascript: {
    id: 'javascript',
    label: 'JavaScript (Node)',
    supported: true,
    compiled: false,
    defaultEntry: 'main.js',
    pistonLang: 'javascript',
    pistonVersion: '18.15.0',
    judge0Id: 97,
    dockerImage: 'node:20-alpine',
    browserSandboxCapable: true,
    supportedTerminalHelp: 'Isolated Node.js 20 sandbox container supporting console output and STDIN.'
  },
  web: {
    id: 'web',
    label: 'Web (HTML / CSS / JS)',
    supported: true,
    compiled: false,
    defaultEntry: 'index.html',
    browserSandboxOnly: true,
    supportedTerminalHelp: 'Executes safely inside an opaque-origin browser sandbox (<iframe sandbox="allow-scripts">) with live DOM preview and captured console logs.'
  },
  go: { id: 'go', label: 'Go (Future Track)', supported: false },
  rust: { id: 'rust', label: 'Rust (Future Track)', supported: false },
  sql: { id: 'sql', label: 'SQL (Future Track)', supported: false }
};

function sanitizeRelativePath(rawPath, fallback = 'main.txt') {
  const cleaned = String(rawPath || fallback).replace(/\\/g, '/').replace(/^\/+/, '').trim();
  if (!cleaned || cleaned.includes('..') || !/^[a-zA-Z0-9_.\-/]+$/.test(cleaned)) {
    throw new AppError(`Invalid file path "${rawPath}". Use letters, numbers, slashes, dots, hyphens, or underscores only.`, 400, 'INVALID_FILE_PATH');
  }
  return cleaned;
}

function validateExecutionPayload(language, files, stdin = '') {
  const spec = LANGUAGE_SPECS[String(language || '').toLowerCase()];
  if (!spec || !spec.supported) {
    throw new AppError(
      `Language "${language}" is not currently supported by the execution environment. Supported languages: Python, C, C++, Java, JavaScript, Web (HTML/CSS/JS).`,
      400,
      'UNSUPPORTED_LANGUAGE'
    );
  }
  if (!Array.isArray(files) || files.length === 0) {
    throw new AppError('Provide at least one source file to execute.', 400, 'EMPTY_PROJECT_FILES');
  }
  if (files.length > MAX_FILES) {
    throw new AppError(`Maximum ${MAX_FILES} files allowed per execution.`, 400, 'TOO_MANY_FILES');
  }

  let totalBytes = 0;
  const sanitized = files.map((f, idx) => {
    const safePath = sanitizeRelativePath(f.path, idx === 0 ? spec.defaultEntry : `file_${idx}.txt`);
    const content = String(f.content ?? '');
    totalBytes += Buffer.byteLength(content, 'utf8');
    return {
      path: safePath,
      content,
      isEntry: Boolean(f.isEntry)
    };
  });

  if (totalBytes > MAX_TOTAL_SOURCE_BYTES) {
    throw new AppError(`Total source size exceeds ${MAX_TOTAL_SOURCE_BYTES} bytes limit.`, 400, 'SOURCE_TOO_LARGE');
  }

  // Ensure entry file is ordered first for compilers / runtimes
  const entryIdx = sanitized.findIndex((f) => f.isEntry || f.path === spec.defaultEntry);
  if (entryIdx > 0) {
    const [entryFile] = sanitized.splice(entryIdx, 1);
    sanitized.unshift(entryFile);
  }

  const stdinStr = String(stdin ?? '');
  if (Buffer.byteLength(stdinStr, 'utf8') > MAX_STDIN_BYTES) {
    throw new AppError(`STDIN input exceeds ${MAX_STDIN_BYTES} bytes limit.`, 400, 'STDIN_TOO_LARGE');
  }

  return { spec, files: sanitized, stdin: stdinStr };
}

function truncateOutput(str) {
  const s = String(str ?? '');
  const cap = config.codeExecution.maxOutputBytes || 16384;
  if (Buffer.byteLength(s, 'utf8') <= cap) return s;
  return `${s.slice(0, cap)}\n... [Output truncated at ${cap} bytes safety limit]`;
}

function resolveActiveProvider(overrides = {}) {
  const pref = String(overrides.provider || config.codeExecution.provider || 'auto').toLowerCase();
  const pistonUrl = overrides.pistonApiUrl ?? config.codeExecution.pistonApiUrl;
  const judge0Url = overrides.judge0ApiUrl ?? config.codeExecution.judge0ApiUrl;
  const dockerEnabled = overrides.dockerEnabled ?? config.codeExecution.dockerEnabled;

  if (pref === 'disabled') return { provider: 'none' };
  if (pref === 'piston') return pistonUrl ? { provider: 'piston', url: pistonUrl } : { provider: 'none' };
  if (pref === 'judge0') return judge0Url ? { provider: 'judge0', url: judge0Url } : { provider: 'none' };
  if (pref === 'docker') return dockerEnabled ? { provider: 'docker' } : { provider: 'none' };

  if (pistonUrl) return { provider: 'piston', url: pistonUrl };
  if (judge0Url) return { provider: 'judge0', url: judge0Url };
  if (dockerEnabled) return { provider: 'docker' };
  return { provider: 'none' };
}

async function runViaPiston(url, spec, files, stdin) {
  const endpoint = `${url.replace(/\/+$/, '')}/api/v2/execute`.replace(/(\/api\/v2\/execute)+$/, '/api/v2/execute');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), (config.codeExecution.timeoutMs || 5000) + 5000);
  const started = Date.now();

  try {
    const headers = { 'Content-Type': 'application/json' };
    if (config.codeExecution.pistonApiKey) {
      headers.Authorization = `Bearer ${config.codeExecution.pistonApiKey}`;
    }
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        language: spec.pistonLang,
        version: spec.pistonVersion,
        files: files.map((f) => ({ name: f.path, content: f.content })),
        stdin,
        compile_timeout: 10000,
        run_timeout: config.codeExecution.timeoutMs || 5000,
        compile_memory_limit: (config.codeExecution.memoryMb || 128) * 1024 * 1024,
        run_memory_limit: (config.codeExecution.memoryMb || 128) * 1024 * 1024
      })
    });
    if (!resp.ok) {
      const errBody = await resp.text().catch(() => '');
      throw new AppError(`Sandbox execution service returned HTTP ${resp.status}: ${errBody.slice(0, 200)}`, 502, 'SANDBOX_HTTP_ERROR');
    }
    const data = await resp.json();
    const compile = data.compile || null;
    const run = data.run || {};
    const compileFailed = Boolean(compile && compile.code !== 0);

    return {
      provider: 'piston',
      language: spec.id,
      status: compileFailed ? 'compile_error' : (run.signal === 'SIGKILL' ? 'timeout' : (run.code === 0 ? 'completed' : 'runtime_error')),
      compiled: compile ? compile.code === 0 : true,
      compileStdout: truncateOutput(compile?.stdout || ''),
      compileStderr: truncateOutput(compile?.stderr || compile?.output || ''),
      stdout: truncateOutput(run.stdout || ''),
      stderr: truncateOutput(run.stderr || ''),
      exitCode: compileFailed ? compile.code : (run.code ?? null),
      signal: run.signal || compile?.signal || null,
      elapsedMs: Date.now() - started
    };
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError(`Isolated Piston sandbox unreachable: ${err.message}`, 503, 'EXECUTION_SANDBOX_UNAVAILABLE');
  } finally {
    clearTimeout(timeout);
  }
}

function bundleSingleSourceForJudge0(spec, files) {
  const entry = files[0];
  if (files.length <= 1) return entry.content;

  if (spec.id === 'python') {
    const extras = files.slice(1).filter((f) => f.path.endsWith('.py'));
    if (!extras.length) return entry.content;
    const prelude = [
      'import sys, types',
      ...extras.map((f) => {
        const modName = f.path.replace(/\.py$/i, '').replace(/\//g, '.');
        return `_m = types.ModuleType(${JSON.stringify(modName)})\nexec(${JSON.stringify(f.content)}, _m.__dict__)\nsys.modules[${JSON.stringify(modName)}] = _m`;
      })
    ].join('\n');
    return `${prelude}\n\n${entry.content}`;
  }

  return entry.content;
}

async function runViaJudge0(url, spec, files, stdin) {
  const endpoint = `${url.replace(/\/+$/, '')}/submissions?base64_encoded=false&wait=true`;
  const sourceCode = bundleSingleSourceForJudge0(spec, files);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), (config.codeExecution.timeoutMs || 5000) + 6000);
  const started = Date.now();

  try {
    const headers = { 'Content-Type': 'application/json' };
    if (config.codeExecution.judge0ApiKey) {
      headers[config.codeExecution.judge0AuthHeader || 'X-RapidAPI-Key'] = config.codeExecution.judge0ApiKey;
    }
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        language_id: spec.judge0Id,
        source_code: sourceCode,
        stdin,
        cpu_time_limit: Math.ceil((config.codeExecution.timeoutMs || 5000) / 1000),
        wall_time_limit: Math.ceil((config.codeExecution.timeoutMs || 5000) / 1000) + 3,
        memory_limit: (config.codeExecution.memoryMb || 128) * 1024
      })
    });
    if (!resp.ok) {
      throw new AppError(`Judge0 execution service returned HTTP ${resp.status}`, 502, 'SANDBOX_HTTP_ERROR');
    }
    const data = await resp.json();
    const statusId = data.status?.id || 0;
    const isCompileErr = statusId === 6;
    const isTimeout = statusId === 5;

    return {
      provider: 'judge0',
      language: spec.id,
      status: isCompileErr ? 'compile_error' : (isTimeout ? 'timeout' : (statusId === 3 ? 'completed' : 'runtime_error')),
      compiled: !isCompileErr,
      compileStdout: '',
      compileStderr: truncateOutput(data.compile_output || ''),
      stdout: truncateOutput(data.stdout || ''),
      stderr: truncateOutput(data.stderr || data.message || ''),
      exitCode: data.exit_code ?? (statusId === 3 ? 0 : 1),
      signal: null,
      elapsedMs: Date.now() - started
    };
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError(`Isolated Judge0 sandbox unreachable: ${err.message}`, 503, 'EXECUTION_SANDBOX_UNAVAILABLE');
  } finally {
    clearTimeout(timeout);
  }
}

function buildDockerExecutionCommand(spec, workDir, entryName) {
  const mem = `${config.codeExecution.memoryMb || 128}m`;
  const timeoutSec = Math.ceil((config.codeExecution.timeoutMs || 5000) / 1000);
  const baseFlags = [
    'run', '--rm', '-i',
    '--network=none',
    '--cpus=0.5',
    `--memory=${mem}`,
    '--pids-limit=32',
    '--cap-drop=ALL',
    '--security-opt=no-new-privileges',
    '--user=65534:65534',
    '-v', `${workDir}:/work:ro`,
    '--tmpfs', '/tmp:rw,exec,nosuid,size=64m',
    '-w', '/work'
  ];

  let shellCmd = '';
  if (spec.id === 'python') {
    shellCmd = `timeout ${timeoutSec} python3 /work/${entryName}`;
  } else if (spec.id === 'javascript') {
    shellCmd = `timeout ${timeoutSec} node /work/${entryName}`;
  } else if (spec.id === 'c') {
    shellCmd = `gcc /work/*.c -o /tmp/a.out -lm && timeout ${timeoutSec} /tmp/a.out`;
  } else if (spec.id === 'cpp') {
    shellCmd = `g++ -std=c++17 /work/*.cpp -o /tmp/a.out && timeout ${timeoutSec} /tmp/a.out`;
  } else if (spec.id === 'java') {
    const mainCls = entryName.replace(/\.java$/i, '');
    shellCmd = `mkdir -p /tmp/jout && javac -d /tmp/jout /work/*.java && timeout ${timeoutSec} java -cp /tmp/jout ${mainCls}`;
  }

  return [...baseFlags, spec.dockerImage, 'sh', '-c', shellCmd];
}

async function runViaDockerContainer(spec, files, stdin) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'saartha-sandbox-'));
  const started = Date.now();
  try {
    for (const f of files) {
      const target = path.join(tmpDir, f.path);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, f.content, 'utf8');
    }

    const args = buildDockerExecutionCommand(spec, tmpDir, files[0].path);
    return await new Promise((resolve, reject) => {
      const proc = spawn('docker', args, { stdio: ['pipe', 'pipe', 'pipe'], env: {} });
      let stdout = '';
      let stderr = '';
      let killed = false;
      const timer = setTimeout(() => {
        killed = true;
        try { proc.kill('SIGKILL'); } catch (_) {}
      }, (config.codeExecution.timeoutMs || 5000) + 6000);

      proc.stdout.on('data', (chunk) => { stdout += chunk.toString('utf8'); });
      proc.stderr.on('data', (chunk) => { stderr += chunk.toString('utf8'); });
      proc.on('error', (err) => {
        clearTimeout(timer);
        reject(new AppError(`Docker container runner failed: ${err.message}`, 503, 'EXECUTION_SANDBOX_UNAVAILABLE'));
      });
      proc.on('close', (code) => {
        clearTimeout(timer);
        if (code === 125 || code === 127) {
          reject(new AppError('Docker daemon or language image unavailable on host.', 503, 'EXECUTION_SANDBOX_UNAVAILABLE'));
          return;
        }
        resolve({
          provider: 'docker',
          language: spec.id,
          status: killed || code === 124 ? 'timeout' : (code === 0 ? 'completed' : 'runtime_error'),
          compiled: true,
          compileStdout: '',
          compileStderr: '',
          stdout: truncateOutput(stdout),
          stderr: truncateOutput(stderr),
          exitCode: code,
          signal: killed ? 'SIGKILL' : null,
          elapsedMs: Date.now() - started
        });
      });

      if (stdin) proc.stdin.write(stdin);
      proc.stdin.end();
    });
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
  }
}

/**
 * Executes code ONLY inside an isolated sandbox provider (Piston, Judge0, or Docker container).
 * NEVER runs untrusted student code on the SAARTH application server host OS.
 */
async function executeInSandbox({ language, files, stdin = '', providerOverrides = {} }) {
  const { spec, files: safeFiles, stdin: safeStdin } = validateExecutionPayload(language, files, stdin);

  if (spec.browserSandboxOnly) {
    return {
      provider: 'browser_iframe_sandbox',
      language: spec.id,
      status: 'browser_sandbox',
      compiled: true,
      compileStdout: '',
      compileStderr: '',
      stdout: '',
      stderr: '',
      exitCode: 0,
      elapsedMs: 0,
      message: 'Web (HTML/CSS/JS) projects execute inside the browser opaque-origin sandboxed preview frame.'
    };
  }

  const active = resolveActiveProvider(providerOverrides);
  if (active.provider === 'none') {
    throw new AppError(
      'Isolated code-execution sandbox is not configured yet (set PISTON_API_URL, JUDGE0_API_URL, or start Docker with DOCKER_EXECUTION_ENABLED=true). SAARTH refuses to run untrusted student code directly on the application server.',
      503,
      'EXECUTION_SANDBOX_UNAVAILABLE'
    );
  }

  if (active.provider === 'piston') return runViaPiston(active.url, spec, safeFiles, safeStdin);
  if (active.provider === 'judge0') return runViaJudge0(active.url, spec, safeFiles, safeStdin);
  return runViaDockerContainer(spec, safeFiles, safeStdin);
}

function normalizeOutputForCompare(text) {
  return String(text ?? '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.replace(/\s+$/g, ''))
    .join('\n')
    .trim();
}

/**
 * Evaluates student files against visible & hidden test cases inside the configured sandbox.
 */
async function evaluateExerciseWithSandbox({ exercise, files, providerOverrides = {} }) {
  const cases = exercise.testCases || [];
  if (!cases.length) {
    throw new AppError('No automated test cases configured for this exercise.', 400, 'NO_TEST_CASES');
  }

  const results = [];
  for (let i = 0; i < cases.length; i++) {
    const tc = cases[i];
    const execRes = await executeInSandbox({
      language: exercise.language,
      files,
      stdin: tc.stdin || '',
      providerOverrides
    });

    const actual = normalizeOutputForCompare(execRes.stdout);
    const expected = normalizeOutputForCompare(tc.expectedStdout);
    const passed = execRes.status === 'completed' && actual === expected;

    results.push({
      caseIndex: i + 1,
      isHidden: Boolean(tc.isHidden),
      passed,
      status: execRes.status,
      inputPreview: tc.isHidden ? '[Hidden Test Input]' : String(tc.stdin || '(none)'),
      expectedOutput: tc.isHidden ? '[Hidden Expected Output]' : expected,
      actualOutput: tc.isHidden ? (passed ? '[Matched]' : '[Output did not match hidden test case]') : actual,
      errorMessage: execRes.compileStderr || execRes.stderr || ''
    });

    if (execRes.status === 'compile_error') {
      // Stop running remaining test cases if code fails compilation
      break;
    }
  }

  const passedCount = results.filter((r) => r.passed).length;
  const totalCount = cases.length;
  const allPassed = passedCount === totalCount && results.length === totalCount;

  return {
    exerciseId: exercise.exerciseId,
    language: exercise.language,
    allPassed,
    passedCount,
    totalCount,
    scorePct: Math.round((passedCount / totalCount) * 100),
    results
  };
}

function getExecutionCapabilities() {
  const active = resolveActiveProvider();
  return {
    provider: active.provider,
    sandboxAvailable: active.provider !== 'none',
    languages: Object.values(LANGUAGE_SPECS).map((l) => ({
      id: l.id,
      label: l.label,
      supported: Boolean(l.supported),
      compiled: Boolean(l.compiled),
      browserSandboxOnly: Boolean(l.browserSandboxOnly),
      browserSandboxCapable: Boolean(l.browserSandboxCapable),
      supportedTerminalHelp: l.supportedTerminalHelp || 'Planned future track.'
    }))
  };
}

module.exports = {
  LANGUAGE_SPECS,
  sanitizeRelativePath,
  validateExecutionPayload,
  buildDockerExecutionCommand,
  executeInSandbox,
  evaluateExerciseWithSandbox,
  normalizeOutputForCompare,
  getExecutionCapabilities
};
