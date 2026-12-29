// LaTeX helpers for the lesson book.
//
// slashToFrac turns a division written with a slash into a stacked fraction:
//   (C_1-C_0)/(E_1-E_0)   -> \frac{C_1-C_0}{E_1-E_0}
//   p(1-p)/n              -> \frac{p(1-p)}{n}
//   \Delta C/\text{NT}    -> \frac{\Delta C}{\text{NT}}
// A slash stays where a stacked fraction would be wrong or unreadable: inside
// sub- and superscripts (z_{\alpha/2}, e^{-x/s}) and inside text-like arguments
// (\text{…}, \mathit{P/I\ ratio}). Parentheses around a single operand are dropped;
// parentheses that hold a fraction grow with it (\left( … \right)).

const TEXT_ARGS = new Set(['text', 'mathrm', 'mathit', 'mathbf', 'operatorname', 'textrm', 'mbox']);
const ARGS = {
  sqrt: 1, bar: 1, hat: 1, widehat: 1, tilde: 1, widetilde: 1, overline: 1, underline: 1, vec: 1, dot: 1, ddot: 1,
  boldsymbol: 1, frac: 2, dfrac: 2, tfrac: 2, underset: 2, overset: 2, ...Object.fromEntries([...TEXT_ARGS].map(name => [name, 1])),
};
const OPEN = { '(': ')', '[': ']', '{': '}' };

// Reads a brace group starting at i ("{…}"), returns [inner, nextIndex].
function braceGroup(tex, i) {
  let depth = 0;
  for (let j = i; j < tex.length; j++) {
    if (tex[j] === '\\') { j++; continue; }
    if (tex[j] === '{') depth++;
    if (tex[j] === '}' && --depth === 0) return [tex.slice(i + 1, j), j + 1];
  }
  throw new Error(`닫는 괄호가 없습니다: ${tex.slice(i)}`);
}

function delimitedGroup(tex, i) {
  const open = tex[i];
  const close = OPEN[open];
  let depth = 0;
  for (let j = i; j < tex.length; j++) {
    if (tex[j] === '\\') { j++; continue; }
    if (tex[j] === '{' && open !== '{') { j = braceGroup(tex, j)[1] - 1; continue; }
    if (tex[j] === open) depth++;
    if (tex[j] === close && --depth === 0) return [tex.slice(i + 1, j), j + 1];
  }
  return undefined;
}

// Splits LaTeX into units: commands with their arguments, groups, numbers, single
// letters and other characters. Sub- and superscripts stay with the unit before them.
function units(tex) {
  const out = [];
  let i = 0;
  while (i < tex.length) {
    const c = tex[i];
    let unit;
    if (c === '\\') {
      const name = /^\\([A-Za-z]+|.)/.exec(tex.slice(i))[1];
      let j = i + 1 + name.length;
      // \left( and \right) keep their delimiter: it is not a group of its own.
      if (name === 'left' || name === 'right') {
        while (tex[j] === ' ') j++;
        j += tex[j] === '\\' ? 1 + /^\\([A-Za-z]+|.)/.exec(tex.slice(j))[1].length : 1;
        out.push({ kind: 'char', raw: tex.slice(i, j) });
        i = j;
        continue;
      }
      let args = [];
      for (let k = 0; k < (ARGS[name] ?? 0); k++) {
        while (tex[j] === ' ') j++;
        if (name === 'sqrt' && tex[j] === '[') { const g = delimitedGroup(tex, j); j = g[1]; }
        if (tex[j] === '{') { const [inner, next] = braceGroup(tex, j); args.push(inner); j = next; } else { args.push(tex[j]); j++; }
      }
      unit = { kind: 'command', name, args, raw: tex.slice(i, j) };
      i = j;
    } else if (c in OPEN && (c !== '[' || true)) {
      const group = delimitedGroup(tex, i);
      if (!group) { unit = { kind: 'char', raw: c }; i++; } else { unit = { kind: c === '{' ? 'brace' : 'paren', open: c, inner: group[0], raw: tex.slice(i, group[1]) }; i = group[1]; }
    } else if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(tex[i + 1] ?? ''))) {
      const number = /^[0-9]*\.?[0-9]+/.exec(tex.slice(i))[0];
      unit = { kind: 'atom', raw: number };
      i += number.length;
    } else if (/[A-Za-z]/.test(c)) {
      unit = { kind: 'atom', raw: c };
      i++;
    } else {
      unit = { kind: c === ' ' ? 'space' : 'char', raw: c };
      i++;
    }
    // Sub- and superscripts belong to the unit before them and are left as written.
    while (tex[i] === '_' || tex[i] === '^') {
      const start = i;
      i++;
      if (tex[i] === '{') i = braceGroup(tex, i)[1];
      else if (tex[i] === '\\') i += 1 + /^\\([A-Za-z]+|.)/.exec(tex.slice(i))[1].length;
      else i++;
      unit.raw += tex.slice(start, i);
      unit.scripted = true;
    }
    out.push(unit);
  }
  return out;
}

