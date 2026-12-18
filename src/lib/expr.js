// Safe raster calculator expression compiler (recursive descent parser, no eval).

const FUNCTIONS = {
  abs: { min: 1, max: 1, fn: (x) => Math.abs(x) },
  sqrt: { min: 1, max: 1, fn: (x) => Math.sqrt(x) },
  log: { min: 1, max: 1, fn: (x) => Math.log(x) },
  ln: { min: 1, max: 1, fn: (x) => Math.log(x) },
  log10: { min: 1, max: 1, fn: (x) => Math.log10(x) },
  exp: { min: 1, max: 1, fn: (x) => Math.exp(x) },
  sin: { min: 1, max: 1, fn: (x) => Math.sin(x) },
  cos: { min: 1, max: 1, fn: (x) => Math.cos(x) },
  tan: { min: 1, max: 1, fn: (x) => Math.tan(x) },
  floor: { min: 1, max: 1, fn: (x) => Math.floor(x) },
  ceil: { min: 1, max: 1, fn: (x) => Math.ceil(x) },
  round: { min: 1, max: 2, fn: (x, d = 0) => { const p = 10 ** d; return Math.round(x * p) / p; } },
  pow: { min: 2, max: 2, fn: (x, y) => Math.pow(x, y) },
  min: { min: 1, max: 8, fn: (...a) => Math.min(...a) },
  max: { min: 1, max: 8, fn: (...a) => Math.max(...a) },
  con: { min: 3, max: 3, fn: (c, a, b) => (c ? a : b) },
  clamp: { min: 3, max: 3, fn: (x, lo, hi) => Math.min(hi, Math.max(lo, x)) },
};

function tokenize(input) {
  const tokens = [];
  let i = 0;
  const s = String(input || '');
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (/[0-9.]/.test(ch)) {
      let j = i;
      while (j < s.length && /[0-9.]/.test(s[j])) j++;
      const raw = s.slice(i, j);
      const num = Number(raw);
      if (!Number.isFinite(num)) throw new Error(`数字格式错误：“${raw}”`);
      tokens.push({ type: 'num', value: num });
      i = j;
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      let j = i;
      while (j < s.length && /[A-Za-z0-9_]/.test(s[j])) j++;
      tokens.push({ type: 'id', value: s.slice(i, j) });
      i = j;
      continue;
    }
    const two = s.slice(i, i + 2);
    if (two === '**') { tokens.push({ type: 'op', value: '^' }); i += 2; continue; }
    if (['>=', '<=', '==', '!=', '<>'].includes(two)) {
      tokens.push({ type: 'op', value: two === '<>' ? '!=' : two });
      i += 2;
      continue;
    }
    if ('+-*/^(),<>'.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }
    if (ch === '×') { tokens.push({ type: 'op', value: '*' }); i++; continue; }
    if (ch === '÷') { tokens.push({ type: 'op', value: '/' }); i++; continue; }
    throw new Error(`不支持的字符：“${ch}”`);
  }
  return tokens;
}

