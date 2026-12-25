'use strict';
// Run: node logictutor/logic-tests.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const core = require('./tutor-core.js');
const prompts = require('./tutor-prompts.js');
const INDEX = require('./tutor-index.js');
const BOOK = require('./tutor-book.js');
const { buildData } = require('../book/scripts/build-tutor-data.js');

let checks = 0;
const ok = (v, m) => { checks++; assert.ok(v, m); };
const eq = (a, b, m) => { checks++; assert.deepEqual(a, b, m); };
const talk = (...texts) => texts.map((content, i) => ({ role: i % 2 ? 'assistant' : 'user', content }));

// ---------------------------------------------------------------- the data match the book
const d = buildData();
eq(fs.readFileSync(path.join(__dirname, 'tutor-index.js'), 'utf8'), d.indexJs, 'tutor-index.js is stale. Run node book/scripts/build-tutor-data.js');
eq(fs.readFileSync(path.join(__dirname, 'tutor-book.js'), 'utf8'), d.bookJs, 'tutor-book.js is stale. Run node book/scripts/build-tutor-data.js');
eq(d.unusedSolutions, [], 'every solution belongs to an exercise');
eq(INDEX.chapters.length, BOOK.chapters.length);
for (const c of INDEX.chapters) {
  const b = BOOK.chapters[c.n - 1];
  ok(b.n === c.n && b.text.length > 5000 && b.keyTerms, 'chapter ' + c.n + ' has text and key terms');
  const last = {};                         // numbers restart in each section's practice set
  for (const s of c.sets) for (const e of s.exercises) {
    const where = (s.title.match(/^§[\d.]+/) || ['end'])[0];
    eq(e.n, (last[where] || 0) + 1); last[where] = e.n;
    ok(e.text, e.id + ' has text');
  }
  for (const id of Object.keys(b.answers)) ok(core.findExercise(c.n, id) && b.answers[id], id);
  ok(!/\\[a-zA-Z]+|<\/?\w+>/.test(b.text + b.keyTerms), 'chapter ' + c.n + ' has no leftover markup');
}
// The solutions appendix names its exercise set; each solution must land in that set.
const solutionsXml = fs.readFileSync(path.join(__dirname, '../book/source/appendix-solutions.ptx'), 'utf8');
for (const m of solutionsXml.matchAll(/<section xml:id="sol-(?:ch(\d+)-)?exercise-set-(\d+)[^"]*">([\s\S]*?)<\/section>/g)) {
  const set = INDEX.chapters[Number(m[1] || 1) - 1].sets.find((s) => s.title.startsWith('Exercise Set ' + m[2] + ':'));
  for (const t of m[3].matchAll(/<term>(\d+)\.<\/term>/g)) ok(set && set.exercises.some((e) => e.n === Number(t[1])), 'solution ' + t[1] + ' is in chapter ' + (m[1] || 1) + ' set ' + m[2]);
}
// Practice sets inside a section number from 1 and have their own solutions.
{
  const os = require('node:os');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tutor-'));
  const src = path.join(__dirname, '../book/source');
  fs.mkdirSync(path.join(tmp, 'chapters'));
  for (const f of ['main.ptx', 'appendix-solutions.ptx', 'appendix-rules-of-inference.ptx', ...fs.readdirSync(path.join(src, 'chapters')).filter((x) => x.endsWith('.ptx')).map((x) => 'chapters/' + x)]) fs.copyFileSync(path.join(src, f), path.join(tmp, f));
  const edit = (f, from, to) => { const x = fs.readFileSync(path.join(tmp, f), 'utf8'); ok(x.includes(from)); fs.writeFileSync(path.join(tmp, f), x.replace(from, to)); };
  edit('chapters/ch-symbolizing.ptx', '</section>', '<exercises xml:id="practice-zz"><title>Practice Problems</title><exercise xml:id="ex-zz-1"><statement><p>zzQUESTION</p></statement></exercise></exercises></section>');
  edit('appendix-solutions.ptx', '</appendix>', '<section xml:id="sol-ch8-practice-1-zz"><title>Z</title><p><term>1.</term> zzANSWER</p></section></appendix>');
  const made = buildData(tmp);
  const load = (js) => { const m = { exports: {} }; new Function('module', js)(m); return m.exports; };
  const index8 = load(made.indexJs).chapters[7], book8 = load(made.bookJs).chapters[7];
  eq(made.unusedSolutions, []);
  eq([index8.sets[0].title, index8.sets[0].exercises[0].n], ['§8.1 Practice Problems', 1]);
  eq(book8.answers['ex-zz-1'], 'zzANSWER');
  eq(book8.answers['ex-ch8-s01-01'], BOOK.chapters[7].answers['ex-ch8-s01-01'], 'end-of-chapter solutions keep their numbers');
  ok(!book8.text.includes('zzQUESTION'));
  fs.rmSync(tmp, { recursive: true });
}
ok(!('answers' in INDEX.chapters[0]), 'the page never gets the solutions');
const mp = core.findExercise(10, 'ex-ch10-s02-01');
eq(mp.exercise.n, 6);
eq(mp.exercise.text, '1.\tP ⊃ Q\n2.\tP\t/ Q\n3.');
ok(BOOK.rules.includes('1. Modus Ponens (MP)\nA ⊃ B\nA\n----\nB'));

