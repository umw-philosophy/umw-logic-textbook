#!/usr/bin/env node
'use strict';
/*
 * build-tutor-data.js
 * Reads the chapters, exercises, and Selected Solutions from the PreTeXt source
 * and writes the data files the Logic Tutor uses:
 *   logictutor/tutor-index.js  chapter titles and exercises (loaded by the page)
 *   logictutor/tutor-book.js   chapter text, key terms, rules, and solutions (loaded by the relay only)
 *
 * Run from anywhere:  node book/scripts/build-tutor-data.js
 * Check only:         node book/scripts/build-tutor-data.js --check   (exit 1 if the files are stale)
 * After the book changes, run it and redeploy the relay.
 */
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const SOURCE = path.join(ROOT, 'book', 'source');
let source = SOURCE;                       // the tests build from a copy
const OUT = path.join(ROOT, 'logictutor');
const RULES_FILE = 'appendix-rules-of-inference.ptx';
const SOLUTIONS_FILE = 'appendix-solutions.ptx';

// ---------------------------------------------------------------- XML
const ENTITIES = { quot: '"', amp: '&', lt: '<', gt: '>', apos: "'", nbsp: ' ', mdash: '—', ndash: '–', hellip: '…' };
const decode = (s) => s.replace(/&(#x?[0-9a-fA-F]+|\w+);/g, (m, e) => {
  if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
  return ENTITIES[e] !== undefined ? ENTITIES[e] : m;
});