export function compileExpression(input) {
  const source = String(input || '').trim();
  if (!source) throw new Error('请输入计算表达式');
  const tokens = tokenize(source);
  if (!tokens.length) throw new Error('请输入计算表达式');
  let pos = 0;
  const peek = () => tokens[pos];
  const next = () => tokens[pos++];
  const expectOp = (v) => {
    const t = peek();
    if (!t || t.type !== 'op' || t.value !== v) throw new Error(`表达式语法错误：缺少 “${v}”`);
    pos++;
  };

  function parseComparison() {
    let left = parseAdditive();
    while (peek() && peek().type === 'op' && ['>', '<', '>=', '<=', '==', '!='].includes(peek().value)) {
      const op = next().value;
      const right = parseAdditive();
      const L = left, R = right;
      if (op === '>') left = (a, b) => (L(a, b) > R(a, b) ? 1 : 0);
      else if (op === '<') left = (a, b) => (L(a, b) < R(a, b) ? 1 : 0);
      else if (op === '>=') left = (a, b) => (L(a, b) >= R(a, b) ? 1 : 0);
      else if (op === '<=') left = (a, b) => (L(a, b) <= R(a, b) ? 1 : 0);
      else if (op === '==') left = (a, b) => (L(a, b) === R(a, b) ? 1 : 0);
      else left = (a, b) => (L(a, b) !== R(a, b) ? 1 : 0);
    }
    return left;
  }
  function parseAdditive() {
    let left = parseMultiplicative();
    while (peek() && peek().type === 'op' && (peek().value === '+' || peek().value === '-')) {
      const op = next().value;
      const right = parseMultiplicative();
      const L = left, R = right;
      left = op === '+' ? (a, b) => L(a, b) + R(a, b) : (a, b) => L(a, b) - R(a, b);
    }
    return left;
  }
  function parseMultiplicative() {
    let left = parseUnary();
    while (peek() && peek().type === 'op' && (peek().value === '*' || peek().value === '/')) {
      const op = next().value;
      const right = parseUnary();
      const L = left, R = right;
      left = op === '*' ? (a, b) => L(a, b) * R(a, b) : (a, b) => L(a, b) / R(a, b);
    }
    return left;
  }
  function parseUnary() {
    const t = peek();
    if (t && t.type === 'op' && (t.value === '-' || t.value === '+')) {
      next();
      const operand = parseUnary();
      return t.value === '-' ? (a, b) => -operand(a, b) : operand;
    }
    return parsePower();
  }
  function parsePower() {
    const base = parsePrimary();
    if (peek() && peek().type === 'op' && peek().value === '^') {
      next();
      const exp = parseUnary();
      return (a, b) => Math.pow(base(a, b), exp(a, b));
    }
    return base;
  }
  function parsePrimary() {
    const t = peek();
    if (!t) throw new Error('表达式不完整');
    if (t.type === 'num') { next(); const v = t.value; return () => v; }
    if (t.type === 'op' && t.value === '(') {
      next();
      const inner = parseComparison();
      expectOp(')');
      return inner;
    }
    if (t.type === 'id') {
      next();
      const name = t.value;
      if (peek() && peek().type === 'op' && peek().value === '(') {
        const fnKey = name.toLowerCase();
        const def = FUNCTIONS[fnKey];
        if (!def) throw new Error(`不支持的函数：“${name}”`);
        next();
        const args = [];
        if (peek() && peek().type === 'op' && peek().value === ')') {
          next();
        } else {
          while (true) {
            args.push(parseComparison());
            const p = peek();
            if (p && p.type === 'op' && p.value === ',') { next(); continue; }
            expectOp(')');
            break;
          }
        }
        if (args.length < def.min || args.length > def.max) {
          throw new Error(`函数 ${name} 需要 ${def.min === def.max ? def.min : `${def.min}–${def.max}`} 个参数`);
        }
        const f = def.fn;
        return (a, b) => f(...args.map((arg) => arg(a, b)));
      }
      const up = name.toUpperCase();
      if (up === 'A') return (a) => a;
      if (up === 'B') return (_a, b) => b;
      if (up === 'PI') return () => Math.PI;
      if (up === 'E') return () => Math.E;
      throw new Error(`未知变量：“${name}”（可用变量：A、B）`);
    }
    throw new Error(`表达式语法错误：意外的 “${t.value}”`);
  }

  const evaluate = parseComparison();
  if (pos < tokens.length) {
    throw new Error(`表达式语法错误：多余的 “${tokens[pos].value}”`);
  }
  // Dry-run to catch obvious issues early.
  try {
    evaluate(1, 2);
  } catch (e) {
    throw new Error(`表达式无法计算：${e.message}`);
  }
  return { source, evaluate };
}

export const EXPR_HELP = '支持 + - * / ^、括号、比较运算（> < >= <= == !=）以及 abs、sqrt、log、exp、min、max、con 等函数；变量 A、B 分别代表所选栅格。';
