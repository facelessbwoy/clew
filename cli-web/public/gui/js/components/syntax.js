/**
 * Zero-dependency, XSS-safe single-pass syntax highlighter for Chat GUI code blocks.
 * Escapes every token strictly on output so raw HTML/scripts can never execute.
 */
function esc(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const LANG_ALIASES = {
  py: 'python', python: 'python', python3: 'python',
  js: 'js', mjs: 'js', cjs: 'js', jsx: 'js', ts: 'js', tsx: 'js', javascript: 'js', typescript: 'js', node: 'js',
  sh: 'bash', shell: 'bash', zsh: 'bash', bash: 'bash', console: 'bash',
  json: 'json', jsonc: 'json',
  yml: 'yaml', yaml: 'yaml',
  html: 'html', xml: 'html', svg: 'html',
  css: 'css', scss: 'css',
  sql: 'sql',
  go: 'c', golang: 'c', rs: 'c', rust: 'c', c: 'c', cpp: 'c', java: 'c', kotlin: 'c', swift: 'c',
  diff: 'diff', patch: 'diff',
};

const KW_SETS = {
  python: new Set([
    'and', 'as', 'assert', 'async', 'await', 'break', 'class', 'continue', 'def', 'del',
    'elif', 'else', 'except', 'finally', 'for', 'from', 'global', 'if', 'import', 'in',
    'is', 'lambda', 'nonlocal', 'not', 'or', 'pass', 'raise', 'return', 'try', 'while',
    'with', 'yield', 'match', 'case',
  ]),
  js: new Set([
    'async', 'await', 'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger',
    'default', 'delete', 'do', 'else', 'export', 'extends', 'finally', 'for', 'from',
    'function', 'if', 'import', 'in', 'instanceof', 'let', 'new', 'of', 'return', 'static',
    'super', 'switch', 'this', 'throw', 'try', 'typeof', 'var', 'void', 'while', 'with',
    'yield', 'interface', 'type', 'enum', 'implements', 'readonly', 'as',
  ]),
  bash: new Set([
    'if', 'then', 'else', 'elif', 'fi', 'for', 'while', 'until', 'do', 'done', 'case',
    'esac', 'in', 'function', 'return', 'local', 'export', 'source', 'cd', 'echo', 'exit',
    'sudo', 'grep', 'sed', 'awk', 'cat', 'ls', 'mkdir', 'rm', 'cp', 'mv', 'chmod', 'curl',
    'git', 'npm', 'node', 'python', 'python3', 'pip',
  ]),
  c: new Set([
    'auto', 'break', 'case', 'char', 'const', 'continue', 'default', 'do', 'double', 'else',
    'enum', 'extern', 'float', 'fn', 'for', 'func', 'go', 'if', 'impl', 'import', 'in',
    'int', 'interface', 'let', 'long', 'match', 'mut', 'new', 'package', 'private', 'pub',
    'public', 'return', 'short', 'static', 'struct', 'switch', 'this', 'trait', 'type',
    'typedef', 'unsigned', 'use', 'var', 'void', 'while', 'async', 'await',
  ]),
  sql: new Set([
    'select', 'from', 'where', 'insert', 'into', 'values', 'update', 'set', 'delete',
    'create', 'table', 'alter', 'drop', 'index', 'join', 'inner', 'left', 'right', 'on',
    'and', 'or', 'not', 'as', 'order', 'by', 'group', 'having', 'limit', 'offset', 'distinct',
    'union', 'with', 'case', 'when', 'then', 'else', 'end', 'is', 'null', 'asc', 'desc',
  ]),
};

const LITERALS = new Set([
  'True', 'False', 'None', 'true', 'false', 'null', 'undefined', 'NaN', 'Infinity', 'self',
]);

function normalizeLang(lang) {
  const key = String(lang || '').trim().toLowerCase().split(/\s+/)[0];
  return LANG_ALIASES[key] || '';
}

function wrap(cls, text) {
  return cls ? `<span class="tok-${cls}">${esc(text)}</span>` : esc(text);
}

function highlightDiff(code) {
  return code.split('\n').map((line) => {
    if (line.startsWith('+') && !line.startsWith('+++')) return wrap('str', line);
    if (line.startsWith('-') && !line.startsWith('---')) return wrap('kw', line);
    if (line.startsWith('@@')) return wrap('fn', line);
    return esc(line);
  }).join('\n');
}

function highlightGeneric(code, lang) {
  const kws = KW_SETS[lang] || null;
  const hashComments = lang === 'python' || lang === 'bash' || lang === 'yaml';
  const slashComments = lang === 'js' || lang === 'c' || lang === 'css' || lang === 'json';
  const dashComments = lang === 'sql';
  const isJsonOrYaml = lang === 'json' || lang === 'yaml';

  const parts = [];
  let i = 0;
  const n = code.length;

  while (i < n) {
    const ch = code[i];
    const next = code[i + 1];

    // Comments
    if (hashComments && ch === '#') {
      let end = code.indexOf('\n', i);
      if (end === -1) end = n;
      parts.push(wrap('com', code.slice(i, end)));
      i = end;
      continue;
    }
    if (slashComments && ch === '/' && next === '/') {
      let end = code.indexOf('\n', i);
      if (end === -1) end = n;
      parts.push(wrap('com', code.slice(i, end)));
      i = end;
      continue;
    }
    if (slashComments && ch === '/' && next === '*') {
      let end = code.indexOf('*/', i + 2);
      end = end === -1 ? n : end + 2;
      parts.push(wrap('com', code.slice(i, end)));
      i = end;
      continue;
    }
    if (dashComments && ch === '-' && next === '-') {
      let end = code.indexOf('\n', i);
      if (end === -1) end = n;
      parts.push(wrap('com', code.slice(i, end)));
      i = end;
      continue;
    }

    // HTML/XML tags
    if (lang === 'html' && ch === '<') {
      if (code.startsWith('<!--', i)) {
        let end = code.indexOf('-->', i + 4);
        end = end === -1 ? n : end + 3;
        parts.push(wrap('com', code.slice(i, end)));
        i = end;
        continue;
      }
      const m = code.slice(i).match(/^<\/?[A-Za-z0-9:_-]+/);
      if (m) {
        parts.push(wrap('kw', m[0]));
        i += m[0].length;
        continue;
      }
    }

    // Python triple-quoted strings
    if (lang === 'python' && (code.startsWith('"""', i) || code.startsWith("'''", i))) {
      const q = code.slice(i, i + 3);
      let end = code.indexOf(q, i + 3);
      end = end === -1 ? n : end + 3;
      parts.push(wrap('str', code.slice(i, end)));
      i = end;
      continue;
    }

    // Quoted strings (including JS template literals)
    if (ch === '"' || ch === "'" || (lang === 'js' && ch === '`')) {
      const quote = ch;
      let j = i + 1;
      while (j < n) {
        if (code[j] === '\\') { j += 2; continue; }
        if (code[j] === quote) { j += 1; break; }
        if (quote !== '`' && code[j] === '\n') break;
        j += 1;
      }
      const token = code.slice(i, j);
      let k = j;
      while (k < n && (code[k] === ' ' || code[k] === '\t')) k++;
      parts.push(wrap(isJsonOrYaml && code[k] === ':' ? 'key' : 'str', token));
      i = j;
      continue;
    }

    // Python decorators / CSS at-rules
    if (ch === '@' && /[A-Za-z_]/.test(next || '')) {
      const m = code.slice(i).match(/^@[A-Za-z_][A-Za-z0-9_.]*/);
      parts.push(wrap('type', m[0]));
      i += m[0].length;
      continue;
    }

    // Numbers
    if (/[0-9]/.test(ch) && (i === 0 || !/[A-Za-z0-9_]/.test(code[i - 1]))) {
      const m = code.slice(i).match(/^(?:0x[0-9a-fA-F]+|\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/);
      if (m) {
        parts.push(wrap('num', m[0]));
        i += m[0].length;
        continue;
      }
    }

    // Identifiers / keywords / function calls / YAML keys
    if (/[A-Za-z_]/.test(ch)) {
      const m = code.slice(i).match(/^[A-Za-z_][A-Za-z0-9_-]*/);
      const word = lang === 'css' || lang === 'yaml' || lang === 'bash' ? m[0] : code.slice(i).match(/^[A-Za-z_][A-Za-z0-9_]*/)[0];
      const end = i + word.length;
      let k = end;
      while (k < n && (code[k] === ' ' || code[k] === '\t')) k++;
      if ((lang === 'yaml' || lang === 'css') && code[k] === ':') {
        parts.push(wrap('key', word));
      } else if (kws && (kws.has(word) || (lang === 'sql' && kws.has(word.toLowerCase())))) {
        parts.push(wrap('kw', word));
      } else if (LITERALS.has(word) || (lang === 'sql' && word.toLowerCase() === 'null')) {
        parts.push(wrap('type', word));
      } else if (code[k] === '(' && lang !== 'json' && lang !== 'yaml') {
        parts.push(wrap('fn', word));
      } else {
        parts.push(esc(word));
      }
      i = end;
      continue;
    }

    // Single character fallback
    parts.push(esc(ch));
    i += 1;
  }

  return parts.join('');
}

export function highlightCode(code, lang = '') {
  const raw = String(code || '');
  const norm = normalizeLang(lang);
  if (!norm) return esc(raw);
  if (norm === 'diff') return highlightDiff(raw);
  return highlightGeneric(raw, norm);
}