// A small parser for the well-formed XML in the book source.
function parseXml(xml, file) {
  const root = { tag: '#root', attrs: {}, kids: [] };
  const stack = [root];
  const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<(\/?)([\w:-]+)((?:\s+[\w:-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  let m, end = 0;
  while ((m = re.exec(xml))) {
    if (m.index !== end) throw new Error(file + ': cannot read the XML near “' + xml.slice(end, end + 60) + '”');
    end = re.lastIndex;
    const top = stack[stack.length - 1];
    if (m[6] !== undefined) top.kids.push(decode(m[6]));
    else if (m[1] !== undefined) top.kids.push(m[1]);
    else if (m[3]) {
      if (m[2]) {
        if (top.tag !== m[3]) throw new Error(file + ': </' + m[3] + '> closes <' + top.tag + '>');
        stack.pop();
      } else {
        const node = { tag: m[3], attrs: {}, kids: [] };
        for (const a of m[4].matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) node.attrs[a[1]] = decode(a[2] !== undefined ? a[2] : a[3]);
        top.kids.push(node);
        if (!m[5]) stack.push(node);
      }
    }
  }
  if (end !== xml.length || stack.length !== 1) throw new Error(file + ': the XML ends early');
  return root;
}
const readXml = (rel) => parseXml(fs.readFileSync(path.join(source, rel), 'utf8'), rel);
const elements = (node) => node.kids.filter((k) => typeof k === 'object');
const child = (node, tag) => elements(node).find((k) => k.tag === tag);
function find(node, tag, out = []) {
  for (const k of elements(node)) { if (k.tag === tag) out.push(k); find(k, tag, out); }
  return out;
}

// ---------------------------------------------------------------- text
const LATEX = [
  [/\{\\text\{\\textasciitilde\}\}|\\text\{\\textasciitilde\}|\{\\sim\}|\\textasciitilde|\\sim(?![a-z])|\\lnot/g, '~'],
  [/\\mathcal\{(\w)\}/g, '$1'], [/\\text\{([^{}]*)\}/g, '$1'], [/\\overline\{([^{}]*)\}|\\bar\{([^{}]*)\}/g, 'mean($1$2)'],
  [/\\sqrt\{([^{}]*)\}/g, '√($1)'], [/\\d?frac\{([^{}]*)\}\{([^{}]*)\}/g, '($1)/($2)'],
  [/\\supset/g, '⊃'], [/\\vee|\\lor/g, '∨'], [/\\cdot|\\land/g, '·'], [/\\equiv/g, '≡'], [/\\therefore/g, '∴'],
  [/\\Leftrightarrow/g, '⇔'], [/\\times/g, '×'], [/\\approx/g, '≈'], [/\\pm/g, '±'], [/\\leq?(?![a-z])/g, '≤'], [/\\geq?(?![a-z])/g, '≥'],
  [/\\pi/g, 'π'], [/\\l?dots/g, '…'], [/\\mid/g, '|'], [/\\[bB]ig+[lr]?/g, ''], [/\\q?quad/g, ' '], [/\\([%$#&_])/g, '$1'], [/\\[,;:! ]/g, ' '], [/[{}]/g, ''],
];
const unknownLatex = new Set();
function math(tex) {
  const t = LATEX.reduce((s, [re, sym]) => s.replace(re, sym), tex).replace(/\s+/g, ' ').trim();
  for (const m of t.matchAll(/\\[a-zA-Z]+/g)) unknownLatex.add(m[0]);
  return t;
}
const rawText = (node) => node.kids.map((k) => (typeof k === 'string' ? k : rawText(k))).join('');

const labels = new Map();                  // xml:id -> "Chapter 3", "§2.4", …
const EMPTY = { nbsp: ' ', mdash: '—', ndash: '–', ellipsis: '…' };
function inline(node) {
  if (typeof node === 'string') return node;
  if (EMPTY[node.tag]) return EMPTY[node.tag];
  if (node.tag === 'm') return math(rawText(node));
  if (node.tag === 'xref') return node.kids.length ? node.kids.map(inline).join('') : labels.get(node.attrs.ref) || 'another part of the book';
  const s = node.kids.map(inline).join('');
  if (node.tag === 'q') return '“' + s + '”';
  if (node.tag === 'sq') return '‘' + s + '’';
  if (node.tag === 'fn') return ' (Note: ' + s.trim() + ')';
  return s;
}
const tidy = (s) => s.replace(/\s+/g, ' ').trim();
const titleOf = (node) => { const t = child(node, 'title'); return t ? tidy(inline(t)) : ''; };

const BLOCKS = new Set(['p', 'ul', 'ol', 'dl', 'table', 'tabular', 'figure', 'image', 'blockquote', 'me', 'md', 'example', 'definition', 'principle',
  'exploration', 'paragraphs', 'statement', 'solution', 'introduction', 'conclusion', 'exercise', 'section', 'caption', 'description', 'exercisegroup', 'subsection', 'sidebyside', 'stack']);
const SKIP = new Set(['title', 'latex-image', 'shortdescription', 'idx']);

// Renders a node as lines of plain text; blocks are separated by newlines.
function block(node) {
  if (typeof node === 'string') return tidy(node);
  if (SKIP.has(node.tag)) return '';
  const inner = () => {
    const out = [];
    let run = '';
    const flush = () => { const t = tidy(run); if (t) out.push(t); run = ''; };
    for (const k of node.kids) {
      if (typeof k === 'object' && SKIP.has(k.tag)) continue;
      if (typeof k === 'object' && BLOCKS.has(k.tag)) { flush(); const b = block(k); if (b) out.push(b); } else run += inline(k);
    }
    flush();
    return out.join('\n');
  };
  const title = titleOf(node);
  switch (node.tag) {
    case 'me': case 'md': return '  ' + math(rawText(node));
    case 'tabular':
      return elements(node).filter((r) => r.tag === 'row')
        .map((r) => elements(r).map((c) => tidy(c.kids.map(inline).join(''))).join('\t').trimEnd() +
          (elements(r).some((c) => c.attrs.bottom) ? '\n----' : '')).filter(Boolean).join('\n');   // cells are separated by tabs; ---- is a rule under the row, as between premises and conclusion
    case 'ul': case 'ol': case 'dl':
      return elements(node).filter((k) => k.tag === 'li')
        .map((li, i) => (node.tag === 'ol' ? i + 1 + '. ' : '- ') + (titleOf(li) ? titleOf(li) + ': ' : '') + block(li)).join('\n');
    case 'image': { const d = child(node, 'description') || child(node, 'shortdescription'); return d ? '[Figure: ' + tidy(rawText(d)) + ']' : ''; }
    case 'solution': return 'Solution: ' + inner();
    case 'li': return inner();
    default: {
      const body = inner();
      return title ? title + '\n' + body : body;
    }
  }
}

// ---------------------------------------------------------------- the book
function chapterFiles() {
  const main = fs.readFileSync(path.join(source, 'main.ptx'), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
  return [...main.matchAll(/<xi:include\s+href="(chapters\/[^"]+\.ptx)"/g)].map((m) => m[1]);
}

// Selected Solutions, keyed chapter.set.number. Numbers run through all the
// end-of-chapter sets (set "end") and restart in each section's practice set
// (set = the section's number, from ids like sol-ch3-practice-2-validity).
// Chapter 1's section ids have no "ch1".
function readSolutions() {
  const out = new Map();
  for (const sec of elements(child(readXml(SOLUTIONS_FILE), 'appendix')).filter((k) => k.tag === 'section')) {
    const chapter = Number((sec.attrs['xml:id'].match(/^sol-ch(\d+)-/) || [, 1])[1]);
    const practice = sec.attrs['xml:id'].match(/^sol-(?:ch\d+-)?practice-(\d+)-/);
    const prefix = chapter + '.' + (practice ? practice[1] : 'end') + '.';
    let key = null;
    for (const k of elements(sec)) {
      if (k.tag === 'title') continue;
      const first = elements(k)[0];
      const n = k.tag === 'p' && first && first.tag === 'term' && /^\s*(\d+)\.\s*$/.exec(rawText(first));
      let text = block(k);
      if (n) { key = prefix + n[1]; text = text.replace(/^\d+\.\s*/, ''); if (out.has(key)) throw new Error('Two solutions for ' + key); out.set(key, ''); }
      if (key && text) out.set(key, (out.get(key) + '\n' + text).trim());
    }
  }
  return out;
}

function umd(globalName, header, data) {
  return `/*
 * ${header}
 * GENERATED by book/scripts/build-tutor-data.js from the PreTeXt source. Do not edit by hand.
 */
(function (root, data) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = data;
  else root.${globalName} = data;
})(typeof self !== 'undefined' ? self : this, ${JSON.stringify(data, null, 1)});
`;
}

function buildData(from = SOURCE) {
  source = from;
  labels.clear(); unknownLatex.clear();
  const docs = chapterFiles().map((rel) => child(readXml(rel), 'chapter'));
  docs.forEach((ch, i) => {
    labels.set(ch.attrs['xml:id'], 'Chapter ' + (i + 1));
    elements(ch).filter((k) => k.tag === 'section').forEach((s, j) => { if (s.attrs['xml:id']) labels.set(s.attrs['xml:id'], '§' + (i + 1) + '.' + (j + 1)); });
  });
  const rulesDoc = child(readXml(RULES_FILE), 'appendix');
  labels.set(rulesDoc.attrs['xml:id'], 'the rules of inference appendix');
  const solutions = readSolutions();
  const unused = new Set(solutions.keys());

  const index = [], book = [];
  docs.forEach((ch, i) => {
    const n = i + 1;
    const parts = [];
    let keyTerms = '', s = 0;
    const sets = [], answers = {};
    // An <exercises> division holds exercisegroups, or exercises directly. The
    // numbering runs through the whole division, as printed.
    const addSets = (division, where) => {
      const label = where === 'end' ? '' : '§' + n + '.' + where + ' ';
      const groups = elements(division).filter((x) => x.tag === 'exercisegroup');
      if (elements(division).some((x) => x.tag === 'exercise')) groups.unshift(division);
      let num = 0;
      for (const g of groups) {
        const intro = child(g, 'introduction');
        const set = { title: label + (titleOf(g) || titleOf(division) || 'Practice'), intro: intro ? block(intro) : '', exercises: [] };
        for (const e of elements(g).filter((x) => x.tag === 'exercise')) {
          num++;
          const id = e.attrs['xml:id'];
          const key = n + '.' + where + '.' + num;
          set.exercises.push({ id, n: num, text: block(child(e, 'statement') || e) });
          if (solutions.has(key)) { answers[id] = solutions.get(key); unused.delete(key); }
        }
        sets.push(set);
      }
    };
    for (const k of elements(ch)) {
      if (k.tag === 'introduction') parts.push(block(k));
      else if (k.tag === 'section') {
        s++;
        const text = block({ ...k, kids: k.kids.filter((x) => x.tag !== 'title' && x.tag !== 'exercises') });
        if (/key terms/i.test(titleOf(k))) keyTerms = text;
        else parts.push('## §' + n + '.' + s + ' ' + titleOf(k) + '\n' + text);
        for (const x of elements(k).filter((y) => y.tag === 'exercises')) addSets(x, String(s));
      } else if (k.tag === 'exercises') {
        addSets(k, 'end');
      } else if (k.tag !== 'title') parts.push(block(k));
    }
    index.push({ n, title: titleOf(ch), sets });
    book.push({ n, text: parts.filter(Boolean).join('\n\n'), keyTerms, answers });
  });
  if (unknownLatex.size) throw new Error('Math commands this script does not know: ' + [...unknownLatex].join(', '));

  const rules = elements(rulesDoc).filter((k) => k.tag === 'section').map((k) => titleOf(k) + '\n' + block({ ...k, kids: k.kids.filter((x) => x.tag !== 'title') })).join('\n\n');
  const exercises = index.flatMap((c) => c.sets.flatMap((x) => x.exercises));
  const ids = exercises.map((e) => e.id);
  const dup = ids.find((id, i) => !id || ids.indexOf(id) !== i);
  if (dup !== undefined) throw new Error('Missing or repeated exercise id: ' + dup);
  return {
    indexJs: umd('TutorIndex', 'tutor-index.js — chapter titles and exercises for the Logic Tutor page.', { chapters: index }),
    bookJs: umd('TutorBook', 'tutor-book.js — chapter text, key terms, rules, and solutions for the Logic Tutor relay.', { chapters: book, rules }),
    counts: { chapters: index.length, exercises: exercises.length, solutions: solutions.size - unused.size },
    unusedSolutions: [...unused],
  };
}

module.exports = { buildData, OUT };

if (require.main === module) {
  const d = buildData();
  const targets = [['tutor-index.js', d.indexJs], ['tutor-book.js', d.bookJs]];
  if (d.unusedSolutions.length) console.error('Solutions with no matching exercise number (left out): ' + d.unusedSolutions.join(', '));
  if (process.argv.includes('--check')) {
    const stale = targets.filter(([f, s]) => !fs.existsSync(path.join(OUT, f)) || fs.readFileSync(path.join(OUT, f), 'utf8') !== s).map(([f]) => f);
    if (stale.length) { console.error('Stale: ' + stale.join(', ') + '. Run node book/scripts/build-tutor-data.js'); process.exit(1); }
    console.log('Tutor data is up to date.');
  } else {
    fs.mkdirSync(OUT, { recursive: true });
    for (const [f, s] of targets) fs.writeFileSync(path.join(OUT, f), s);
    console.log(`Wrote tutor-index.js and tutor-book.js (${d.counts.chapters} chapters, ${d.counts.exercises} exercises, ${d.counts.solutions} with solutions).`);
  }
}
