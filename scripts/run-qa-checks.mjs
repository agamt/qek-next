#!/usr/bin/env node
/**
 * Batched QA Checks Runner with Folded Failure Output (Zero External Dependencies)
 *
 * Runs static checks, forbidden-pattern scans (--check-forbidden), and
 * Scenario ID traceability checks (--check-traceability) in a single command.
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const ANSI_RE = /\x1B(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1B]*(?:\x07|\x1B\\)|[@-Z\\-_])/g;

export function parseArgs(argv) {
  const args = {
    cwd: process.cwd(),
    failFast: false,
    maxBytes: 8800,
    commands: [],
    checkForbidden: false,
    checkTraceability: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--help' || k === '-h') args.help = true;
    else if (k === '--fail-fast') args.failFast = true;
    else if (k === '--check-forbidden') args.checkForbidden = true;
    else if (k === '--check-traceability') args.checkTraceability = true;
    else if (k === '--cwd' && argv[i + 1]) args.cwd = path.resolve(argv[++i]);
    else if (k === '--max-bytes' && argv[i + 1]) {
      const n = Number(argv[++i]);
      if (Number.isFinite(n) && n >= 1000) args.maxBytes = Math.trunc(n);
    } else if (k === '--cmd' && argv[i + 1]) {
      args.commands.push(argv[++i]);
    } else if (!k.startsWith('--')) {
      args.commands.push(k);
    }
  }
  return args;
}

export function cleanOutput(raw) {
  return String(raw || '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => {
      const parts = line.split('\r');
      return parts[parts.length - 1].replace(ANSI_RE, '').trimEnd();
    })
    .filter((line, idx, arr) => line !== '' || (idx > 0 && arr[idx - 1] !== ''))
    .join('\n')
    .trim();
}

export function foldHeadTail(text, maxChars = 2400) {
  if (!text || text.length <= maxChars) return text;
  const headLen = Math.floor(maxChars * 0.45);
  const tailLen = Math.floor(maxChars * 0.45);
  const omitted = text.length - headLen - tailLen;
  return `${text.slice(0, headLen)}\n... [folded ${omitted} chars] ...\n${text.slice(text.length - tailLen)}`;
}

function trimTotalBytes(text, maxBytes) {
  const buf = Buffer.from(text, 'utf8');
  if (buf.length <= maxBytes) return text;
  const suffix = '\n... [output capped to inline budget]';
  const cut = Math.max(0, maxBytes - Buffer.byteLength(suffix, 'utf8'));
  return buf.subarray(0, cut).toString('utf8').replace(/\uFFFD+$/, '') + suffix;
}

const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'coverage',
  'reports',
  'playwright-report',
  'test-results',
  'qa-agent-kit',
  '.agents',
  'scenarios',
  'docs',
]);

const CODE_FORBIDDEN_RULES = [
  {
    name: 'fixed-sleep',
    re: /\bwaitForTimeout\s*\(|\btime\.sleep\s*\(|\bThread\.sleep\s*\(|\bcy\.wait\s*\(\s*\d+|\bnew\s+Promise\s*\([^)]*setTimeout/,
  },
  { name: 'force-interaction', re: /\bforce\s*:\s*true\b/ },
  { name: 'debug-or-only-leftover', re: /\.(?:only|pause)\s*\(/ },
  { name: 'untracked-skip', re: /\b(?:test|it|describe)\.(?:skip|fixme)\s*\(|\b(?:xit|xdescribe)\s*\(/ },
  {
    name: 'empty-catch',
    re: /\bcatch\s*(?:\([^)]*\))?\s*\{\s*\}|\.catch\s*\(\s*\(\s*\)\s*=>\s*\{\s*\}\s*\)/,
  },
];

const FEATURE_FORBIDDEN_RULES = [
  { name: 'debug-or-only-leftover', re: /^\s*@only\b/i },
  { name: 'untracked-skip', re: /^\s*@(?:ignore|skip|wip|todo)\b/i },
];

export function isTargetTestFile(relPath) {
  const norm = relPath.replace(/\\/g, '/');
  const base = path.posix.basename(norm);
  if (!/\.(?:[cm]?[jt]sx?|py|java|kt|cs|go|rb|feature)$/i.test(base)) return false;
  return (
    /(?:^|\/)(?:tests?|e2e|playwright|bdd|cypress|pages|fixtures|steps|support|features)\//i.test(norm) ||
    /\.(?:spec|test)\.[^.]+$/i.test(base) ||
    /^test_.*\.py$/i.test(base) ||
    /_test\.(?:py|go)$/i.test(base) ||
    /Test\.(?:java|kt|cs)$/i.test(base)
  );
}

function walkTestFiles(rootDir) {
  const files = [];
  function walk(dir) {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) walk(path.join(dir, entry.name));
      } else if (entry.isFile()) {
        const full = path.join(dir, entry.name);
        const rel = path.relative(rootDir, full).replace(/\\/g, '/');
        if (isTargetTestFile(rel)) files.push({ full, rel });
      }
    }
  }
  walk(rootDir);
  return files;
}

const REGEX_PREFIX_WORDS = new Set([
  'return',
  'case',
  'throw',
  'in',
  'of',
  'typeof',
  'void',
  'delete',
  'await',
  'yield',
  'new',
  'else',
  'do',
]);
const REGEX_AFTER_PAREN_WORDS = new Set(['if', 'for', 'while', 'with']);
const CONTROL_PARENS = new Set(['if', 'for', 'while', 'with', 'switch', 'catch']);
const NON_PARAM_PARENS = new Set(['if', 'for', 'while', 'with', 'switch']);
const ASSIGN_OPS = new Set([
  '=',
  '&&=',
  '||=',
  '??=',
  '+=',
  '-=',
  '*=',
  '/=',
  '%=',
  '**=',
  '<<=',
  '>>=',
  '>>>=',
  '&=',
  '|=',
  '^=',
]);
const EXPR_CONT_PREV_PUNCT = new Set([
  '&&',
  '||',
  '??',
  '?',
  ':',
  '+',
  '-',
  '*',
  '/',
  '%',
  '**',
  '=',
  '+=',
  '-=',
  '*=',
  '/=',
  '%=',
  '**=',
  '&&=',
  '||=',
  '??=',
  '<<=',
  '>>=',
  '>>>=',
  '&=',
  '|=',
  '^=',
  '==',
  '===',
  '!=',
  '!==',
  '<',
  '<=',
  '>',
  '>=',
  '&',
  '|',
  '^',
  '<<',
  '>>',
  '>>>',
  ',',
  '.',
  '?.',
  '!',
  '~',
  '=>',
]);
const EXPR_CONT_PREV_WORDS = new Set([
  'await',
  'typeof',
  'void',
  'delete',
  'new',
  'in',
  'instanceof',
  'as',
  'satisfies',
]);
const EXPR_CONT_NEXT_PUNCT = new Set([
  '.',
  '?.',
  '&&',
  '||',
  '??',
  '?',
  ':',
  '==',
  '===',
  '!=',
  '!==',
  '<',
  '<=',
  '>',
  '>=',
  '*',
  '/',
  '%',
  '**',
  '&',
  '|',
  '^',
  '<<',
  '>>',
  '>>>',
]);
const EXPR_CONT_NEXT_WORDS = new Set(['in', 'instanceof', 'as', 'satisfies']);
const TYPE_PREFIX_WORDS = new Set([
  'readonly',
  'keyof',
  'typeof',
  'unique',
  'infer',
  'asserts',
  'new',
  'abstract',
  'const',
]);
const FN_EXPR_PREV_PUNCT = new Set([
  '=',
  '(',
  '[',
  ',',
  ':',
  '?',
  '!',
  '+',
  '-',
  '~',
  '&',
  '|',
  '&&',
  '||',
  '??',
  '=>',
]);
const FN_EXPR_PREV_WORDS = new Set(['return', 'throw', 'yield', 'await', 'void', 'typeof']);
const MULTI_PUNCT = [
  '>>>=',
  '===',
  '!==',
  '>>>',
  '&&=',
  '||=',
  '??=',
  '**=',
  '<<=',
  '>>=',
  '...',
  '=>',
  '&&',
  '||',
  '??',
  '?.',
  '==',
  '!=',
  '<=',
  '>=',
  '++',
  '--',
  '**',
  '<<',
  '>>',
  '+=',
  '-=',
  '*=',
  '/=',
  '%=',
  '&=',
  '|=',
  '^=',
];
const OPEN_TO_CLOSE = { '(': ')', '[': ']', '{': '}' };
const CLOSE_TO_OPEN = { ')': '(', ']': '[', '}': '{' };

function isRegexStartToken(tokens, openForClose) {
  if (tokens.length === 0) return true;
  const prevIdx = tokens.length - 1;
  const prev = tokens[prevIdx];
  if (prev.type === 'punct') {
    if (prev.value === ')') {
      const openIdx = openForClose.get(prevIdx);
      if (openIdx !== undefined && openIdx > 0) {
        const before = tokens[openIdx - 1];
        if (before.type === 'word' && REGEX_AFTER_PAREN_WORDS.has(before.value)) return true;
      }
      return false;
    }
    if (prev.value === ']' || prev.value === '++' || prev.value === '--') return false;
    return true;
  }
  if (prev.type === 'word') return REGEX_PREFIX_WORDS.has(prev.value);
  return false;
}

/**
 * Single-pass UTF-16 lexer producing tokens with exact source offsets,
 * newline boundaries, and pre-paired delimiter maps (`()`, `[]`, `{}`).
 */