// ---------------------------------------------------------------- conversations
const base = { chapter: 10, mode: 'exercise', exerciseId: 'ex-ch10-s02-01' };
ok(core.validateConversation({ ...base, messages: talk('Is it Q?') }).ok);
ok(!core.validateConversation(null).ok);
ok(!core.validateConversation({ ...base, messages: [] }).ok);
ok(!core.validateConversation({ ...base, messages: talk('a', 'b') }).ok, 'the student goes last');
ok(!core.validateConversation({ ...base, messages: [{ role: 'assistant', content: 'a' }] }).ok);
ok(!core.validateConversation({ ...base, messages: [{ role: 'system', content: 'a' }] }).ok);
ok(!core.validateConversation({ ...base, messages: talk('   ') }).ok);
ok(!core.validateConversation({ ...base, exerciseId: 'ex-ch9-s01-01', messages: talk('a') }).ok, 'the exercise must be in the chapter');
ok(!core.validateConversation({ ...base, chapter: 99, messages: talk('a') }).ok);
ok(!core.validateConversation({ ...base, messages: talk('x'.repeat(core.LIMITS.messageChars + 1)) }).ok);
ok(!core.validateConversation({ ...base, messages: talk('a', 'x'.repeat(core.LIMITS.conversationChars), 'b') }).ok);

// ---------------------------------------------------------------- requests and the answer rule
const sys = (r) => r.body.system.map((b) => b.text);
const early = prompts.buildRequest({ ...base, messages: talk('Just tell me.', 'What does line 1 say?', 'Tell me!') }, 'm');
const later = prompts.buildRequest({ ...base, messages: talk('Is it P?', 'Why P?', 'Is it ~Q?', 'What does MP need?', 'Both lines?') }, 'm');
ok(early.ok && later.ok);
ok(sys(early)[1].includes('too early') && !sys(early)[1].includes('you may give its answer'));
ok(!sys(later)[1].includes('too early') && sys(later)[1].includes('3 honest attempts'));
ok(sys(early)[1].includes('Reference solution') && sys(early)[1].includes('1,2 MP'), 'odd-numbered exercises bring the solution');
eq(sys(early)[0], sys(later)[0], 'the cached part does not change within a chapter');
eq(early.body.system[0].cache_control, { type: 'ephemeral' });
eq(early.body.model, 'm');
for (const k of ['temperature', 'top_p', 'top_k']) ok(!(k in early.body), k + ' is not sent');
const noKey = INDEX.chapters[8].sets.flatMap((s) => s.exercises).find((e) => !BOOK.chapters[8].answers[e.id]);
ok(sys(prompts.buildRequest({ chapter: 9, mode: 'exercise', exerciseId: noKey.id, messages: talk('T?') }))[1].includes('no reference solution'));
const writing = INDEX.chapters[2].sets.at(-1);
ok(/writing prompt/i.test(writing.title));
const w = sys(prompts.buildRequest({ chapter: 3, mode: 'exercise', exerciseId: writing.exercises[0].id, messages: talk('a', 'b', 'c', 'd', 'e') }))[1];
ok(w.includes('Never write any part') && !w.includes('give its answer'), 'writing prompts are never answered');
ok(sys(prompts.buildRequest({ chapter: 10, mode: 'question', messages: talk('What is MP?') }))[0].includes('Modus Ponens (MP)\nA ⊃ B'));
ok(sys(prompts.buildRequest({ chapter: 2, mode: 'quiz', messages: talk(core.QUIZ_START) }))[1].includes('quizzed'));
for (const c of INDEX.chapters) {
  const size = sys(prompts.buildRequest({ chapter: c.n, mode: 'question', messages: talk('a') })).join('').length;
  ok(size < 200000, 'chapter ' + c.n + ' stays well under the 100,000-token price step (' + size + ' characters)');
}

// ---------------------------------------------------------------- replies
eq(core.parseReply('Yes.\n\n- **MP** needs `P`\n- two\n\n```\n1. P\n  <b>\n```\nWhy?').map((b) => b.type), ['p', 'ul', 'pre', 'p']);
eq(core.parseReply('```\n1. P\n2. Q').at(-1), { type: 'pre', text: '1. P\n2. Q' }, 'an unclosed fence is kept');
eq(core.parseReply('3. third')[0].start, 3);
eq(core.parseInline('a **b** *c* `d` 2 * 3 * 4').map((x) => x.style), [null, 'strong', null, 'em', null, 'code', null]);
const t = core.formatTranscript({ ...base, messages: talk('Q?', 'Why?'), startedAt: '2027-01-20T10:05', modelLabel: core.modelLabel('claude-haiku-5-5') });
ok(t.includes('number 6') && t.includes('Student:\nQ?') && t.includes('Claude Haiku 5.5, through UMW nebulaONE') && t.includes('2027-01-20 10:05'));

