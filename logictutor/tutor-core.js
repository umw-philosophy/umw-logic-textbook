/*
 * tutor-core.js
 * Everything in the Logic Tutor that does not need the model: the shape and
 * limits of a conversation, the rule for when an answer may be given, turning
 * a reply into safe blocks for the page, and the exported conversation.
 * No DOM access; runs in the browser, in the relay, and in Node (see logic-tests.js).
 */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./tutor-index.js'));
  else root.TutorCore = factory(root.TutorIndex);
})(typeof self !== 'undefined' ? self : this, function (INDEX) {
  'use strict';

  const LIMITS = {
    messageChars: 3000,        // one student message
    conversationChars: 40000,  // all messages together; the relay takes 60 KB
    turns: 81,                 // student and tutor messages together
    attemptsBeforeAnswer: 3,   // honest attempts before the tutor may give an answer
  };

  const MODES = [
    { id: 'question', label: 'Ask a question about the chapter', placeholder: 'What would you like to understand?' },
    { id: 'exercise', label: 'Work on an exercise from the book', placeholder: 'Start with your own attempt, or say where you are stuck.' },
    { id: 'quiz', label: 'Quiz me on the chapter', placeholder: 'Your answer' },
  ];
  const QUIZ_START = 'Please quiz me on this chapter.';

  // The companion tools, by chapter. Paths are relative to logictutor/.
  const TOOLS = [
    { name: 'Reconstruction editor', path: '../reconstructioneditor/', chapters: [1, 2] },
    { name: 'Venn diagram checker', path: '../vennchecker/', chapters: [6, 7] },
    { name: 'Truth table checker', path: '../truthtablechecker/', chapters: [9] },
    { name: 'Proof checker', path: '../proofchecker/Accessiblev1/', chapters: [10, 11, 12] },
    { name: 'Probability practice', path: '../probabilitychecker/', chapters: [14] },
    { name: 'Statistics practice', path: '../statisticschecker/', chapters: [15] },
  ];
  const toolFor = (chapter) => TOOLS.find((t) => t.chapters.includes(chapter)) || null;

  const chapterOf = (n) => INDEX.chapters.find((c) => c.n === n) || null;
  function findExercise(chapter, id) {
    const c = chapterOf(chapter);
    if (!c) return null;
    for (const set of c.sets) {
      const exercise = set.exercises.find((e) => e.id === id);
      if (exercise) return { set, exercise, writing: /writing prompt/i.test(set.title) };
    }
    return null;
  }

  // ---------------------------------------------------------------- the conversation
  // { chapter, mode, exerciseId, messages: [{ role: 'user' | 'assistant', content }] }
  // Messages alternate, starting and ending with the student.
  function validateConversation(p) {
    const errors = [];
    const c = p && typeof p === 'object' ? p : {};
    if (!chapterOf(c.chapter)) errors.push('Choose a chapter.');
    if (!MODES.some((m) => m.id === c.mode)) errors.push('Choose what you want to do.');
    if (c.mode === 'exercise' && !findExercise(c.chapter, c.exerciseId)) errors.push('Choose an exercise.');
    const ms = Array.isArray(c.messages) ? c.messages : [];
    if (!ms.length) errors.push('Write a message first.');
    let total = 0;
    ms.forEach((m, i) => {
      const role = i % 2 ? 'assistant' : 'user';
      if (!m || m.role !== role || typeof m.content !== 'string' || !m.content.trim()) { if (!errors.includes('The conversation is out of order.')) errors.push('The conversation is out of order.'); return; }
      total += m.content.length;
      if (role === 'user' && m.content.length > LIMITS.messageChars) errors.push('A message is longer than ' + LIMITS.messageChars + ' characters.');
    });
    if (ms.length && ms.length % 2 === 0) errors.push('The last message must be yours.');
    if (total > LIMITS.conversationChars || ms.length > LIMITS.turns) errors.push('This conversation has reached its length limit. Save it if you need it, then start a new one.');
    return { ok: errors.length === 0, errors };
  }

  // The tutor may give an answer only after several honest attempts. Whether an
  // attempt is honest is the model's judgment; this count is a floor under it,
  // which the relay works out for itself.
  function answerMayBeGiven(messages) {
    return messages.filter((m) => m.role === 'user').length >= LIMITS.attemptsBeforeAnswer;
  }

  // ---------------------------------------------------------------- replies as blocks
  // inline: [{ text, style: null | 'strong' | 'em' | 'code' }]
  function parseInline(s) {
    const out = [];
    const re = /\*\*([^*\n]+)\*\*|`([^`\n]+)`|(?<![\w*])\*([^\s*](?:[^*\n]*[^\s*])?)\*(?![\w*])/g;
    let last = 0, m;
    while ((m = re.exec(s))) {
      if (m.index > last) out.push({ text: s.slice(last, m.index), style: null });
      out.push(m[1] !== undefined ? { text: m[1], style: 'strong' } : m[2] !== undefined ? { text: m[2], style: 'code' } : { text: m[3], style: 'em' });
      last = re.lastIndex;
    }
    if (last < s.length) out.push({ text: s.slice(last), style: null });
    return out;
  }

  // blocks: { type: 'p', lines: [inline] } | { type: 'pre', text } | { type: 'ul' | 'ol', start, items: [inline] }
  function parseReply(text) {
    const blocks = [];
    let cur = null, fence = null;
    const close = () => { cur = null; };
    for (const raw of String(text || '').replace(/\r\n?/g, '\n').split('\n')) {
      if (/^\s*```/.test(raw)) {
        if (fence) { blocks.push({ type: 'pre', text: fence.join('\n') }); fence = null; } else { close(); fence = []; }
        continue;
      }
      if (fence) { fence.push(raw); continue; }
      const line = raw.trim();
      if (!line) { close(); continue; }
      let m;
      if ((m = line.match(/^#{1,6}\s+(.*)$/))) { close(); blocks.push({ type: 'p', lines: [[{ text: m[1].replace(/\*\*/g, ''), style: 'strong' }]] }); continue; }
      if ((m = line.match(/^[-*•]\s+(.*)$/))) {
        if (!cur || cur.type !== 'ul') { cur = { type: 'ul', items: [] }; blocks.push(cur); }
        cur.items.push(parseInline(m[1])); continue;
      }
      if ((m = line.match(/^(\d{1,3})[.)]\s+(.*)$/))) {
        if (!cur || cur.type !== 'ol') { cur = { type: 'ol', start: Number(m[1]), items: [] }; blocks.push(cur); }
        cur.items.push(parseInline(m[2])); continue;
      }
      if (!cur || cur.type !== 'p') { cur = { type: 'p', lines: [] }; blocks.push(cur); }
      cur.lines.push(parseInline(line));
    }
    if (fence && fence.length) blocks.push({ type: 'pre', text: fence.join('\n') });
    return blocks;
  }

  // ---------------------------------------------------------------- the exported conversation
  function formatTranscript(s) {
    const c = chapterOf(s.chapter);
    const found = s.mode === 'exercise' ? findExercise(s.chapter, s.exerciseId) : null;
    const lines = ['Logic Tutor conversation', 'Chapter ' + s.chapter + ': ' + (c ? c.title : '')];
    if (found) lines.push(found.set.title + ', number ' + found.exercise.n, found.exercise.text);
    if (s.startedAt) lines.push('Started: ' + s.startedAt.replace('T', ' '));
    lines.push('Answered by: ' + (s.modelLabel || 'a language model'), '');
    for (const m of s.messages) lines.push((m.role === 'user' ? 'Student' : 'Tutor') + ':', m.content, '');
    return lines.join('\n').trimEnd() + '\n';
  }

  function modelLabel(model) {
    const m = /claude-haiku-(\d+)-(\d+)/.exec(model || '');
    return (m ? 'Claude Haiku ' + m[1] + '.' + m[2] : model || 'a language model') + ', through UMW nebulaONE';
  }

  return { LIMITS, MODES, QUIZ_START, TOOLS, toolFor, chapterOf, findExercise, validateConversation, answerMayBeGiven, parseInline, parseReply, formatTranscript, modelLabel };
});