function lexCode(sourceText) {
  const tokens = [];
  const matchDelim = new Map();
  const openForClose = new Map();
  const delimStack = [];
  const len = sourceText.length;
  let i = 0;
  let sawNewline = false;

  const pushTok = (tok) => {
    const idx = tokens.length;
    tokens.push(tok);
    sawNewline = false;
    if (tok.type === 'punct') {
      if (OPEN_TO_CLOSE[tok.value]) {
        delimStack.push({ idx, ch: tok.value });
      } else if (CLOSE_TO_OPEN[tok.value]) {
        const expected = CLOSE_TO_OPEN[tok.value];
        for (let s = delimStack.length - 1; s >= 0; s--) {
          if (delimStack[s].ch === expected) {
            const openIdx = delimStack[s].idx;
            delimStack.length = s;
            matchDelim.set(openIdx, idx);
            openForClose.set(idx, openIdx);
            break;
          }
        }
      }
    }
  };

  while (i < len) {
    const ch = sourceText[i];
    const next = sourceText[i + 1];

    // Whitespace
    if (ch === ' ' || ch === '\t' || ch === '\f' || ch === '\v' || ch === '\uFEFF') {
      i++;
      continue;
    }
    if (ch === '\n' || ch === '\r') {
      sawNewline = true;
      i++;
      continue;
    }

    // Line comment
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < len && sourceText[i] !== '\n' && sourceText[i] !== '\r') i++;
      continue;
    }

    // Block comment
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < len) {
        if (sourceText[i] === '*' && sourceText[i + 1] === '/') {
          i += 2;
          break;
        }
        if (sourceText[i] === '\n' || sourceText[i] === '\r') sawNewline = true;
        i++;
      }
      continue;
    }

    // Regex literal
    if (ch === '/' && isRegexStartToken(tokens, openForClose)) {
      const start = i;
      i++;
      let inClass = false;
      let escaped = false;
      while (i < len && sourceText[i] !== '\n' && sourceText[i] !== '\r') {
        const c = sourceText[i];
        if (escaped) {
          escaped = false;
        } else if (c === '\\') {
          escaped = true;
        } else if (c === '[') {
          inClass = true;
        } else if (c === ']') {
          inClass = false;
        } else if (c === '/' && !inClass) {
          i++;
          break;
        }
        i++;
      }
      while (i < len && /[a-zA-Z]/.test(sourceText[i])) i++;
      pushTok({ type: 'regex', value: '/', start, end: i, nl: sawNewline });
      continue;
    }

    // String / template literal
    if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch;
      const start = i;
      const nl = sawNewline;
      i++;
      let escaped = false;
      let hasEscape = false;
      while (i < len) {
        const c = sourceText[i];
        if (escaped) {
          escaped = false;
        } else if (c === '\\') {
          escaped = true;
          hasEscape = true;
        } else if (c === quote) {
          i++;
          break;
        } else if (quote !== '`' && (c === '\n' || c === '\r')) {
          break;
        }
        i++;
      }
      const hasClose = i > start + 1 && sourceText[i - 1] === quote;
      const rawValue = quote !== '`' && hasClose ? sourceText.slice(start + 1, i - 1) : '';
      pushTok({
        type: quote === '`' ? 'template' : 'string',
        quote,
        value: rawValue,
        hasEscape,
        start,
        end: i,
        nl,
      });
      continue;
    }

    // Identifier / keyword
    if (/[A-Za-z_$]/.test(ch)) {
      const start = i;
      i++;
      while (i < len && /[\w$]/.test(sourceText[i])) i++;
      pushTok({ type: 'word', value: sourceText.slice(start, i), start, end: i, nl: sawNewline });
      continue;
    }

    // Number literal
    if (/[0-9]/.test(ch)) {
      const start = i;
      i++;
      while (i < len && /[0-9a-zA-Z._]/.test(sourceText[i])) i++;
      pushTok({ type: 'number', value: sourceText.slice(start, i), start, end: i, nl: sawNewline });
      continue;
    }

    // Punctuation (multi-char longest match first)
    const start = i;
    let matched = '';
    for (const op of MULTI_PUNCT) {
      if (sourceText.startsWith(op, i)) {
        matched = op;
        break;
      }
    }
    if (matched) {
      i += matched.length;
      pushTok({ type: 'punct', value: matched, start, end: i, nl: sawNewline });
    } else {
      i++;
      pushTok({ type: 'punct', value: ch, start, end: i, nl: sawNewline });
    }
  }

  return { tokens, matchDelim, openForClose };
}

function isMemberPropAccess(tokens, idx) {
  if (idx <= 0) return false;
  const prev = tokens[idx - 1];
  return prev.type === 'punct' && (prev.value === '.' || prev.value === '?.');
}

function exprContinuesAcrossNewline(prevTok, nextTok) {
  if (!prevTok || !nextTok) return false;
  if (prevTok.type === 'punct' && EXPR_CONT_PREV_PUNCT.has(prevTok.value)) return true;
  if (prevTok.type === 'word' && EXPR_CONT_PREV_WORDS.has(prevTok.value)) return true;
  if (nextTok.type === 'punct' && EXPR_CONT_NEXT_PUNCT.has(nextTok.value)) return true;
  if (nextTok.type === 'word' && EXPR_CONT_NEXT_WORDS.has(nextTok.value)) return true;
  return false;
}

function splitTopLevelTokenRanges(tokens, rangeStart, rangeEnd, sep, matchDelim) {
  const parts = [];
  let segStart = rangeStart;
  let k = rangeStart;
  let angleDepth = 0;
  while (k < rangeEnd) {
    const t = tokens[k];
    if (t.type === 'punct' && OPEN_TO_CLOSE[t.value]) {
      const close = matchDelim.get(k);
      if (close !== undefined && close < rangeEnd) {
        k = close + 1;
        continue;
      }
    }
    if (t.type === 'punct' && t.value === '<') angleDepth++;
    else if (t.type === 'punct' && t.value === '>' && angleDepth > 0) angleDepth--;
    else if (t.type === 'punct' && t.value === sep && angleDepth === 0) {
      parts.push([segStart, k]);
      segStart = k + 1;
    }
    k++;
  }
  parts.push([segStart, rangeEnd]);
  return parts;
}

function findTopLevelToken(tokens, rangeStart, rangeEnd, targetPunct, matchDelim) {
  let k = rangeStart;
  let angleDepth = 0;
  while (k < rangeEnd) {
    const t = tokens[k];
    if (t.type === 'punct' && OPEN_TO_CLOSE[t.value]) {
      const close = matchDelim.get(k);
      if (close !== undefined && close < rangeEnd) {
        k = close + 1;
        continue;
      }
    }
    if (t.type === 'punct' && t.value === '<') angleDepth++;
    else if (t.type === 'punct' && t.value === '>' && angleDepth > 0) angleDepth--;
    else if (t.type === 'punct' && t.value === targetPunct && angleDepth === 0) {
      return k;
    }
    k++;
  }
  return -1;
}

function skipAngleGroup(tokens, openIdx, matchDelim) {
  let depth = 0;
  let k = openIdx;
  while (k < tokens.length) {
    const t = tokens[k];
    if (t.type === 'punct') {
      if (OPEN_TO_CLOSE[t.value]) {
        const close = matchDelim.get(k);
        if (close === undefined) return -1;
        k = close + 1;
        continue;
      }
      if (t.value === ';') return -1;
      if (t.value === '<') {
        depth++;
      } else if (t.value === '>') {
        depth--;
        if (depth <= 0) return k + 1;
      } else if (t.value === '>>') {
        depth -= 2;
        if (depth <= 0) return k + 1;
      } else if (t.value === '>>>') {
        depth -= 3;
        if (depth <= 0) return k + 1;
      }
    }
    k++;
  }
  return -1;
}

/**
 * Given `colonIdx` immediately after a parameter list `)`, skips a TypeScript return type
 * (including object types `{done:boolean}`, aliases, generics, unions, tuples, function types)
 * and returns the token index of the following `{` (function body) or `=>` (arrow), or `-1`.
 */
