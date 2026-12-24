/**
 * Safe mini-evaluator for veraPDF feature-model test expressions (VALPDF-02).
 *
 * The verbatim `<test>` strings from the compiled veraPDF rules drive pass/fail
 * at runtime — this is what makes the build-time rule compilation meaningful
 * rather than cosmetic. No `eval()` / `new Function()` is used; a small
 * recursive-descent parser handles the closed grammar of forms found across the
 * ZUGFeRD ~22-rule subset:
 *
 *   prop != null                prop == "literal"        prop == 3
 *   prop != true                prop == false            prop == true
 *   /regex/.test(prop)          a || b || ...            a && b
 *   ( ... )                     cond ? then : else
 *
 * A `PropertyBag` is a flat record mapping feature-model property names to the
 * values extracted from the pdf-lib object model by the adapters in extractor.ts.
 */

export type PropertyBag = Record<string, unknown>;

// ─── Tokenizer ──────────────────────────────────────────────────────────────

type Token =
  | { kind: 'op'; value: string } // || && == != ? : ( )
  | { kind: 'string'; value: string }
  | { kind: 'number'; value: number }
  | { kind: 'regexTest'; pattern: string; flags: string; arg: string }
  | { kind: 'ident'; value: string } // identifier OR keyword null/true/false
  ;

const KEYWORDS = new Set(['null', 'true', 'false']);

function tokenize(src: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const n = src.length;

  while (i < n) {
    const c = src[i];

    // whitespace
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r') {
      i++;
      continue;
    }

    // two-char operators
    if (i + 1 < n) {
      const two = src.slice(i, i + 2);
      if (two === '||' || two === '&&' || two === '==' || two === '!=') {
        tokens.push({ kind: 'op', value: two });
        i += 2;
        continue;
      }
    }

    // single-char operators
    if (c === '(' || c === ')' || c === '?' || c === ':') {
      tokens.push({ kind: 'op', value: c });
      i++;
      continue;
    }

    // string literal "..."
    if (c === '"') {
      let j = i + 1;
      let val = '';
      while (j < n && src[j] !== '"') {
        if (src[j] === '\\' && j + 1 < n) {
          val += src[j + 1];
          j += 2;
        } else {
          val += src[j];
          j++;
        }
      }
      if (j >= n) throw new Error(`Unterminated string literal in expression: ${src}`);
      tokens.push({ kind: 'string', value: val });
      i = j + 1;
      continue;
    }

    // regex literal /pattern/flags.test(arg)
    if (c === '/') {
      let j = i + 1;
      let pattern = '';
      let inClass = false;
      while (j < n) {
        const ch = src[j];
        if (ch === '\\' && j + 1 < n) {
          pattern += ch + src[j + 1];
          j += 2;
          continue;
        }
        if (ch === '[') inClass = true;
        else if (ch === ']') inClass = false;
        else if (ch === '/' && !inClass) break;
        pattern += ch;
        j++;
      }
      if (j >= n || src[j] !== '/') {
        throw new Error(`Unterminated regex literal in expression: ${src}`);
      }
      j++; // consume closing /
      // optional flags
      let flags = '';
      while (j < n && /[a-z]/i.test(src[j])) {
        flags += src[j];
        j++;
      }
      // expect .test(IDENT)
      const rest = src.slice(j);
      const m = /^\.test\(\s*([A-Za-z_][\w]*)\s*\)/.exec(rest);
      if (!m) {
        throw new Error(`Expected .test(prop) after regex literal in expression: ${src}`);
      }
      tokens.push({ kind: 'regexTest', pattern, flags, arg: m[1] });
      j += m[0].length;
      i = j;
      continue;
    }

    // number literal
    if (c >= '0' && c <= '9') {
      let j = i;
      while (j < n && ((src[j] >= '0' && src[j] <= '9') || src[j] === '.')) j++;
      tokens.push({ kind: 'number', value: Number(src.slice(i, j)) });
      i = j;
      continue;
    }

    // identifier or keyword
    if (/[A-Za-z_]/.test(c)) {
      let j = i;
      while (j < n && /[\w]/.test(src[j])) j++;
      tokens.push({ kind: 'ident', value: src.slice(i, j) });
      i = j;
      continue;
    }

    throw new Error(`Unexpected character '${c}' in expression: ${src}`);
  }

  return tokens;
}

// ─── Parser / evaluator (recursive descent over tokens) ──────────────────────

interface EvalState {
  tokens: Token[];
  pos: number;
  bag: PropertyBag;
}

function isOp(t: Token | undefined, value: string): boolean {
  return t != null && t.kind === 'op' && t.value === value;
}

