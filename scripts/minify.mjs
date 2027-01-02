// Zero-Dependency Lexer-Safe JS & CSS Production Minifier for `scripts/build.mjs`
// - `minifyJs`: preserves strings, nested template literals, regex literals & ASI line breaks verbatim while
//   stripping comments, leading/trailing indentation, redundant horizontal whitespace, and blank lines.
// - `minifyCss`: preserves quoted strings and `calc(...)` spacing while stripping comments & excess whitespace.

const REGEX_PREFIX_KEYWORDS = new Set([
  'return', 'case', 'throw', 'typeof', 'void', 'delete', 'in', 'instanceof',
  'of', 'new', 'do', 'else', 'yield', 'await', 'export', 'default',
]);
const CTRL_PAREN_KEYWORDS = new Set(['if', 'while', 'for', 'with']);

function isIdentStart(ch) {
  return (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_' || ch === '$' || ch.charCodeAt(0) > 127;
}
function isIdentPart(ch) {
  return isIdentStart(ch) || (ch >= '0' && ch <= '9');
}

function canStartRegex(lastToken) {
  if (!lastToken) return true;
  if (lastToken.kind === 'kw') return REGEX_PREFIX_KEYWORDS.has(lastToken.val);
  if (lastToken.kind === 'ctrl_close') return true;
  if (lastToken.kind === 'punct') {
    return lastToken.val !== ')' && lastToken.val !== ']' && lastToken.val !== '++' && lastToken.val !== '--';
  }
  return false;
}

export function minifyJs(src) {
  const len = src.length;
  let out = '';
  let i = 0;
  let atLineStart = true;
  let pendingSpace = false;
  let lastToken = null;
  const tplBraceStack = [];
  const parenCtrlStack = [];

  const emitNewline = () => {
    pendingSpace = false;
    if (!atLineStart && out.length > 0 && out[out.length - 1] !== '\n') {
      out += '\n';
    }
    atLineStart = true;
  };

  const emitCode = text => {
    if (pendingSpace && !atLineStart && out.length > 0) {
      const prev = out[out.length - 1];
      const next = text[0];
      const needSpace = (isIdentPart(prev) && isIdentPart(next))
        || (prev === '+' && next === '+')
        || (prev === '-' && next === '-')
        || (prev === '/' && (next === '/' || next === '*'))
        || ((prev === '!' || prev === '=') && next === '=');
      // Keep single space when adjacent tokens might merge or for readability around non-delimiters
      if (needSpace || (prev !== '(' && prev !== '[' && prev !== '{' && prev !== ',' && prev !== ';' && prev !== '.' && prev !== '\n' && next !== ')' && next !== ']' && next !== ',' && next !== ';')) {
        out += ' ';
      }
    }
    pendingSpace = false;
    out += text;
    atLineStart = false;
  };

  const readTemplateChunk = () => {
    let chunk = '';
    while (i < len) {
      const ch = src[i];
      if (ch === '\\') {
        chunk += src.slice(i, i + 2);
        i += 2;
        continue;
      }
      if (ch === '`') {
        chunk += '`';
        i++;
        out += chunk;
        atLineStart = false;
        lastToken = { kind: 'str', val: '`' };
        return;
      }
      if (ch === '$' && src[i + 1] === '{') {
        chunk += '${';
        i += 2;
        out += chunk;
        atLineStart = false;
        tplBraceStack.push(0);
        lastToken = { kind: 'punct', val: '${' };
        return;
      }
      chunk += ch;
      i++;
    }
    out += chunk;
  };

  while (i < len) {
    const ch = src[i];

    // Newlines
    if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i += 2;
      else i++;
      emitNewline();
      continue;
    }

    // Horizontal whitespace
    if (ch === ' ' || ch === '\t' || ch === '\f' || ch === '\v') {
      i++;
      if (!atLineStart) pendingSpace = true;
      continue;
    }

    // Comments & regex/division
    if (ch === '/') {
      const next = src[i + 1];
      if (next === '/') {
        i += 2;
        while (i < len && src[i] !== '\n' && src[i] !== '\r') i++;
        continue;
      }
      if (next === '*') {
        i += 2;
        let hasNl = false;
        while (i < len && !(src[i] === '*' && src[i + 1] === '/')) {
          if (src[i] === '\n' || src[i] === '\r') hasNl = true;
          i++;
        }
        i += 2;
        if (hasNl) emitNewline();
        else if (!atLineStart) pendingSpace = true;
        continue;
      }
      if (canStartRegex(lastToken)) {
        const start = i;
        i++;
        let inClass = false;
        while (i < len) {
          const rc = src[i];
          if (rc === '\\') { i += 2; continue; }
          if (rc === '[') { inClass = true; i++; continue; }
          if (rc === ']') { inClass = false; i++; continue; }
          if (rc === '/' && !inClass) { i++; break; }
          if (rc === '\n' || rc === '\r') break;
          i++;
        }
        while (i < len && /[a-z]/i.test(src[i])) i++;
        emitCode(src.slice(start, i));
        lastToken = { kind: 'regex', val: '/' };
        continue;
      }
    }

    // Single or double quoted string
    if (ch === "'" || ch === '"') {
      const quote = ch;
      const start = i;
      i++;
      while (i < len) {
        const sc = src[i];
        if (sc === '\\') { i += 2; continue; }
        if (sc === quote) { i++; break; }
        if (sc === '\n' || sc === '\r') break;
        i++;
      }
      emitCode(src.slice(start, i));
      lastToken = { kind: 'str', val: quote };
      continue;
    }

    // Template literal start
    if (ch === '`') {
      emitCode('`');
      i++;
      readTemplateChunk();
      continue;
    }

    // Identifier / keyword
    if (isIdentStart(ch)) {
      const start = i;
      i++;
      while (i < len && isIdentPart(src[i])) i++;
      const word = src.slice(start, i);
      emitCode(word);
      const isProp = lastToken?.kind === 'punct' && lastToken.val === '.';
      if (!isProp && (REGEX_PREFIX_KEYWORDS.has(word) || CTRL_PAREN_KEYWORDS.has(word))) {
        lastToken = { kind: 'kw', val: word };
      } else {
        lastToken = { kind: 'ident', val: word };
      }
      continue;
    }

    // Number literal
    if ((ch >= '0' && ch <= '9') || (ch === '.' && src[i + 1] >= '0' && src[i + 1] <= '9')) {
      const start = i;
      i++;
      while (i < len && (isIdentPart(src[i]) || src[i] === '.' || ((src[i] === '+' || src[i] === '-') && (src[i - 1] === 'e' || src[i - 1] === 'E')))) {
        i++;
      }
      emitCode(src.slice(start, i));
      lastToken = { kind: 'num', val: '0' };
      continue;
    }

    // Template literal closing brace
    if (ch === '}' && tplBraceStack.length > 0) {
      if (tplBraceStack[tplBraceStack.length - 1] === 0) {
        tplBraceStack.pop();
        pendingSpace = false;
        out += '}';
        atLineStart = false;
        i++;
        readTemplateChunk();
        continue;
      }
      tplBraceStack[tplBraceStack.length - 1]--;
    } else if (ch === '{' && tplBraceStack.length > 0) {
      tplBraceStack[tplBraceStack.length - 1]++;
    }

    // Multi-char operators we care about (`++`, `--`, `=>`, `?.`)
    if ((ch === '+' && src[i + 1] === '+') || (ch === '-' && src[i + 1] === '-') || (ch === '=' && src[i + 1] === '>')) {
      const op = src.slice(i, i + 2);
      emitCode(op);
      lastToken = { kind: 'punct', val: op };
      i += 2;
      continue;
    }

    if (ch === '(') {
      parenCtrlStack.push(lastToken?.kind === 'kw' && CTRL_PAREN_KEYWORDS.has(lastToken.val));
    } else if (ch === ')') {
      const wasCtrl = parenCtrlStack.pop();
      emitCode(')');
      lastToken = wasCtrl ? { kind: 'ctrl_close', val: ')' } : { kind: 'punct', val: ')' };
      i++;
      continue;
    }

    emitCode(ch);
    lastToken = { kind: 'punct', val: ch };
    i++;
  }

  return out.endsWith('\n') ? out : (out ? `${out}\n` : '');
}