function skipReturnType(tokens, colonIdx, matchDelim) {
  let k = colonIdx + 1;
  let expectingType = true;
  let steps = 0;
  const MAX_STEPS = 512;

  while (k < tokens.length && steps++ < MAX_STEPS) {
    const t = tokens[k];
    if (t.type === 'punct' && (t.value === ';' || t.value === ',')) return -1;

    if (expectingType) {
      if (t.type === 'word' && TYPE_PREFIX_WORDS.has(t.value)) {
        k++;
        continue;
      }
      if (t.type === 'punct' && (t.value === '-' || t.value === '+' || t.value === '|' || t.value === '&' || t.value === '...')) {
        k++;
        continue;
      }
      if (t.type === 'punct' && OPEN_TO_CLOSE[t.value]) {
        const close = matchDelim.get(k);
        if (close === undefined) return -1;
        const wasParen = t.value === '(';
        k = close + 1;
        if (wasParen && tokens[k]?.type === 'punct' && tokens[k].value === '=>') {
          // Function type `(x: T) => Ret`
          k++;
          expectingType = true;
        } else {
          expectingType = false;
        }
        continue;
      }
      if (t.type === 'punct' && t.value === '<') {
        const afterAngle = skipAngleGroup(tokens, k, matchDelim);
        if (afterAngle < 0) return -1;
        k = afterAngle;
        continue;
      }
      if (t.type === 'word' || t.type === 'string' || t.type === 'number' || t.type === 'template') {
        k++;
        expectingType = false;
        continue;
      }
      return -1;
    } else {
      // We just finished a complete type atom.
      if (t.type === 'punct' && (t.value === '{' || t.value === '=>')) return k;
      if (t.type === 'punct' && t.value === '<') {
        const afterAngle = skipAngleGroup(tokens, k, matchDelim);
        if (afterAngle < 0) return -1;
        k = afterAngle;
        continue;
      }
      if (t.type === 'punct' && t.value === '[') {
        const close = matchDelim.get(k);
        if (close === undefined) return -1;
        k = close + 1;
        continue;
      }
      if (t.type === 'punct' && t.value === '.') {
        if (tokens[k + 1]?.type === 'word') {
          k += 2;
          continue;
        }
        return -1;
      }
      if (
        (t.type === 'punct' && (t.value === '|' || t.value === '&' || t.value === '?' || t.value === ':')) ||
        (t.type === 'word' && (t.value === 'extends' || t.value === 'is'))
      ) {
        k++;
        expectingType = true;
        continue;
      }
      return -1;
    }
  }
  return -1;
}

function extractBindingIdentifiersFromTokens(tokens, rangeStart, rangeEnd, matchDelim) {
  const ids = new Set();
  const MAX_DEPTH = 64;

  const visit = (a, b, depth = 0) => {
    if (depth > MAX_DEPTH || a >= b) return;
    let start = a;
    let end = b;
    if (tokens[start].type === 'punct' && tokens[start].value === '...') start++;
    if (start >= end) return;

    // Strip top-level default initializer `= <expr>` (handles nested calls like `rm = makeClick()`).
    const eqIdx = findTopLevelToken(tokens, start, end, '=', matchDelim);
    if (eqIdx >= 0) end = eqIdx;
    if (start >= end) return;

    const first = tokens[start];
    if (first.type === 'punct' && first.value === '{') {
      const close = matchDelim.get(start);
      if (close === undefined || close >= end) return;
      for (const [pa, pb] of splitTopLevelTokenRanges(tokens, start + 1, close, ',', matchDelim)) {
        if (pa >= pb) continue;
        if (tokens[pa].type === 'punct' && tokens[pa].value === '...') {
          if (pb - (pa + 1) < b - a) visit(pa + 1, pb, depth + 1);
          continue;
        }
        const propEq = findTopLevelToken(tokens, pa, pb, '=', matchDelim);
        const propEnd = propEq >= 0 ? propEq : pb;
        const colonIdx = findTopLevelToken(tokens, pa, propEnd, ':', matchDelim);
        const nextA = colonIdx >= 0 ? colonIdx + 1 : pa;
        const nextB = propEnd;
        if (nextA < nextB && nextB - nextA < b - a) {
          visit(nextA, nextB, depth + 1);
        }
      }
      return;
    }

    if (first.type === 'punct' && first.value === '[') {
      const close = matchDelim.get(start);
      if (close === undefined || close >= end) return;
      for (const [ea, eb] of splitTopLevelTokenRanges(tokens, start + 1, close, ',', matchDelim)) {
        if (ea < eb && eb - ea < b - a) visit(ea, eb, depth + 1);
      }
      return;
    }

    // Simple identifier binding (trailing `?` or `: Type` is ignored).
    if (first.type === 'word') {
      ids.add(first.value);
    }
  };

  for (const [partStart, partEnd] of splitTopLevelTokenRanges(tokens, rangeStart, rangeEnd, ',', matchDelim)) {
    visit(partStart, partEnd, 0);
  }
  return ids;
}

/**
 * Returns the token index immediately after one complete JS statement starting at `startIdx`,
 * handling blocks, nested `if`/`else`, `for`/`while`/`with`/`do`/`try`/`switch`, labels,
 * and continuation expressions across newlines (e.g. `await\nrm(...)`, `ready &&\nrm(...)`).
 */
function findStatementEnd(tokens, startIdx, matchDelim, depth = 0) {
  if (startIdx >= tokens.length || depth > 64) return Math.min(startIdx, tokens.length);
  const t = tokens[startIdx];

  if (t.type === 'punct' && t.value === '{') {
    const close = matchDelim.get(startIdx);
    return close !== undefined ? close + 1 : tokens.length;
  }
  if (t.type === 'punct' && t.value === ';') {
    return startIdx + 1;
  }
  if (t.type === 'word' && t.value === 'if') {
    if (tokens[startIdx + 1]?.value === '(') {
      const closeParen = matchDelim.get(startIdx + 1);
      if (closeParen !== undefined) {
        let end = findStatementEnd(tokens, closeParen + 1, matchDelim, depth + 1);
        if (tokens[end]?.type === 'word' && tokens[end].value === 'else') {
          end = findStatementEnd(tokens, end + 1, matchDelim, depth + 1);
        }
        return end;
      }
    }
  }
  if (t.type === 'word' && (t.value === 'for' || t.value === 'while' || t.value === 'with')) {
    let parenIdx = startIdx + 1;
    if (t.value === 'for' && tokens[parenIdx]?.type === 'word' && tokens[parenIdx].value === 'await') {
      parenIdx++;
    }
    if (tokens[parenIdx]?.value === '(') {
      const closeParen = matchDelim.get(parenIdx);
      if (closeParen !== undefined) {
        return findStatementEnd(tokens, closeParen + 1, matchDelim, depth + 1);
      }
    }
  }
  if (t.type === 'word' && t.value === 'do') {
    let end = findStatementEnd(tokens, startIdx + 1, matchDelim, depth + 1);
    if (tokens[end]?.type === 'word' && tokens[end].value === 'while' && tokens[end + 1]?.value === '(') {
      const closeParen = matchDelim.get(end + 1);
      if (closeParen !== undefined) {
        end = closeParen + 1;
        if (tokens[end]?.value === ';') end++;
      }
    }
    return end;
  }
  if (t.type === 'word' && t.value === 'try') {
    let end = findStatementEnd(tokens, startIdx + 1, matchDelim, depth + 1);
    if (tokens[end]?.type === 'word' && tokens[end].value === 'catch') {
      end++;
      if (tokens[end]?.value === '(') {
        const closeParen = matchDelim.get(end);
        if (closeParen !== undefined) end = closeParen + 1;
      }
      end = findStatementEnd(tokens, end, matchDelim, depth + 1);
    }
    if (tokens[end]?.type === 'word' && tokens[end].value === 'finally') {
      end = findStatementEnd(tokens, end + 1, matchDelim, depth + 1);
    }
    return end;
  }
  if (t.type === 'word' && t.value === 'switch' && tokens[startIdx + 1]?.value === '(') {
    const closeParen = matchDelim.get(startIdx + 1);
    if (closeParen !== undefined) {
      return findStatementEnd(tokens, closeParen + 1, matchDelim, depth + 1);
    }
  }
  if (t.type === 'word' && tokens[startIdx + 1]?.type === 'punct' && tokens[startIdx + 1].value === ':') {
    return findStatementEnd(tokens, startIdx + 2, matchDelim, depth + 1);
  }

  // Simple / expression statement
  let k = startIdx;
  while (k < tokens.length) {
    const cur = tokens[k];
    if (k > startIdx && cur.nl && !exprContinuesAcrossNewline(tokens[k - 1], cur)) {
      return k;
    }
    if (cur.type === 'punct') {
      if (cur.value === ';') return k + 1;
      if (CLOSE_TO_OPEN[cur.value]) return k;
      if (OPEN_TO_CLOSE[cur.value]) {
        const close = matchDelim.get(k);
        if (close !== undefined) {
          k = close + 1;
          continue;
        }
      }
    }
    k++;
  }
  return tokens.length;
}