// LaTeX of a unit with fractions converted inside it (but not in scripts or text arguments).
function convertUnit(unit) {
  if (unit.kind === 'command' && unit.args.length && !TEXT_ARGS.has(unit.name)) {
    const scripts = unit.raw.slice(unit.raw.length - scriptPart(unit.raw).length);
    const optional = unit.name === 'sqrt' && /^\\sqrt\s*\[/.test(unit.raw) ? unit.raw.match(/^\\sqrt\s*(\[[^\]]*\])/)[1] : '';
    return `\\${unit.name}${optional}${unit.args.map(arg => `{${slashToFrac(arg)}}`).join('')}${scripts}`;
  }
  if (unit.kind === 'paren' || unit.kind === 'brace') {
    const scripts = scriptPart(unit.raw);
    const body = unit.raw.slice(0, unit.raw.length - scripts.length);
    const inner = slashToFrac(unit.inner);
    if (unit.kind === 'brace') return `{${inner}}${scripts}`;
    const close = OPEN[unit.open];
    if (inner.includes('\\frac') && !body.startsWith('\\left')) return `\\left${unit.open}${inner}\\right${close}${scripts}`;
    return `${unit.open}${inner}${close}${scripts}`;
  }
  return unit.raw;
}

// The trailing _… / ^… of a unit's raw LaTeX.
function scriptPart(raw) {
  let i = raw.length;
  let tail = '';
  // Walk scripts from the end: crude but enough for one or two trailing scripts.
  const match = /((?:[_^](?:\{(?:[^{}]|\{[^{}]*\})*\}|\\[A-Za-z]+|.))+)$/.exec(raw);
  if (match) tail = match[1];
  return i ? tail : '';
}

// Operand text for a fraction: outer parentheses or brackets around the whole operand go.
function operand(parts) {
  if (parts.length === 1 && parts[0].kind === 'paren' && !parts[0].scripted) return slashToFrac(parts[0].inner);
  return parts.map(convertUnit).join('');
}

const isName = unit => unit && ((unit.kind === 'atom' && /[A-Za-z]/.test(unit.raw)) || unit.kind === 'command');

export function slashToFrac(tex) {
  if (!tex.includes('/')) return tex;
  const list = units(tex);
  // Group units into operands, then fold "a / b" left to right.
  const items = [];
  for (let k = 0; k < list.length; k++) {
    const unit = list[k];
    const last = items.at(-1);
    // \Delta C is one quantity; f(t), \mathrm{SE}(\beta_1), p(1-p) are applications.
    if (last && last.parts.at(-1).kind === 'command' && last.parts.at(-1).name === 'Delta' && unit.kind !== 'char') { last.parts.push(unit); continue; }
    if (last && last.parts.at(-1).kind === 'space' && last.parts.at(-2)?.name === 'Delta' && unit.kind !== 'char') { last.parts.push(unit); continue; }
    if (last && unit.kind === 'paren' && unit.open === '(' && isName(last.parts.at(-1)) && !last.parts.at(-1).scripted) { last.parts.push(unit); continue; }
    if (last && unit.kind === 'paren' && unit.open === '(' && last.parts.at(-1).kind === 'command' && last.parts.at(-1).args.length) { last.parts.push(unit); continue; }
    items.push({ parts: [unit] });
  }
  // Drop a trailing space unit from a \Delta group so "\Delta " alone stays separate.
  let out = [];
  for (let k = 0; k < items.length; k++) {
    const item = items[k];
    const isSlash = item.parts.length === 1 && item.parts[0].raw === '/';
    if (!isSlash) { out.push(item); continue; }
    // Find operands on both sides, skipping spaces.
    let left = out.length - 1;
    while (left >= 0 && out[left].parts.length === 1 && out[left].parts[0].kind === 'space') left--;
    let right = k + 1;
    while (right < items.length && items[right].parts.length === 1 && items[right].parts[0].kind === 'space') right++;
    const leftItem = out[left];
    const rightItem = items[right];
    const usable = item => item && !(item.parts.length === 1 && item.parts[0].kind === 'char');
    if (!usable(leftItem) || !usable(rightItem)) { out.push(item); continue; }
    const fraction = { parts: [{ kind: 'frac', raw: `\\frac{${leftItem.fracText ?? operand(leftItem.parts)}}{${operand(rightItem.parts)}}` }], fracText: undefined };
    out = out.slice(0, left);
    out.push(fraction);
    k = right;
  }
  return out.map(item => item.parts.map(part => (part.kind === 'frac' ? part.raw : convertUnit(part))).join('')).join('');
}