// or := and ('||' and)*
function parseOr(st: EvalState): boolean {
  let left = parseAnd(st);
  while (isOp(st.tokens[st.pos], '||')) {
    st.pos++;
    const right = parseAnd(st);
    left = left || right;
  }
  return left;
}

// and := ternary ('&&' ternary)*
function parseAnd(st: EvalState): boolean {
  let left = parseTernary(st);
  while (isOp(st.tokens[st.pos], '&&')) {
    st.pos++;
    const right = parseTernary(st);
    left = left && right;
  }
  return left;
}

// ternary := comparison ('?' or ':' or)?
function parseTernary(st: EvalState): boolean {
  const cond = parseComparison(st);
  if (isOp(st.tokens[st.pos], '?')) {
    st.pos++;
    const thenVal = parseOr(st);
    if (!isOp(st.tokens[st.pos], ':')) {
      throw new Error('Expected ":" in ternary expression');
    }
    st.pos++;
    const elseVal = parseOr(st);
    return cond ? thenVal : elseVal;
  }
  return cond;
}

// comparison := primaryValue (('=='|'!=') value)?
function parseComparison(st: EvalState): boolean {
  // parenthesised sub-expression
  if (isOp(st.tokens[st.pos], '(')) {
    st.pos++;
    const inner = parseOr(st);
    if (!isOp(st.tokens[st.pos], ')')) {
      throw new Error('Expected closing ")" in expression');
    }
    st.pos++;
    return inner;
  }

  const tok = st.tokens[st.pos];
  if (tok == null) throw new Error('Unexpected end of expression');

  // /regex/.test(prop)
  if (tok.kind === 'regexTest') {
    st.pos++;
    const value = st.bag[tok.arg];
    if (value == null) return false;
    return new RegExp(tok.pattern, tok.flags).test(String(value));
  }

  // identifier on the left → property access, optionally compared
  if (tok.kind === 'ident' && !KEYWORDS.has(tok.value)) {
    st.pos++;
    const propValue = st.bag[tok.value];
    const opTok = st.tokens[st.pos];
    if (opTok != null && opTok.kind === 'op' && (opTok.value === '==' || opTok.value === '!=')) {
      st.pos++;
      const rhs = parseOperand(st);
      const equal = compareEquality(propValue, rhs);
      return opTok.value === '==' ? equal : !equal;
    }
    // bare identifier used as a boolean (not present in current grammar) → truthiness
    return Boolean(propValue);
  }

  throw new Error(`Unexpected token at comparison: ${JSON.stringify(tok)}`);
}

type Operand =
  | { kind: 'null' }
  | { kind: 'bool'; value: boolean }
  | { kind: 'string'; value: string }
  | { kind: 'number'; value: number };

function parseOperand(st: EvalState): Operand {
  const tok = st.tokens[st.pos];
  if (tok == null) throw new Error('Unexpected end of expression while reading operand');
  st.pos++;
  switch (tok.kind) {
    case 'string':
      return { kind: 'string', value: tok.value };
    case 'number':
      return { kind: 'number', value: tok.value };
    case 'ident':
      if (tok.value === 'null') return { kind: 'null' };
      if (tok.value === 'true') return { kind: 'bool', value: true };
      if (tok.value === 'false') return { kind: 'bool', value: false };
      // identifier-vs-identifier comparison is not used in the subset grammar
      throw new Error(`Unexpected identifier operand '${tok.value}'`);
    default:
      throw new Error(`Unexpected operand token: ${JSON.stringify(tok)}`);
  }
}

/** Equality matching veraPDF feature-model semantics for the subset grammar. */
function compareEquality(propValue: unknown, rhs: Operand): boolean {
  switch (rhs.kind) {
    case 'null':
      return propValue == null;
    case 'bool':
    case 'string':
      return propValue === rhs.value;
    case 'number':
      // numbers in the bag may arrive as number or numeric string
      if (typeof propValue === 'number') return propValue === rhs.value;
      if (typeof propValue === 'string') return Number(propValue) === rhs.value;
      return false;
  }
}

/**
 * Evaluate a veraPDF test expression against a property bag.
 * Returns true when the rule is satisfied for that bag instance.
 */
export function evalExpr(expr: string, bag: PropertyBag): boolean {
  const tokens = tokenize(expr.trim());
  const st: EvalState = { tokens, pos: 0, bag };
  const result = parseOr(st);
  if (st.pos !== tokens.length) {
    throw new Error(`Trailing tokens after parsing expression: ${expr}`);
  }
  return result;
}

/**
 * Parse-check a test expression without requiring a meaningful bag.
 * Used by the build-time compiler to fail fast if a rule uses a grammar form
 * the evaluator does not support. Returns true if the expression parses.
 */
export function canParseExpr(expr: string): boolean {
  try {
    evalExpr(expr, {});
    return true;
  } catch {
    return false;
  }
}