function findArrowBodyEndOffset(tokens, bodyStartIdx, matchDelim, sourceLen) {
  if (bodyStartIdx >= tokens.length) return sourceLen;
  if (tokens[bodyStartIdx].type === 'punct' && tokens[bodyStartIdx].value === '{') {
    const close = matchDelim.get(bodyStartIdx);
    return close !== undefined ? tokens[close].end : sourceLen;
  }

  let k = bodyStartIdx;
  while (k < tokens.length) {
    const cur = tokens[k];
    if (k > bodyStartIdx && cur.nl && !exprContinuesAcrossNewline(tokens[k - 1], cur)) {
      return tokens[k - 1].end;
    }
    if (cur.type === 'punct') {
      if (cur.value === ';' || cur.value === ',' || CLOSE_TO_OPEN[cur.value]) {
        return k > bodyStartIdx ? tokens[k - 1].end : cur.start;
      }
      if (OPEN_TO_CLOSE[cur.value]) {
        const close = matchDelim.get(k);
        if (close !== undefined) {
          k = close + 1;
          continue;
        }
      }
    }
    k++;
  }
  return tokens.length > 0 ? tokens[tokens.length - 1].end : sourceLen;
}

/**
 * Parses an ESM `import` declaration starting at `importIdx`.
 * Returns `null` for dynamic `import(...)`, `import.meta`, side-effect imports, or TS `import type`.
 */
function parseImportStatement(tokens, importIdx, matchDelim) {
  if (isMemberPropAccess(tokens, importIdx)) return null;
  let k = importIdx + 1;
  if (k >= tokens.length) return null;
  if (tokens[k].type === 'punct' && (tokens[k].value === '(' || tokens[k].value === '.')) return null;
  if (tokens[k].type === 'string') return null; // side-effect import
  // Skip TypeScript `import type ...` (type-only, no runtime binding)
  if (
    tokens[k].type === 'word' &&
    tokens[k].value === 'type' &&
    tokens[k + 1] &&
    !(tokens[k + 1].type === 'word' && tokens[k + 1].value === 'from') &&
    !(tokens[k + 1].type === 'punct' && tokens[k + 1].value === ',')
  ) {
    return null;
  }

  let defaultBinding = null;
  let nsBinding = null;
  const namedBindings = [];

  if (tokens[k]?.type === 'word' && tokens[k].value !== 'from') {
    defaultBinding = tokens[k].value;
    k++;
    if (tokens[k]?.type === 'punct' && tokens[k].value === ',') k++;
  }
  if (tokens[k]?.type === 'punct' && tokens[k].value === '*') {
    if (tokens[k + 1]?.type === 'word' && tokens[k + 1].value === 'as' && tokens[k + 2]?.type === 'word') {
      nsBinding = tokens[k + 2].value;
      k += 3;
    } else {
      return null;
    }
  } else if (tokens[k]?.type === 'punct' && tokens[k].value === '{') {
    const closeBrace = matchDelim.get(k);
    if (closeBrace === undefined) return null;
    for (const [sa, sb] of splitTopLevelTokenRanges(tokens, k + 1, closeBrace, ',', matchDelim)) {
      if (sa >= sb) continue;
      let p = sa;
      // Skip inline TypeScript `import { type Foo, bar } from ...`
      if (tokens[p].type === 'word' && tokens[p].value === 'type' && p + 1 < sb && tokens[p + 1].value !== 'as') {
        continue;
      }
      if (tokens[p].type !== 'word') continue;
      const imported = tokens[p].value;
      let local = imported;
      if (p + 2 < sb && tokens[p + 1].type === 'word' && tokens[p + 1].value === 'as' && tokens[p + 2].type === 'word') {
        local = tokens[p + 2].value;
      }
      namedBindings.push({ imported, local });
    }
    k = closeBrace + 1;
  }

  if (tokens[k]?.type !== 'word' || tokens[k].value !== 'from' || tokens[k + 1]?.type !== 'string') {
    return null;
  }
  return {
    spec: tokens[k + 1].value,
    defaultBinding,
    nsBinding,
    namedBindings,
    endIdx: k + 2,
  };
}

/**
 * Parses a `const|let|var` declaration starting at `kwIdx` into comma-separated declarators
 * `{ dStart, dEnd, bindingStart, bindingEnd, initStart, initEnd }`.
 */
function parseVarDeclaration(tokens, kwIdx, matchDelim) {
  let k = kwIdx + 1;
  while (k < tokens.length) {
    const cur = tokens[k];
    if (k > kwIdx + 1 && cur.nl && !exprContinuesAcrossNewline(tokens[k - 1], cur)) {
      const prevVal = tokens[k - 1].value;
      if (prevVal !== ',' && prevVal !== '=') break;
    }
    if (cur.type === 'punct') {
      if (cur.value === ';' || CLOSE_TO_OPEN[cur.value]) break;
      if (OPEN_TO_CLOSE[cur.value]) {
        const close = matchDelim.get(k);
        if (close !== undefined) {
          k = close + 1;
          continue;
        }
      }
    }
    if (cur.type === 'word' && (cur.value === 'in' || cur.value === 'of')) break;
    k++;
  }

  const declarators = [];
  for (const [dStart, dEnd] of splitTopLevelTokenRanges(tokens, kwIdx + 1, k, ',', matchDelim)) {
    if (dStart >= dEnd) continue;
    const eqIdx = findTopLevelToken(tokens, dStart, dEnd, '=', matchDelim);
    declarators.push({
      dStart,
      dEnd,
      bindingStart: dStart,
      bindingEnd: eqIdx >= 0 ? eqIdx : dEnd,
      initStart: eqIdx >= 0 ? eqIdx + 1 : -1,
      initEnd: eqIdx >= 0 ? dEnd : -1,
    });
  }
  return { kind: tokens[kwIdx].value, kwIdx, stmtEnd: k, declarators };
}

function getEnclosingOpenBraces(tokens, tokIdx, matchDelim) {
  const stack = [];
  for (let i = 0; i < tokIdx; i++) {
    const t = tokens[i];
    if (t.type === 'punct' && t.value === '{') {
      const close = matchDelim.get(i);
      if (close === undefined || close > tokIdx) stack.push(i);
    }
  }
  return stack;
}

function findEnclosingBlockBounds(tokens, tokIdx, matchDelim, sourceLen) {
  const stack = getEnclosingOpenBraces(tokens, tokIdx, matchDelim);
  if (stack.length === 0) return [0, sourceLen];
  const open = stack[stack.length - 1];
  const close = matchDelim.get(open);
  return [tokens[open].start, close !== undefined ? tokens[close].end : sourceLen];
}

function findEnclosingFunctionBounds(tokens, tokIdx, matchDelim, functionBodyBraces, sourceLen) {
  const stack = getEnclosingOpenBraces(tokens, tokIdx, matchDelim);
  for (let i = stack.length - 1; i >= 0; i--) {
    if (functionBodyBraces.has(stack[i])) {
      const open = stack[i];
      const close = matchDelim.get(open);
      return [tokens[open].start, close !== undefined ? tokens[close].end : sourceLen];
    }
  }
  return [0, sourceLen];
}

function findEnclosingForHeaderBounds(tokens, tokIdx, matchDelim, sourceLen) {
  let openParen = -1;
  for (let i = 0; i < tokIdx; i++) {
    if (tokens[i].type === 'punct' && tokens[i].value === '(') {
      const close = matchDelim.get(i);
      if (close !== undefined && close > tokIdx) openParen = i;
    }
  }
  if (openParen < 0) return null;

  let kwIdx = openParen - 1;
  if (kwIdx >= 0 && tokens[kwIdx].type === 'word' && tokens[kwIdx].value === 'await') kwIdx--;
  if (kwIdx < 0 || tokens[kwIdx].type !== 'word' || tokens[kwIdx].value !== 'for') return null;

  const closeParen = matchDelim.get(openParen);
  if (closeParen === undefined) return null;
  const stmtEndTok = findStatementEnd(tokens, closeParen + 1, matchDelim);
  const endOffset = stmtEndTok > 0 && stmtEndTok <= tokens.length ? tokens[stmtEndTok - 1].end : sourceLen;
  return [tokens[openParen].start, endOffset];
}

function isFunctionExpressionTok(tokens, fnIdx) {
  let prev = fnIdx - 1;
  if (prev >= 0 && tokens[prev].type === 'word' && tokens[prev].value === 'async') prev--;
  if (prev < 0) return false;
  const pt = tokens[prev];
  if (pt.type === 'punct' && FN_EXPR_PREV_PUNCT.has(pt.value)) return true;
  if (pt.type === 'word' && FN_EXPR_PREV_WORDS.has(pt.value)) return true;
  return false;
}

/**
 * Shared pass discovering all function/arrow/method/catch parameter lists and body braces,
 * respecting balanced TypeScript return type annotations (including `{done:boolean}`).
 */