export function minifyCss(css) {
  const len = css.length;
  let out = '';
  let i = 0;
  let pendingSpace = false;
  let calcDepth = 0;
  const parenIsCalc = [];

  const isSpace = c => c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === '\f';
  const isTightPunct = c => c === '{' || c === '}' || c === ';' || c === ':' || c === ',' || c === '>' || c === '~';

  while (i < len) {
    const ch = css[i];
    // Comments
    if (ch === '/' && css[i + 1] === '*') {
      i += 2;
      while (i < len && !(css[i] === '*' && css[i + 1] === '/')) i++;
      i += 2;
      pendingSpace = true;
      continue;
    }
    // Quoted strings (preserve verbatim)
    if (ch === "'" || ch === '"') {
      if (pendingSpace && out.length > 0 && !isTightPunct(out[out.length - 1]) && out[out.length - 1] !== '(') out += ' ';
      pendingSpace = false;
      const quote = ch;
      const start = i;
      i++;
      while (i < len) {
        if (css[i] === '\\') { i += 2; continue; }
        if (css[i] === quote) { i++; break; }
        i++;
      }
      out += css.slice(start, i);
      continue;
    }
    if (isSpace(ch)) {
      pendingSpace = true;
      i++;
      continue;
    }
    if (ch === '(') {
      const enteringCalc = /(?:calc|min|max|clamp)$/i.test(out);
      parenIsCalc.push(enteringCalc);
      if (enteringCalc) calcDepth++;
      if (pendingSpace && out.length > 0 && /(?:and|or|not|when)$/i.test(out)) out += ' ';
      pendingSpace = false;
      out += '(';
      i++;
      continue;
    }
    if (ch === ')') {
      if (parenIsCalc.pop()) calcDepth = Math.max(0, calcDepth - 1);
      pendingSpace = false;
      out += ')';
      i++;
      continue;
    }
    if (ch === '}' && out.endsWith(';')) {
      out = out.slice(0, -1);
    }
    if (isTightPunct(ch) || (ch === '+' && calcDepth === 0)) {
      pendingSpace = false;
      out += ch;
      i++;
      continue;
    }
    if (pendingSpace && out.length > 0) {
      const prev = out[out.length - 1];
      if (!isTightPunct(prev) && prev !== '(' && (prev !== '+' || calcDepth > 0)) {
        out += ' ';
      }
    }
    pendingSpace = false;
    out += ch;
    i++;
  }
  return out.trim();
}