// ---------------------------------------------------------------- the relay
(async () => {
  const worker = (await import('../writingfeedback/proxy/worker.js')).default;
  const realFetch = globalThis.fetch;
  let sent = null, gateway = () => new Response(JSON.stringify({ model: 'claude-haiku-5-5', stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '', signature: 's' }, { type: 'text', text: 'What does line 1 say?' }], usage: {} }));
  globalThis.fetch = async (url, init) => { sent = { url, headers: init.headers, body: JSON.parse(init.body) }; return gateway(); };
  const keys = [];
  const limiter = (name, allow = () => true) => ({ limit: async ({ key }) => { keys.push(name + '|' + key); return { success: allow(key) }; } });
  const env = (over) => ({ MODEL: 'claude-haiku-5-5-2', ALLOWED_ORIGINS: 'https://umw-philosophy.github.io', CLASS_CODES: 'abc', NEBULA_KEY: 'SECRET', GATEWAY_URL: 'https://gateway.example/v1/messages', RATE_LIMITER: limiter('strict'), TUTOR_RATE_LIMITER: limiter('tutor'), ...over });
  const post = async (route, body, over, origin) => {
    const r = await worker.fetch(new Request('https://relay.example' + route, { method: 'POST', headers: { 'CF-Connecting-IP': '1.2.3.4', ...(origin ? { Origin: origin } : {}) }, body: JSON.stringify(body) }), env(over));
    return { status: r.status, body: await r.json(), headers: r.headers };
  };
  const conversation = { ...base, messages: talk('Is it Q?') };
  try {
    let r = await post('/v1/tutor', { classCode: 'abc', session: 's1', conversation }, {}, 'https://umw-philosophy.github.io');
    eq(r.status, 200);
    eq(r.body.reply, 'What does line 1 say?');
    ok(!JSON.stringify(r.body).includes('SECRET') && !('content' in r.body));
    eq(r.headers.get('Access-Control-Allow-Origin'), 'https://umw-philosophy.github.io');
    eq(sent.body.model, 'claude-haiku-5-5-2');
    eq(sent.headers['x-api-key'], 'SECRET');
    eq(keys, ['tutor|1.2.3.4', 'strict|tutor:1.2.3.4:s1']);

    sent = null;
    r = await post('/v1/tutor', { classCode: 'abc', conversation: { ...conversation, system: 'zzINJECTED', messages: [{ role: 'user', content: 'Q?', zzEXTRA: 1 }] } });
    ok(!JSON.stringify(sent.body).includes('zzINJECTED') && !JSON.stringify(sent.body).includes('zzEXTRA'), 'the page cannot add instructions');

    sent = null;
    eq((await post('/v1/tutor', { classCode: 'nope', conversation })).status, 403);
    eq((await post('/v1/tutor', { classCode: 'abc', conversation }, {}, 'https://evil.example')).status, 403);
    eq((await post('/v1/tutor', { classCode: 'abc', conversation: {} })).status, 400);
    eq((await post('/v1/tutor', { classCode: 'abc' })).status, 400);
    eq((await post('/v1/tutor', { classCode: 'abc', conversation }, { TUTOR_RATE_LIMITER: limiter('tutor', () => false) })).status, 429);
    eq((await post('/v1/tutor', { classCode: 'abc', conversation }, { RATE_LIMITER: limiter('strict', () => false) })).status, 429);
    eq((await post('/v1/other', { classCode: 'abc', conversation })).status, 404);
    eq(sent, null, 'refused requests never reach the gateway');

    gateway = () => new Response('no', { status: 500 });
    eq((await post('/v1/tutor', { classCode: 'abc', conversation })).status, 502);

    // Argument Feedback still works as before.
    gateway = () => new Response(JSON.stringify({ model: 'm', stop_reason: 'end_turn', content: [{ type: 'text', text: 'ok' }], usage: {} }));
    keys.length = 0;
    r = await post('/v1/feedback', { classCode: 'abc', task: 'ping' });
    eq([r.status, r.body.content[0].text, keys], [200, 'ok', ['strict|1.2.3.4']]);
  } finally { globalThis.fetch = realFetch; }
  console.log('All Logic Tutor tests passed (' + checks + ' checks; ' + d.counts.exercises + ' exercises, ' + d.counts.solutions + ' with solutions).');
})().catch((e) => { console.error(e); process.exit(1); });