function analyzeFunctionScopes(tokens, matchDelim, sourceLen) {
  const functionBodyBraces = new Set();
  const paramScopes = []; // Array<{ ids: Set<string>, start: number, end: number }>

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];

    // 1. Parenthesized parameter lists: `(params)[: ReturnType] { ... }` or `(params)[: ReturnType] => ...`
    if (t.type === 'punct' && t.value === '(') {
      const closeParen = matchDelim.get(i);
      if (closeParen === undefined) continue;

      let targetIdx = closeParen + 1;
      if (tokens[targetIdx]?.type === 'punct' && tokens[targetIdx].value === ':') {
        targetIdx = skipReturnType(tokens, targetIdx, matchDelim);
        if (targetIdx < 0) continue;
      }

      const target = tokens[targetIdx];
      if (!target || target.type !== 'punct') continue;

      if (target.value === '{') {
        const before = i > 0 ? tokens[i - 1] : null;
        const beforeWord = before?.type === 'word' ? before.value : '';
        if (NON_PARAM_PARENS.has(beforeWord)) continue;
        if (!CONTROL_PARENS.has(beforeWord)) {
          functionBodyBraces.add(targetIdx);
        }
        const closeBrace = matchDelim.get(targetIdx);
        const endOffset = closeBrace !== undefined ? tokens[closeBrace].end : sourceLen;
        const ids = extractBindingIdentifiersFromTokens(tokens, i + 1, closeParen, matchDelim);
        if (ids.size > 0) paramScopes.push({ ids, start: t.start, end: endOffset });
      } else if (target.value === '=>') {
        const bodyStart = targetIdx + 1;
        if (tokens[bodyStart]?.type === 'punct' && tokens[bodyStart].value === '{') {
          functionBodyBraces.add(bodyStart);
        }
        const endOffset = findArrowBodyEndOffset(tokens, bodyStart, matchDelim, sourceLen);
        const ids = extractBindingIdentifiersFromTokens(tokens, i + 1, closeParen, matchDelim);
        if (ids.size > 0) paramScopes.push({ ids, start: t.start, end: endOffset });
      }
      continue;
    }

    // 2. Single-parameter arrow without parens: `rm => ...`
    if (t.type === 'word' && !isMemberPropAccess(tokens, i) && tokens[i + 1]?.type === 'punct' && tokens[i + 1].value === '=>') {
      const bodyStart = i + 2;
      if (tokens[bodyStart]?.type === 'punct' && tokens[bodyStart].value === '{') {
        functionBodyBraces.add(bodyStart);
      }
      const endOffset = findArrowBodyEndOffset(tokens, bodyStart, matchDelim, sourceLen);
      paramScopes.push({ ids: new Set([t.value]), start: t.start, end: endOffset });
    }
  }

  return { functionBodyBraces, paramScopes };
}

function collectShadowedRanges(
  tokens,
  matchDelim,
  sourceLen,
  functionBodyBraces,
  paramScopes,
  trackedNames,
  requireDeclaratorStarts,
  { includeNodeFsImports = false } = {},
) {
  const ranges = new Map();
  const varDeclBindingTokIndices = new Set();
  const addRange = (name, start, end) => {
    if (!trackedNames.has(name)) return;
    if (!ranges.has(name)) ranges.set(name, []);
    ranges.get(name).push([start, end]);
  };
  const fsModRe = /^(?:node:)?fs(?:\/promises)?$/;

  // 1. ESM imports binding a tracked name (e.g. `import require from './ui.mjs'`, `import { load as require } from './ui.mjs'`)
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i].type === 'word' && tokens[i].value === 'import') {
      const imp = parseImportStatement(tokens, i, matchDelim);
      if (!imp) continue;
      if (!includeNodeFsImports && fsModRe.test(imp.spec)) continue;
      if (imp.defaultBinding) addRange(imp.defaultBinding, 0, sourceLen);
      if (imp.nsBinding) addRange(imp.nsBinding, 0, sourceLen);
      for (const { local } of imp.namedBindings) addRange(local, 0, sourceLen);
    }
  }

  // 2. Variable declarations (`const|let` block/for-loop scoped; `var` function-scoped & hoisted)
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type === 'word' && (t.value === 'const' || t.value === 'let' || t.value === 'var') && !isMemberPropAccess(tokens, i)) {
      const decl = parseVarDeclaration(tokens, i, matchDelim);
      let bounds;
      if (decl.kind === 'var') {
        bounds = findEnclosingFunctionBounds(tokens, i, matchDelim, functionBodyBraces, sourceLen);
      } else {
        bounds =
          findEnclosingForHeaderBounds(tokens, i, matchDelim, sourceLen) ||
          findEnclosingBlockBounds(tokens, i, matchDelim, sourceLen);
      }
      const [start, end] = bounds;
      for (const d of decl.declarators) {
        for (let b = d.bindingStart; b < d.bindingEnd; b++) varDeclBindingTokIndices.add(b);
        if (requireDeclaratorStarts.has(d.dStart)) continue;
        for (const id of extractBindingIdentifiersFromTokens(tokens, d.bindingStart, d.bindingEnd, matchDelim)) {
          addRange(id, start, end);
        }
      }
    }
  }

  // 3. Function declarations (hoisted to enclosing function/module scope) & named function expressions
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type === 'word' && t.value === 'function' && !isMemberPropAccess(tokens, i)) {
      let nameIdx = i + 1;
      if (tokens[nameIdx]?.type === 'punct' && tokens[nameIdx].value === '*') nameIdx++;
      if (tokens[nameIdx]?.type !== 'word') continue;
      const fnName = tokens[nameIdx].value;
      if (isFunctionExpressionTok(tokens, i)) {
        let openParen = nameIdx + 1;
        if (tokens[openParen]?.value === '<') {
          openParen = skipAngleGroup(tokens, openParen, matchDelim);
        }
        if (openParen >= 0 && tokens[openParen]?.value === '(') {
          const closeParen = matchDelim.get(openParen);
          if (closeParen !== undefined) {
            let bodyIdx = closeParen + 1;
            if (tokens[bodyIdx]?.value === ':') bodyIdx = skipReturnType(tokens, bodyIdx, matchDelim);
            if (bodyIdx >= 0 && tokens[bodyIdx]?.value === '{') {
              const closeBrace = matchDelim.get(bodyIdx);
              addRange(fnName, tokens[bodyIdx].start, closeBrace !== undefined ? tokens[closeBrace].end : sourceLen);
            }
          }
        }
      } else {
        const [start, end] = findEnclosingFunctionBounds(tokens, i, matchDelim, functionBodyBraces, sourceLen);
        addRange(fnName, start, end);
      }
    }
  }

  // 4. Local class declarations (`class fs { ... }`)
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type === 'word' && t.value === 'class' && !isMemberPropAccess(tokens, i) && tokens[i + 1]?.type === 'word') {
      const [start, end] = findEnclosingBlockBounds(tokens, i, matchDelim, sourceLen);
      addRange(tokens[i + 1].value, start, end);
    }
  }

  // 5. Function / method / catch / arrow parameter lists
  for (const ps of paramScopes) {
    for (const id of ps.ids) addRange(id, ps.start, ps.end);
  }

  return { ranges, varDeclBindingTokIndices };
}

function readPropertyChain(tokens, baseIdx, matchDelim, limitEnd = tokens.length) {
  const chain = [];
  let k = baseIdx + 1;
  while (k < limitEnd) {
    const t = tokens[k];
    if (t.type === 'punct' && (t.value === '.' || t.value === '?.') && k + 1 < limitEnd && tokens[k + 1].type === 'word') {
      chain.push(tokens[k + 1].value);
      k += 2;
      continue;
    }
    if (t.type === 'punct' && t.value === '[') {
      const close = matchDelim.get(k);
      if (close === undefined || close >= limitEnd) break;
      if (close === k + 2 && tokens[k + 1].type === 'string' && !tokens[k + 1].hasEscape) {
        chain.push(tokens[k + 1].value);
      } else {
        chain.push(null); // dynamic / computed / escaped key such as `[key]` or `[keys[0]]`
      }
      k = close + 1;
      continue;
    }
    break;
  }
  return { chain, nextIdx: k };
}

function chainCanAffectRm(chain, isFspOnly) {
  if (chain.length === 0) return true;
  const first = chain[0];
  if (first === null || first === '__proto__' || first === 'prototype' || first === 'constructor') return true;
  if (isFspOnly) return first === 'rm';
  if (first === 'rm' || first === 'rmSync') return true;
  if (first === 'promises') {
    if (chain.length === 1) return true;
    const second = chain[1];
    return second === null || second === 'rm' || second === '__proto__' || second === 'prototype' || second === 'constructor';
  }
  return false;
}

function collectTaintedBindings(
  tokens,
  matchDelim,
  trackedNames,
  fsNamespaces,
  fsPromisesNamespaces,
  shadowedRanges,
  varDeclBindingTokIndices,
) {
  const tainted = new Set();
  const allNamespaces = new Set([...fsNamespaces, ...fsPromisesNamespaces]);

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];

    // 1. Property assignment chains on a tracked namespace: `fs.rm = ...`, `fs.promises[keys[0]] = ...`, etc.
    if (t.type === 'word' && allNamespaces.has(t.value) && !isMemberPropAccess(tokens, i)) {
      if (!isShadowedAt(shadowedRanges, t.value, t.start)) {
        const { chain, nextIdx } = readPropertyChain(tokens, i, matchDelim);
        if (chain.length > 0 && tokens[nextIdx]?.type === 'punct' && ASSIGN_OPS.has(tokens[nextIdx].value)) {
          const isFspOnly = fsPromisesNamespaces.has(t.value) && !fsNamespaces.has(t.value);
          if (chainCanAffectRm(chain, isFspOnly)) {
            tainted.add(t.value);
          }
        }
      }
    }

    // 2. Object/Reflect mutation helpers: `Object.assign(fs, ...)`, `Object.defineProperty(fs.promises, ...)`, `Reflect.set(fs['promises'], ...)`
    if (
      t.type === 'word' &&
      (t.value === 'Object' || t.value === 'Reflect') &&
      !isMemberPropAccess(tokens, i) &&
      tokens[i + 1]?.value === '.' &&
      tokens[i + 2]?.type === 'word' &&
      tokens[i + 3]?.value === '('
    ) {
      const method = tokens[i + 2].value;
      const isObjHelper =
        t.value === 'Object' &&
        (method === 'assign' || method === 'defineProperty' || method === 'defineProperties' || method === 'setPrototypeOf');
      const isReflectSet = t.value === 'Reflect' && method === 'set';
      if (isObjHelper || isReflectSet) {
        const closeParen = matchDelim.get(i + 3);
        if (closeParen !== undefined) {
          const args = splitTopLevelTokenRanges(tokens, i + 4, closeParen, ',', matchDelim);
          if (args.length >= 1) {
            const [a0Start, a0End] = args[0];
            if (
              a0Start < a0End &&
              tokens[a0Start].type === 'word' &&
              allNamespaces.has(tokens[a0Start].value) &&
              !isShadowedAt(shadowedRanges, tokens[a0Start].value, tokens[a0Start].start)
            ) {
              const nsName = tokens[a0Start].value;
              const { chain, nextIdx } = readPropertyChain(tokens, a0Start, matchDelim, a0End);
              if (nextIdx === a0End) {
                const isFspOnly = fsPromisesNamespaces.has(nsName) && !fsNamespaces.has(nsName);
                const fullChain = [...chain];
                if ((method === 'defineProperty' || isReflectSet) && args.length >= 2) {
                  const [a1Start, a1End] = args[1];
                  if (a1End === a1Start + 1 && tokens[a1Start].type === 'string' && !tokens[a1Start].hasEscape) {
                    fullChain.push(tokens[a1Start].value);
                  } else {
                    fullChain.push(null);
                  }
                } else {
                  fullChain.push(null);
                }
                if (chainCanAffectRm(fullChain, isFspOnly)) {
                  tainted.add(nsName);
                }
              }
            }
          }
        }
      }
    }

    // 3. Direct reassignment of a tracked binding outside declaration/shadowed positions: `rm = ...`, `fs = ...`
    if (
      t.type === 'word' &&
      trackedNames.has(t.value) &&
      !isMemberPropAccess(tokens, i) &&
      !varDeclBindingTokIndices.has(i) &&
      tokens[i + 1]?.type === 'punct' &&
      ASSIGN_OPS.has(tokens[i + 1].value) &&
      !isShadowedAt(shadowedRanges, t.value, t.start)
    ) {
      tainted.add(t.value);
    }

    // 4. Destructuring reassignment outside declarations: `({ rm } = ...)` or `[rm] = ...`
    if (t.type === 'punct' && (t.value === '{' || t.value === '[') && !varDeclBindingTokIndices.has(i)) {
      const close = matchDelim.get(i);
      if (close !== undefined && tokens[close + 1]?.type === 'punct' && tokens[close + 1].value === '=') {
        for (const id of extractBindingIdentifiersFromTokens(tokens, i, close + 1, matchDelim)) {
          if (trackedNames.has(id) && !isShadowedAt(shadowedRanges, id, t.start)) {
            tainted.add(id);
          }
        }
      }
    }
  }

  return tainted;
}

function collectNodeFsRmBindings(tokens, matchDelim, sourceLen, functionBodyBraces, requireShadowed, requireTainted) {
  const fsNamespaces = new Set();
  const fsPromisesNamespaces = new Set();
  const directRmFns = new Set();
  const requireDeclaratorStarts = new Set();
  const validRanges = new Map();
  const addValidRange = (name, start, end) => {
    if (!validRanges.has(name)) validRanges.set(name, []);
    validRanges.get(name).push([start, end]);
  };

  const fsModRe = /^(?:node:)?fs$/;
  const fsPromModRe = /^(?:node:)?fs\/promises$/;

  // 1. Static ESM imports
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i].type === 'word' && tokens[i].value === 'import') {
      const imp = parseImportStatement(tokens, i, matchDelim);
      if (!imp) continue;
      const isFs = fsModRe.test(imp.spec);
      const isFsp = fsPromModRe.test(imp.spec);
      if (!isFs && !isFsp) continue;

      if (isFs) {
        if (imp.defaultBinding) {
          fsNamespaces.add(imp.defaultBinding);
          addValidRange(imp.defaultBinding, 0, sourceLen);
        }
        if (imp.nsBinding) {
          fsNamespaces.add(imp.nsBinding);
          addValidRange(imp.nsBinding, 0, sourceLen);
        }
        for (const { imported, local } of imp.namedBindings) {
          if (imported === 'rm' || imported === 'rmSync') {
            directRmFns.add(local);
            addValidRange(local, 0, sourceLen);
          } else if (imported === 'promises') {
            fsPromisesNamespaces.add(local);
            addValidRange(local, 0, sourceLen);
          }
        }
      } else {
        if (imp.defaultBinding) {
          fsPromisesNamespaces.add(imp.defaultBinding);
          addValidRange(imp.defaultBinding, 0, sourceLen);
        }
        if (imp.nsBinding) {
          fsPromisesNamespaces.add(imp.nsBinding);
          addValidRange(imp.nsBinding, 0, sourceLen);
        }
        for (const { imported, local } of imp.namedBindings) {
          if (imported === 'rm') {
            directRmFns.add(local);
            addValidRange(local, 0, sourceLen);
          }
        }
      }
    }
  }

  // 2. Static CJS `const|let|var <binding> = require('node:fs' | 'node:fs/promises')[.promises|.rm|.rmSync]`
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type !== 'word' || (t.value !== 'const' && t.value !== 'let' && t.value !== 'var') || isMemberPropAccess(tokens, i)) {
      continue;
    }
    const decl = parseVarDeclaration(tokens, i, matchDelim);
    let scopeBounds = null;
    const getScope = () => {
      if (!scopeBounds) {
        scopeBounds =
          decl.kind === 'var'
            ? findEnclosingFunctionBounds(tokens, i, matchDelim, functionBodyBraces, sourceLen)
            : findEnclosingForHeaderBounds(tokens, i, matchDelim, sourceLen) ||
              findEnclosingBlockBounds(tokens, i, matchDelim, sourceLen);
      }
      return scopeBounds;
    };

    for (const d of decl.declarators) {
      if (d.initStart < 0 || d.initStart >= d.initEnd) continue;
      const reqTok = tokens[d.initStart];
      if (reqTok.type !== 'word' || reqTok.value !== 'require') continue;
      if (tokens[d.initStart + 1]?.type !== 'punct' || tokens[d.initStart + 1].value !== '(') continue;
      const closeParen = matchDelim.get(d.initStart + 1);
      if (closeParen === undefined || closeParen >= d.initEnd) continue;
      if (closeParen !== d.initStart + 3 || tokens[d.initStart + 2].type !== 'string') continue;

      const spec = tokens[d.initStart + 2].value;
      const isFs = fsModRe.test(spec);
      const isFsp = fsPromModRe.test(spec);
      if (!isFs && !isFsp) continue;

      // Verify `require` at this call site is the real CommonJS loader (not shadowed by param/local/import or reassigned).
      if (requireTainted.has('require') || isShadowedAt(requireShadowed, 'require', reqTok.start)) {
        continue;
      }

      // Inspect the ENTIRE remainder of the initializer expression (fail-closed on `&&`, `||`, `??`, etc.).
      const remStart = closeParen + 1;
      const remLen = d.initEnd - remStart;
      let initKind = null;
      if (remLen === 0) {
        initKind = isFs ? 'fs' : 'fsp';
      } else if (remLen === 2 && tokens[remStart].value === '.' && tokens[remStart + 1].type === 'word') {
        const prop = tokens[remStart + 1].value;
        if (isFs && prop === 'promises') initKind = 'fsp';
        else if (isFs && (prop === 'rm' || prop === 'rmSync')) initKind = 'rmFn';
        else if (isFsp && prop === 'rm') initKind = 'rmFn';
      } else if (
        isFs &&
        remLen === 4 &&
        tokens[remStart].value === '.' &&
        tokens[remStart + 1].value === 'promises' &&
        tokens[remStart + 2].value === '.' &&
        tokens[remStart + 3].value === 'rm'
      ) {
        initKind = 'rmFn';
      }
      if (!initKind) continue;

      const [scopeStart, scopeEnd] = getScope();
      const firstBind = tokens[d.bindingStart];
      if (firstBind?.type === 'word') {
        requireDeclaratorStarts.add(d.dStart);
        if (initKind === 'fs') fsNamespaces.add(firstBind.value);
        else if (initKind === 'fsp') fsPromisesNamespaces.add(firstBind.value);
        else directRmFns.add(firstBind.value);
        addValidRange(firstBind.value, scopeStart, scopeEnd);
      } else if (firstBind?.type === 'punct' && firstBind.value === '{' && (initKind === 'fs' || initKind === 'fsp')) {
        const closeBrace = matchDelim.get(d.bindingStart);
        if (closeBrace === undefined || closeBrace >= d.bindingEnd) continue;
        requireDeclaratorStarts.add(d.dStart);
        for (const [pa, pb] of splitTopLevelTokenRanges(tokens, d.bindingStart + 1, closeBrace, ',', matchDelim)) {
          if (pa >= pb || tokens[pa].type !== 'word') continue;
          // Skip properties with default values (fail-closed if fallback could supply a non-Node function).
          if (findTopLevelToken(tokens, pa, pb, '=', matchDelim) >= 0) continue;
          const imported = tokens[pa].value;
          let local = imported;
          const colonIdx = findTopLevelToken(tokens, pa, pb, ':', matchDelim);
          if (colonIdx >= 0) {
            if (colonIdx + 1 < pb && tokens[colonIdx + 1].type === 'word') {
              local = tokens[colonIdx + 1].value;
            } else {
              continue;
            }
          }
          if (initKind === 'fs') {
            if (imported === 'rm' || imported === 'rmSync') {
              directRmFns.add(local);
              addValidRange(local, scopeStart, scopeEnd);
            } else if (imported === 'promises') {
              fsPromisesNamespaces.add(local);
              addValidRange(local, scopeStart, scopeEnd);
            }
          } else if (imported === 'rm') {
            directRmFns.add(local);
            addValidRange(local, scopeStart, scopeEnd);
          }
        }
      }
    }
  }

  return { fsNamespaces, fsPromisesNamespaces, directRmFns, requireDeclaratorStarts, validRanges };
}

function isInRanges(rangeMap, name, pos) {
  const list = rangeMap.get(name);
  if (!list) return false;
  return list.some(([start, end]) => pos >= start && pos < end);
}

function isShadowedAt(shadowedRanges, name, pos) {
  return isInRanges(shadowedRanges, name, pos);
}

function findDirectForcePropertyRanges(tokens, openParenIdx, closeParenIdx, matchDelim) {
  // Node `fs.rm(path, options?, callback?)` and `fs.rmSync(path, options?)` take options as the 2nd argument.
  const args = splitTopLevelTokenRanges(tokens, openParenIdx + 1, closeParenIdx, ',', matchDelim);
  if (args.length < 2) return [];

  const [optStart, optEnd] = args[1];
  if (optStart >= optEnd) return [];
  if (tokens[optStart].type !== 'punct' || tokens[optStart].value !== '{') return [];
  const closeBrace = matchDelim.get(optStart);
  if (closeBrace !== optEnd - 1) return [];

  const safeRanges = [];
  for (const [pStart, pEnd] of splitTopLevelTokenRanges(tokens, optStart + 1, closeBrace, ',', matchDelim)) {
    if (pEnd - pStart !== 3) continue;
    if (
      tokens[pStart].type === 'word' &&
      tokens[pStart].value === 'force' &&
      tokens[pStart + 1].type === 'punct' &&
      tokens[pStart + 1].value === ':' &&
      tokens[pStart + 2].type === 'word' &&
      tokens[pStart + 2].value === 'true'
    ) {
      safeRanges.push([tokens[pStart].start, tokens[pStart + 2].end]);
    }
  }
  return safeRanges;
}

function maskNodeFsRmCalls(sourceText) {
  const { tokens, matchDelim } = lexCode(sourceText);
  const sourceLen = sourceText.length;
  const { functionBodyBraces, paramScopes } = analyzeFunctionScopes(tokens, matchDelim, sourceLen);

  // Check whether `require` itself is shadowed (param/local/import/function) or reassigned anywhere.
  const reqSet = new Set(['require']);
  const { ranges: requireShadowed, varDeclBindingTokIndices: reqVarBindIdx } = collectShadowedRanges(
    tokens,
    matchDelim,
    sourceLen,
    functionBodyBraces,
    paramScopes,
    reqSet,
    new Set(),
    { includeNodeFsImports: true },
  );
  const requireTainted = collectTaintedBindings(
    tokens,
    matchDelim,
    reqSet,
    new Set(),
    new Set(),
    requireShadowed,
    reqVarBindIdx,
  );

  const { fsNamespaces, fsPromisesNamespaces, directRmFns, requireDeclaratorStarts, validRanges } =
    collectNodeFsRmBindings(tokens, matchDelim, sourceLen, functionBodyBraces, requireShadowed, requireTainted);

  const trackedNames = new Set([...fsNamespaces, ...fsPromisesNamespaces, ...directRmFns]);
  if (trackedNames.size === 0) return sourceText;

  const { ranges: shadowedRanges, varDeclBindingTokIndices } = collectShadowedRanges(
    tokens,
    matchDelim,
    sourceLen,
    functionBodyBraces,
    paramScopes,
    trackedNames,
    requireDeclaratorStarts,
  );
  const taintedBindings = collectTaintedBindings(
    tokens,
    matchDelim,
    trackedNames,
    fsNamespaces,
    fsPromisesNamespaces,
    shadowedRanges,
    varDeclBindingTokIndices,
  );

  // Pure UTF-16 code-unit array: index-exact even when comments/strings contain non-BMP Unicode (emoji).
  const chars = sourceText.split('');
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type !== 'word' || isMemberPropAccess(tokens, i)) continue;
    const baseId = t.value;
    if (!trackedNames.has(baseId)) continue;

    let openParenIdx = -1;
    if (directRmFns.has(baseId) && tokens[i + 1]?.type === 'punct' && tokens[i + 1].value === '(') {
      openParenIdx = i + 1;
    } else if (fsNamespaces.has(baseId) && tokens[i + 1]?.type === 'punct' && tokens[i + 1].value === '.') {
      const m1 = tokens[i + 2];
      if (m1?.type === 'word' && (m1.value === 'rm' || m1.value === 'rmSync') && tokens[i + 3]?.value === '(') {
        openParenIdx = i + 3;
      } else if (
        m1?.type === 'word' &&
        m1.value === 'promises' &&
        tokens[i + 3]?.value === '.' &&
        tokens[i + 4]?.type === 'word' &&
        tokens[i + 4].value === 'rm' &&
        tokens[i + 5]?.value === '('
      ) {
        openParenIdx = i + 5;
      }
    } else if (
      fsPromisesNamespaces.has(baseId) &&
      tokens[i + 1]?.type === 'punct' &&
      tokens[i + 1].value === '.' &&
      tokens[i + 2]?.type === 'word' &&
      tokens[i + 2].value === 'rm' &&
      tokens[i + 3]?.value === '('
    ) {
      openParenIdx = i + 3;
    }

    if (openParenIdx < 0) continue;
    if (
      taintedBindings.has(baseId) ||
      !isInRanges(validRanges, baseId, t.start) ||
      isShadowedAt(shadowedRanges, baseId, t.start)
    ) {
      continue;
    }

    const closeParenIdx = matchDelim.get(openParenIdx);
    if (closeParenIdx === undefined) continue;
    for (const [pStart, pEnd] of findDirectForcePropertyRanges(tokens, openParenIdx, closeParenIdx, matchDelim)) {
      for (let k = pStart; k < pEnd; k++) {
        if (chars[k] !== '\n' && chars[k] !== '\r') chars[k] = ' ';
      }
    }
  }
  return chars.join('');
}

export function scanForbidden(rootDir) {
  const hits = [];
  let suppressed = 0;
  for (const { full, rel } of walkTestFiles(rootDir)) {
    const isFeature = /\.feature$/i.test(rel);
    const rules = isFeature ? FEATURE_FORBIDDEN_RULES : CODE_FORBIDDEN_RULES;
    const rawText = fs.readFileSync(full, 'utf8');
    const lines = rawText.split(/\r?\n/);
    const forceMaskedLines = isFeature ? lines : maskNodeFsRmCalls(rawText).split(/\r?\n/);

    for (let idx = 0; idx < lines.length; idx++) {
      const line = lines[idx];
      const trimmed = line.trim();
      if (!trimmed) continue;
      if (!isFeature && (trimmed.startsWith('//') || trimmed.startsWith('#') || trimmed.startsWith('*'))) continue;
      if (isFeature && trimmed.startsWith('#')) continue;

      const hasAllow = /\bqa-kit-allow:\s*[A-Za-z0-9_.-]{3,}/i.test(line);
      for (const rule of rules) {
        const candidate = rule.name === 'force-interaction' ? forceMaskedLines[idx] : line;
        if (rule.re.test(candidate)) {
          if (hasAllow && rule.name !== 'debug-or-only-leftover') {
            suppressed++;
            continue;
          }
          hits.push(`${rel}:${idx + 1}: [${rule.name}] ${trimmed.slice(0, 100)}`);
        }
      }
    }
  }
  hits.suppressed = suppressed;
  return hits;
}

function stripCommentLines(text, isFeature) {
  return String(text || '')
    .split(/\r?\n/)
    .filter((line) => {
      const t = line.trim();
      if (!t) return false;
      if (isFeature) return !t.startsWith('#');
      return !t.startsWith('//') && !t.startsWith('#') && !t.startsWith('*');
    })
    .join('\n');
}

function isExecutableSpecOrFeature(relPath) {
  const base = path.posix.basename(relPath.replace(/\\/g, '/'));
  return (
    /\.(?:spec|test)\.[^.]+$/i.test(base) ||
    /\.feature$/i.test(base) ||
    /^test_.*\.py$/i.test(base) ||
    /_test\.(?:py|go)$/i.test(base) ||
    /Test\.(?:java|kt|cs)$/i.test(base)
  );
}

export function scanTraceability(rootDir) {
  const rootWaveHits = [];
  try {
    for (const entry of fs.readdirSync(rootDir, { withFileTypes: true })) {
      if (entry.isFile() && /^wave\d*[-_].*(?:plan|scenario|spec|test).*\.md$/i.test(entry.name)) {
        rootWaveHits.push(
          `${entry.name}:1: forbidden root wave* batch plan/spec file (write 1-to-1 scenarios/<domain>-<feature>.md instead)`,
        );
      }
    }
  } catch {
    // ignore unreadable rootDir
  }

  const testFiles = walkTestFiles(rootDir);
  const specFiles = testFiles.filter((f) => isExecutableSpecOrFeature(f.rel));
  const scenariosDir = path.join(rootDir, 'scenarios');
  const mdFiles = fs.existsSync(scenariosDir)
    ? fs
        .readdirSync(scenariosDir, { withFileTypes: true })
        .filter((e) => e.isFile() && e.name.endsWith('.md') && e.name.toLowerCase() !== 'readme.md')
        .map((e) => path.join(scenariosDir, e.name))
    : [];

  if (mdFiles.length === 0) {
    if (specFiles.length === 0 && rootWaveHits.length === 0) {
      return { skipped: true, reason: 'no scenarios/ or test specs yet', hits: [] };
    }
    const missingHits = [...rootWaveHits];
    if (specFiles.length > 0) {
      missingHits.push(
        `scenarios/:1: missing scenarios/<domain>-<feature>.md contract for ${specFiles.length} test/feature file(s) (Spec-Before-Code Gate)`,
      );
    }
    return { skipped: false, checkedFiles: 0, hits: missingHits };
  }

  const hits = [...rootWaveHits];

  for (const mdPath of mdFiles) {
    const baseMd = path.basename(mdPath);
    const stem = path.basename(mdPath, '.md');
    const relMd = path.relative(rootDir, mdPath).replace(/\\/g, '/');
    const rawMd = fs.readFileSync(mdPath, 'utf8');
    const lines = rawMd.split(/\r?\n/);
    const hasRealUnexplored = /\[UNEXPLORED\b/i.test(rawMd.replace(/<[^>]*\[UNEXPLORED[^>]*>/gi, ''));
    let automatableLine = 0;

    if (/^wave\d*[-_]/i.test(baseMd)) {
      hits.push(`${relMd}:1: forbidden wave* batch filename (use <domain>-<feature>.md)`);
    }

    const paired = testFiles.filter((f) => path.posix.basename(f.rel).startsWith(`${stem}.`));
    if (paired.length === 0) {
      hits.push(`${relMd}:1: missing mirrored 1-to-1 test/feature file for '${stem}'`);
    }
    const pairedCorpus = paired
      .map((f) => stripCommentLines(fs.readFileSync(f.full, 'utf8'), /\.feature$/i.test(f.rel)))
      .join('\n');

    for (let idx = 0; idx < lines.length; idx++) {
      const line = lines[idx];
      if (/\|\s*\*\*Requirement\s*\/\s*Contract Ref\*\*\s*\|/i.test(line)) {
        const valCell = (line.split('|')[2] || '').trim().replace(/^`+|`+$/g, '').trim();
        if (!valCell || /^(?:-|n\/a|tbd|todo)$/i.test(valCell) || /<[^>]+>/i.test(valCell)) {
          hits.push(`${relMd}:${idx + 1}: missing Requirement / Contract Ref value`);
        }
      }
      if (/\|\s*\*\*Risk Severity\*\*\s*\|/i.test(line)) {
        const valCell = (line.split('|')[2] || '').trim().replace(/^`+|`+$/g, '').trim();
        if (!valCell || /<[^>]+>/i.test(valCell) || !/\bS[1-4]\b/.test(valCell)) {
          hits.push(`${relMd}:${idx + 1}: missing or invalid Risk Severity (expected S1–S4 separate from P0–P3)`);
        }
      }
      if (/\|\s*\*\*Discovery Evidence\*\*\s*\|/i.test(line)) {
        const valCell = (line.split('|')[2] || '').trim().replace(/^`+|`+$/g, '').trim();
        if (!valCell || /^(?:-|n\/a|tbd|todo)$/i.test(valCell) || /<[^>]+>/i.test(valCell)) {
          hits.push(`${relMd}:${idx + 1}: missing Discovery Evidence (_map.json or source file:line)`);
        }
      }
      if (/\|\s*\*\*Testability\s*\/\s*Discovery(?:\s+Status)?\*\*\s*\|/i.test(line)) {
        const valCell = (line.split('|')[2] || '').trim();
        if (/\bAutomatable Now\b/i.test(valCell) && !/\|.*Automatable Now.*\|.*Discovery Incomplete/i.test(valCell)) {
          automatableLine = idx + 1;
        }
      }
      const idMatch = /^###\s+`?([A-Z][A-Z0-9]{1,11}-\d{2,4})`?\s*:/.exec(line.trim());
      if (idMatch) {
        const id = idMatch[1];
        const idRe = new RegExp(`\\b${id}\\b`);
        if (paired.length > 0 && !idRe.test(pairedCorpus)) {
          hits.push(`${relMd}:${idx + 1}: unimplemented Scenario ID ${id} (not found in mirrored ${stem}.* test/feature files)`);
        }
      }
    }

    if (automatableLine > 0 && hasRealUnexplored) {
      hits.push(
        `${relMd}:${automatableLine}: Automatable Now is forbidden while [UNEXPLORED] steps remain (use Discovery Incomplete)`,
      );
    }
  }

  return { skipped: false, checkedFiles: mdFiles.length, hits };
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || (args.commands.length === 0 && !args.checkForbidden && !args.checkTraceability)) {
    console.log(
      'Usage: node run-qa-checks.mjs [--cwd <dir>] [--fail-fast] [--max-bytes 8800] [--check-forbidden] [--check-traceability] "<cmd1>" ...',
    );
    process.exit(args.help ? 0 : 1);
  }

  const blocks = [];
  let firstFailCode = 0;

  if (args.checkForbidden) {
    const hits = scanForbidden(args.cwd);
    if (hits.length === 0) {
      const sup = hits.suppressed ? `, ${hits.suppressed} suppressed via qa-kit-allow` : '';
      blocks.push(`[PASS] check-forbidden (0 hits${sup})`);
    } else {
      firstFailCode = 1;
      blocks.push(`[FAIL] check-forbidden (${hits.length} hits)\n${foldHeadTail(hits.join('\n'))}`);
    }
  }

  if (args.checkTraceability) {
    const tr = scanTraceability(args.cwd);
    if (tr.skipped) {
      blocks.push(`[SKIP] check-traceability (${tr.reason})`);
    } else if (tr.hits.length === 0) {
      blocks.push(`[PASS] check-traceability (${tr.checkedFiles} spec file(s), 0 gaps)`);
    } else {
      if (firstFailCode === 0) firstFailCode = 1;
      blocks.push(`[FAIL] check-traceability (${tr.hits.length} gap(s))\n${foldHeadTail(tr.hits.join('\n'))}`);
    }
  }

  for (const rawSpec of args.commands) {
    if (args.failFast && firstFailCode !== 0) break;
    const sepIdx = rawSpec.indexOf('::');
    const name = sepIdx > 0 ? rawSpec.slice(0, sepIdx).trim() : rawSpec;
    const cmd = sepIdx > 0 ? rawSpec.slice(sepIdx + 2).trim() : rawSpec;

    const t0 = Date.now();
    const res = spawnSync(cmd, {
      cwd: args.cwd,
      shell: true,
      encoding: 'utf8',
      env: { CI: '1', ...process.env },
      maxBuffer: 10 * 1024 * 1024,
    });
    const sec = ((Date.now() - t0) / 1000).toFixed(1);
    const code = typeof res.status === 'number' ? res.status : 1;

    if (code === 0) {
      blocks.push(`[PASS] ${name} (${sec}s)`);
    } else {
      if (firstFailCode === 0) firstFailCode = code;
      const combined = cleanOutput([res.stdout, res.stderr].filter(Boolean).join('\n'));
      const folded = foldHeadTail(combined || '(no output)');
      blocks.push(`[FAIL] ${name} (exit ${code}, ${sec}s)\n${folded}`);
      if (args.failFast) break;
    }
  }

  console.log(trimTotalBytes(blocks.join('\n\n'), args.maxBytes));
  process.exit(firstFailCode);
}

const isDirectRun = Boolean(process.argv[1]) && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isDirectRun) {
  main();
}
