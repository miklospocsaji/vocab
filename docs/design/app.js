// A clickable design: the data lives in this page only and starts afresh on reload.
{
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const pad = (n) => String(n).padStart(2, '0');
const date = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const time = (ms) => { const d = new Date(ms); return `${date(ms)} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const pl = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const shuffle = (a) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

const WORDS = RAW.map(([id, word, stem, lookups]) => ({ id, word, stem, lookups, translated: id in TR, status: 'new' }));
const byId = new Map(WORDS.map((w) => [w.id, w]));
const LANG = ['English', 'German', 'French', 'Spanish', 'Italian', 'Portuguese', 'Dutch', 'Hungarian'];
const DAY = 864e5, now = Date.now();
const deck = (n) => shuffle(WORDS.filter((w) => w.translated)).slice(0, n).map((w) => w.id);
const session = (ids) => ({ ids: shuffle(ids), answers: {}, ended: false });
const S = {
  later: false, auth: 'ok', view: '', fail: false, error: '',
  trajectories: [{ id: 1, name: 'English → Hungarian', from: 'English', to: 'Hungarian', words: true }, { id: 2, name: 'German for work', from: 'German', to: 'Hungarian', words: false }],
  tid: 1, editing: 0, deleting: 0, tError: '',
  sets: [], setError: '', setDelete: 0, setFrom: '',
  book: '', sort: 'last', page: 1, q: '', status: '', open: {}, sel: new Set(), confirm: '', run: null,
  up: 'idle', file: '', upMsg: '', ses: null, set: null, face: 'ask', hint: false, save: 'idle',
};
{ const ids = deck(20), s = session(ids); s.ids.slice(0, 7).forEach((id, i) => { s.answers[id] = { r: ['right', 'right', 'dont-know', 'right', 'wrong', 'right', 'right'][i], hint: i === 1 || i === 4 }; });
  S.sets = [{ id: 1, name: '20 random words', ids, at: now - DAY, ses: s }, { id: 2, name: 'Before bed', ids: deck(10), at: now - 4 * DAY, ses: null }]; }
const T = () => S.trajectories.find((t) => t.id === S.tid);
const go = (v) => { if (location.hash === '#' + v) render(); else location.hash = v; };
const mark = (text, w) => { const i = text.toLowerCase().indexOf(w.toLowerCase()); return i < 0 ? esc(text) : `${esc(text.slice(0, i))}<mark>${esc(text.slice(i, i + w.length))}</mark>${esc(text.slice(i + w.length))}`; };
const short = (t) => t.split(': ')[0];
const books = (w) => [...new Set(w.lookups.map((l) => BOOKS[l[0]]))];
const later = (html, tag = 'Later') => (S.later ? `<div class="later stack"><span class="tag">${tag}</span>${html}</div>` : '');
const confirmBox = (label, text, yes, no) => `<div class="ask" role="group" aria-label="${label}"><p>${text}</p><div class="row">${yes}${no}</div></div>`;
const bad = (m) => (m ? `<p class="msg bad" role="alert">${esc(m)}</p>` : '');

const meanings = (w) => {
  const t = TR[w.id];
  if (!t) return '<p class="quiet">Translated by the simulated run. The prototype has no sample translation for this word.</p>';
  const lemma = t.lemma && t.lemma !== w.word.toLowerCase() ? `<p>${esc(w.word)} → <b>${esc(t.lemma)}</b></p>` : '';
  return `${lemma}<ol class="means">${t.m.map(([pos, tr, hint], i) => `<li>${i + 1}. <b>${esc(tr.join(', '))}</b> <small>${pos}${hint ? `, ${esc(hint)}` : ''}</small></li>`).join('')}</ol>`;
};
const example = (w) => (TR[w.id] ? later(`<p>${TR[w.id].ex[0]}<br><span class="quiet">${TR[w.id].ex[1]}</span></p>`, 'Later: example sentences') : '');

// ---------- Pages
const V = {};
const TRAJ = { practice: 'Practice', words: 'Words', upload: 'Upload' };
const trajHead = (slim = '') => { const t = T(), pair = `${t.from} → ${t.to}`; return `<div class="head ${slim}"><a class="back" href="#home">All trajectories</a><h1>${esc(t.name)}</h1><p class="quiet">${t.name === pair ? '' : `${pair}. `}${t.words ? '4 books, 640 words, 733 lookups' : '0 books, 0 words, 0 lookups'}</p></div>`; };

V.signin = () => `<section class="welcome"><h1 style="font-size:24px">Kindle Vocab</h1><blockquote>His <mark>meticulous</mark> paperwork and notes were arrayed in front of him.</blockquote><p>Practise the words you looked up on your Kindle.</p>
  ${S.auth === 'unavailable' ? '<p class="msg bad" role="alert">Sign-in is not available right now.</p>' : ''}
  <div class="row"><a class="btn main" ${S.auth === 'unavailable' ? 'aria-disabled="true" style="opacity:.5;pointer-events:none"' : ''} href="#cognito">Sign in</a></div><p class="quiet">API: ${S.auth === 'unavailable' ? 'unavailable' : 'ok'}</p></section>`;

V.cognito = () => `<section class="cog"><div class="sheet"><h1>Sign in</h1><p class="quiet">Cognito hosts this page. Its branding settings carry the colours and round corners. These fields are a picture: nothing can be typed.</p>
  <label class="field">Email address<input id="cgu" value="reader@example.com" readonly tabindex="-1"></label><label class="field">Password<input id="cgp" value="••••••••••" readonly tabindex="-1"></label><button class="btn main" data-act="signin">Sign in</button></div></section>`;

V.home = () => `<section class="page"><h1>Trajectories</h1>${bad(S.tError)}<div class="two"><div class="stack">${S.trajectories.length ? `<ul class="items">${S.trajectories.map((t) => `<li>${S.editing === t.id
    ? `<form class="stack" data-form="rename"><label class="field">Name<input id="rename" maxlength="80" value="${esc(t.name)}"></label><div class="row"><button class="btn main">Save</button><button type="button" class="btn" data-act="edit" data-id="0">Cancel</button></div></form>`
    : `<div class="line"><div><a class="name" href="#practice" data-act="open" data-id="${t.id}">${esc(t.name)}</a><p class="quiet">${t.from} → ${t.to}</p></div><div class="row"><button class="btn small" data-act="toUpload" data-id="${t.id}">Upload</button><button class="link" data-act="edit" data-id="${t.id}">Rename</button><button class="link" data-act="del" data-id="${t.id}">Delete</button></div></div>`}
    ${S.deleting === t.id ? confirmBox('Confirm the deletion', `Delete trajectory ${esc(t.name)}? Its words, translations and practice go with it.`, `<button class="btn dont" data-act="delYes" data-id="${t.id}">Yes, delete</button>`, '<button class="btn" data-act="del" data-id="0">Cancel</button>') : ''}</li>`).join('')}</ul>` : '<p style="font:400 26px/1.35 var(--read)">No trajectories yet. Create one for each language you read in, then upload your Kindle’s words into it.</p>'}</div>
  <form class="sheet" data-form="create"><h2>New trajectory</h2><label class="field">Foreign language<select id="cfrom">${LANG.map((l) => `<option>${l}</option>`).join('')}</select></label><label class="field">Your language<select id="cto">${LANG.map((l) => `<option ${l === 'Hungarian' ? 'selected' : ''}>${l}</option>`).join('')}</select></label><label class="field">Name (optional)<input id="cname" placeholder="English → Hungarian"></label><button class="btn main">Create</button></form></div></section>`;

const setItem = (s) => { const left = s.ses && !s.ses.ended ? s.ids.length - Object.keys(s.ses.answers).length : 0; return `<li><div class="line"><div><p class="name">${esc(s.name)}</p><p class="quiet">${pl(s.ids.length, 'word')}, ${date(s.at)}${left ? '. Unfinished' : ''}</p></div><div class="row">${left ? `<button class="btn main" data-act="play" data-id="${s.id}">Continue</button>` : `<button class="btn" data-act="play" data-id="${s.id}">Practise</button>`}<button class="link" data-act="setDel" data-id="${s.id}">Delete</button></div></div>
  ${S.setDelete === s.id ? confirmBox('Confirm the deletion', `Delete practice set ${esc(s.name)}?`, `<button class="btn dont" data-act="setDelYes" data-id="${s.id}">Yes, delete</button>`, '<button class="btn" data-act="setDel" data-id="0">Cancel</button>') : ''}</li>`; };
V.practice = () => {
  const t = T(), n = t.words ? WORDS.filter((w) => w.translated).length : 0, sets = t.words ? S.sets : [];
  return `<section class="page">${trajHead()}${t.words ? later('<h2>18 words are due today</h2><p>Chosen by when you are about to forget them, from all your books.</p><div class="row"><button class="btn main" data-act="today">Practise today’s words</button></div>', 'Later: scheduled practice') : ''}
  <div class="two"><div class="stack"><h2>Practice sets</h2>${sets.length ? `<ul class="items">${sets.map(setItem).join('')}</ul>` : `<p>${n ? 'No sets yet. Create one from random translated words.' : t.words ? 'Translate some words first.' : 'No words yet. Upload a Kindle vocab.db first.'}</p>${n ? '' : `<div class="row"><a class="btn main" href="#${t.words ? 'words' : 'upload'}">${t.words ? 'Go to words' : 'Upload words'}</a></div>`}`}</div>
  <form class="sheet" data-form="set" novalidate><h2>New set</h2><p class="quiet">${n ? `Random words from your ${pl(n, 'translated word')}.` : 'Translate some words first.'}</p><label class="field">Number of words<input id="scount" type="number" inputmode="numeric" ${n ? '' : 'disabled'}></label><div class="row">${[10, 20, 30].map((k) => `<button type="button" class="btn small" data-act="count" data-v="${k}" ${n >= k ? '' : 'disabled'}>${k}</button>`).join('')}</div><label class="field">Name (optional)<input id="sname" ${n ? '' : 'disabled'} placeholder="20 random words"></label>
  ${later(`<label class="field">From<select id="sfrom"><option>All books</option>${BOOKS.map((b) => `<option>${esc(b)}</option>`).join('')}</select></label>`, 'Later: choose by book')}<button class="btn main" ${n ? '' : 'disabled'}>Create set</button>${bad(S.setError)}</form></div></section>`;
};

const found = () => {
  const q = S.q.trim().toLowerCase(), b = S.book === '' ? -1 : +S.book;
  const list = WORDS.map((w) => ({ w, ls: b < 0 ? w.lookups : w.lookups.filter((l) => l[0] === b) })).filter((x) => x.ls.length && (!S.later || ((!q || x.w.word.toLowerCase().includes(q) || (TR[x.w.id]?.m ?? []).some((m) => m[1].join(' ').includes(q))) && (!S.status || x.w.status === S.status))));
  const az = (x, y) => (x.w.word.toLowerCase() < y.w.word.toLowerCase() ? -1 : 1), last = (x, y) => y.ls[0][1] - x.ls[0][1];
  return list.sort({ last, lookups: (x, y) => y.ls.length - x.ls.length || last(x, y), az }[S.sort]);
};
const runText = () => { const r = S.run; return r.end ? `${r.ok} translated, ${r.failed} failed` : `Translating: ${r.ok + r.failed} of ${r.total}, ${r.failed} failed`; };
const openWord = (w, ls) => {
  const tr = w.translated, t = TR[w.id];
  return `<div class="sheet">${tr ? `${meanings(w)}<div class="row"><button class="btn small" data-act="again" data-id="${esc(w.id)}">Translate again</button></div>` : `<p>Not translated yet.</p><div class="row"><button class="btn main" data-act="again" data-id="${esc(w.id)}">Translate</button></div>`}
  ${example(w)}${later(`<div class="row">${[['learning', 'Keep practising'], ['known', 'I know it'], ['ignored', 'Ignore it']].map(([s, l]) => `<button class="btn small ${w.status === s ? 'main' : ''}" data-act="status" data-id="${esc(w.id)}" data-v="${s}">${l}</button>`).join('')}</div>`, 'Later: word status')}
  <ul class="sents">${ls.map((l) => { const i = w.lookups.indexOf(l), u = t && (t.use?.[i] ?? [1, t.m[0][1][0]]); return `<li><q>${l[2] ? mark(l[2], w.word) : 'No sentence stored'}</q>${tr && u ? `<p>${u[0]}. ${esc(u[1])}</p>` : ''}<p class="quiet">${esc(BOOKS[l[0]])}, ${time(l[1])}</p></li>`; }).join('')}</ul></div>`;
};
const PER = 25;
const wordsBody = () => {
  const all = found(), total = all.length, pages = Math.max(1, Math.ceil(total / PER)); S.page = Math.min(S.page, pages);
  const done = all.filter((x) => x.w.translated).length, sel = [...S.sel].map((id) => byId.get(id)), busy = S.run && !S.run.end;
  const counts = { missing: [total - done, 0], all: [total, done], selected: [sel.length, sel.filter((w) => w.translated).length] };
  const label = { missing: 'Translate missing', all: 'Translate all', selected: `Translate selected${sel.length ? ` (${sel.length})` : ''}` };
  return `<div class="stack"><p><b>${done} of ${pl(total, 'word')} translated</b></p><div class="bar" aria-hidden="true"><i style="width:${total ? (done / total) * 100 : 0}%"></i></div><div class="row">${Object.keys(counts).map((k) => `<button class="btn small" data-act="ask" data-v="${k}" ${busy || !counts[k][0] ? 'disabled' : ''}>${label[k]}</button>`).join('')}</div>
  ${S.confirm ? confirmBox('Confirm the translation', `Words to translate: ${counts[S.confirm][0]}. Translations to replace: ${counts[S.confirm][1]}.`, `<button class="btn main" data-act="run" data-v="${S.confirm}" ${counts[S.confirm][0] ? '' : 'disabled'}>Start</button>`, '<button class="btn" data-act="ask" data-v="">Cancel</button>') : ''}
  ${S.run ? `<p id="run" role="status" class="msg">${runText()}</p>` : ''}</div>
  ${total ? `<table><thead><tr><th class="c1"></th><th>Word</th><th class="c3">Lookups</th><th class="c4">Last lookup</th><th class="c5">Book</th></tr></thead><tbody>${all.slice((S.page - 1) * PER, S.page * PER).map(({ w, ls }) => { const bs = S.book === '' ? books(w) : [BOOKS[+S.book]], id = esc(w.id), stem = w.stem.toLowerCase() !== w.word.toLowerCase() ? ` (${esc(w.stem)})` : ''; return `<tr class="w"><td><input type="checkbox" data-sel="${id}" aria-label="Select ${esc(w.word)}" ${S.sel.has(w.id) ? 'checked' : ''}></td><td><button class="word" data-act="word" data-id="${id}" aria-expanded="${!!S.open[w.id]}">${esc(w.word)}${stem}</button>${w.translated ? ' <span class="tick" role="img" aria-label="Translated">✓</span>' : ''}${S.later ? ` <span class="tag">${w.status}</span>` : ''}</td><td>${ls.length}</td><td>${date(ls[0][1])}</td><td title="${esc(BOOKS[ls[0][0]])}">${esc(short(BOOKS[ls[0][0]]))}${bs.length > 1 ? ` <b>+${bs.length - 1} more</b>` : ''}</td></tr>${S.open[w.id] ? `<tr class="open"><td colspan="5">${openWord(w, ls)}</td></tr>` : ''}`; }).join('')}</tbody></table>
  <div class="pager"><button class="btn small" data-act="page" data-v="-1" ${S.page <= 1 ? 'disabled' : ''}>Previous</button><span>Page ${S.page} of ${pages}</span><button class="btn small" data-act="page" data-v="1" ${S.page >= pages ? 'disabled' : ''}>Next</button></div>` : '<p>No words match. Clear the search or choose another status.</p>'}`;
};
V.words = () => (T().words ? `<section class="page">${trajHead('slim')}<div class="filters ${S.later ? 'more later' : ''}">${S.later ? `<input class="pick" id="q" type="search" placeholder="Later: search" aria-label="Search words" value="${esc(S.q)}">` : ''}<select class="pick" id="book" aria-label="Book"><option value="">All books (640 words)</option>${BOOKS.map((b, i) => `<option value="${i}" ${S.book === String(i) ? 'selected' : ''}>${esc(b)} (${WORDS.filter((w) => w.lookups.some((l) => l[0] === i)).length} words)</option>`).join('')}</select><select class="pick" id="sort" aria-label="Sort">${[['last', 'Last looked up'], ['lookups', 'Most lookups'], ['az', 'A to Z']].map(([v, l]) => `<option value="${v}" ${S.sort === v ? 'selected' : ''}>${l}</option>`).join('')}</select>${S.later ? `<select class="pick" id="status" aria-label="Status"><option value="">Later: any status</option>${['new', 'learning', 'known', 'ignored'].map((s) => `<option ${S.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select>` : ''}</div><div class="stack" id="wb" style="gap:26px">${wordsBody()}</div></section>`
  : `<section class="page">${trajHead()}<p style="font:400 26px/1.35 var(--read)">No words yet. Upload a Kindle vocab.db first.</p><div class="row"><a class="btn main" href="#upload">Upload words</a></div></section>`);

V.upload = () => `<section class="page">${trajHead('slim')}<div class="two"><div class="stack"><h2>Upload from your Kindle</h2><ol class="stack"><li>1. Connect the Kindle to your computer by USB.</li><li>2. Choose vocab.db in its system/vocabulary folder. It can be up to 4 MB.</li><li>3. Only new words are added, so you can upload the same file again.</li></ol></div>
  <div class="sheet"><label class="field">Kindle vocab.db<input id="file" type="file" style="padding:10px 14px;height:auto"></label>${S.file ? `<p class="quiet">${esc(S.file)}</p>` : ''}<div class="row"><button class="btn main" data-act="upload" ${S.file && S.up !== 'busy' ? '' : 'disabled'}>Upload</button><button class="link" data-act="sample">Use a sample file</button></div>
  ${S.up === 'busy' ? '<p role="status">Uploading…</p>' : S.up === 'bad' ? bad(S.upMsg) : S.up === 'ok' ? `<p class="msg" role="status">${S.upMsg}</p><div class="row"><a class="btn" href="#words">See the words</a></div>` : ''}<p class="quiet">Prototype: the file stays on your device and the result is simulated.</p></div></div></section>`;

const tally = (ses) => { const a = Object.values(ses.answers), c = (r) => a.filter((x) => x.r === r).length; return { n: ses.ids.length, done: a.length, right: c('right'), wrong: c('wrong'), dont: c('dont-know'), hints: a.filter((x) => x.hint).length }; };
V.session = () => {
  const ses = S.ses; if (!ses) return V.nosession();
  const id = ses.ids.find((x) => !ses.answers[x] || (S.face !== 'ask' && x === S.cur));
  if (ses.ended || !id) return V.result();
  S.cur = id;
  const w = byId.get(id), i = ses.ids.indexOf(id), sent = w.lookups.find((l) => l[2])?.[2], ask = S.face === 'ask', bs = books(w), busy = S.save === 'busy' ? 'disabled' : '';
  return `<section class="sess"><div class="top"><span>${i + 1} of ${ses.ids.length}</span><div class="bar" aria-hidden="true"><i style="width:${(i / ses.ids.length) * 100}%"></i></div><button class="link" data-act="end" ${busy}>End Practice</button></div>
  <div class="deck">${i < ses.ids.length - 1 ? '<div class="under"></div>' : ''}<article id="card" class="card ${ask ? `ask1 ${S.hint ? 'hinted' : ''}` : sent && !S.hint ? 'more' : ''} ${S.anim ?? ''}">${ask ? '<span class="stamp k">I know</span><span class="stamp d">I don’t know</span>' : ''}<div class="mid">${ask ? '' : `<p class="said">${S.face === 'judge' ? 'You said you know it. Were you right?' : 'You said you don’t know it.'}</p>`}<h1>${esc(w.word)}</h1>
  ${ask ? '' : meanings(w)}${S.hint ? `<p class="sent">${mark(sent, w.word)}</p>` : ''}${ask ? '' : `<p class="quiet" style="color:inherit;opacity:.8">In ${bs.map((b) => esc(short(b))).join(' and ')}</p>${example(w)}`}</div></article></div>
  <div class="keys">${sent && !S.hint ? `<button class="btn wide" data-act="hint" ${busy}>↓ Show the sentence</button>` : ''}${ask ? `<button class="btn dont" data-act="dont">← I don’t know</button><button class="btn know" data-act="know">I know →</button>${S.later ? '<button class="btn wide later" data-act="ignore">Later: ↑ ignore this word</button>' : ''}`
    : S.face === 'judge' ? `<button class="btn dont" data-act="judge" data-v="wrong" ${busy}>I was wrong</button><button class="btn know" data-act="judge" data-v="right" ${busy}>I was right</button>` : `<button class="btn main wide" id="next" data-act="next" ${busy}>Next</button>`}${S.save === 'failed' ? '<p class="msg bad" role="alert">Saving failed. Try again.</p>' : ''}</div></section>`;
};
V.result = () => {
  const r = S.ses ? tally(S.ses) : { n: 20, done: 20, right: 13, wrong: 3, dont: 4, hints: 5 }, p = (x) => `${(x / r.n) * 100}%`;
  return `<section class="page res"><h1>${r.done === r.n ? 'Set finished' : 'Practice ended'}</h1><p style="font:400 24px/1.35 var(--read)">${r.done} of ${pl(r.n, 'word')}: ${r.right} right, ${r.wrong} wrong, ${r.dont} don’t know, ${pl(r.hints, 'hint')}</p><div class="bar" aria-hidden="true"><i class="k" style="width:${p(r.right)}"></i><i class="d" style="width:${p(r.wrong)}"></i><i class="x" style="width:${p(r.dont)}"></i></div>
  <dl class="counts">${[[r.right, 'right'], [r.wrong, 'wrong'], [r.dont, 'don’t know'], [r.hints, r.hints === 1 ? 'hint' : 'hints']].map(([n, l]) => `<div><dt>${l}</dt><dd>${n}</dd></div>`).join('')}</dl>${later('<p>7 of these words come back tomorrow, the rest within 12 days.</p>', 'Later: scheduled practice')}<div class="row"><a class="btn main" href="#practice">Back to the trajectory</a></div></section>`;
};
const lost = (h, p) => `<section class="page"><h1>${h}</h1><p>${p}</p><div class="row"><a class="btn main" href="#home">All trajectories</a></div></section>`;
V.notfound = () => lost('Trajectory not found', 'It may have been deleted, or the address is wrong.');
V.nosession = () => lost('Practice session not found', 'Its set may have been deleted. Your stored answers are kept.');
V.loading = () => '<section class="page"><p role="status" style="font:400 26px/1.35 var(--read)">Loading…</p></section>';
V.design = () => `<section class="page"><h1>Design system</h1><p style="max-width:62ch">The start of vocab’s tokens and components. Switch your theme to see the dark values.</p>
  <h2>Colours</h2><div class="sw">${[['ground', 'ink', 'Every page’s background'], ['ink', 'ground', 'Text and lines'], ['paper', 'paper-ink', 'Cards, forms, fields'], ['main', 'on-main', 'The page’s one main action'], ['know', 'on-know', 'I know, I was right'], ['dont', 'on-dont', 'I don’t know, wrong, errors, deleting']].map(([b, c, u]) => `<div style="background:var(--${b});color:var(--${c})"><b>--${b}</b>${u}</div>`).join('')}</div>
  <h2>Type</h2><div class="stack"><h1>Newsreader for words and titles</h1><p style="font:400 25px/1.42 var(--read)">Book sentences are set in Newsreader too, with the looked-up word <mark>highlighted</mark>.</p><p>Instrument Sans for everything you operate: buttons, fields, tables and messages. Nothing is smaller than 15px, except small tags at 13px.</p></div>
  <h2>Controls</h2><div class="row"><button class="btn main">Main action</button><button class="btn">Other action</button><button class="btn know">I know</button><button class="btn dont">I don’t know</button><button class="btn small">Small</button><button class="link">Quiet action</button><button class="btn" disabled>Disabled</button></div>
  <div class="two"><div class="stack"><label class="field">Field<input id="dsf" placeholder="Placeholder"></label><p class="msg">A result message</p>${bad('An error message')}</div><div class="sheet"><h2>Sheet</h2><p>White paper on yellow holds a form, an opened word or a practice card. Everything else sits directly on the ground.</p></div></div>
  <h2>Rules</h2><ul class="stack" style="max-width:66ch"><li>One main action per page or sheet.</li><li>Every control is at least 44px tall.</li><li>Colour never stands alone: each green or red button also says what it does.</li><li>Confirmations open in the page, next to the button that asked.</li><li>Under 760px the navigation moves to the bottom. The practice page has none.</li></ul></section>`;

// ---------- Frame
const parts = () => (V[location.hash.slice(1)] ? location.hash.slice(1) : 'home');
const render = () => {
  const v = parts(), bare = ['signin', 'cognito', 'session'].includes(v), nav = TRAJ[v] ? `<nav aria-label="Trajectory">${Object.entries(TRAJ).map(([k, l]) => `<a href="#${k}" ${k === v ? 'aria-current="page"' : ''}>${l}</a>`).join('')}</nav>` : '';
  const top = S.view === v ? $('main')?.scrollTop : 0;
  $('#shell').innerHTML = `${bare ? '' : `<header><a class="brand" href="#home">Kindle Vocab</a>${nav}<details class="acct"><summary>Account</summary><div><b>reader@example.com</b><p class="quiet">Version: 971c10a</p><p class="quiet">API: ok</p><button class="btn small" data-act="signout">Sign out</button></div></details></header>`}<main>${V[v]()}</main>${bare ? '' : nav}`;
  $('main').scrollTop = top ?? 0; S.view = v; S.anim = '';
  if (v === 'session') wire();
};
const body = () => { $('#wb').innerHTML = wordsBody(); };

// ---------- Practice
const reset = () => { S.face = 'ask'; S.hint = false; S.save = 'idle'; };
const store = (r, then) => { // Saves as the API does: the page moves on only once the answer is stored.
  S.save = 'busy'; render();
  setTimeout(() => {
    if (S.fail) { S.fail = false; S.save = 'failed'; return render(); }
    S.save = 'idle'; S.ses.answers[S.cur] = { r, hint: S.hintUsed }; byId.get(S.cur).status = r === 'right' ? 'known' : 'learning'; then();
    if (parts() === 'session') render();
  }, 160);
};
const forward = () => { reset(); S.anim = 'new'; if (Object.keys(S.ses.answers).length === S.ses.ids.length) S.ses.ended = true; };
const A = {
  size: (d) => { $('#stage').classList.toggle('phone', d.v === 'phone'); for (const b of document.querySelectorAll('[data-act=size]')) b.setAttribute('aria-pressed', b.dataset.v === d.v); },
  signin: () => go('home'), signout: () => { S.auth = 'ok'; go('signin'); },
  open: (d) => { S.tid = +d.id; }, toUpload: (d) => { S.tid = +d.id; S.up = 'idle'; go('upload'); },
  edit: (d) => { S.editing = +d.id; S.deleting = 0; S.tError = ''; render(); $('#rename')?.focus(); },
  del: (d) => { S.deleting = +d.id; S.editing = 0; render(); }, delYes: (d) => { S.trajectories = S.trajectories.filter((t) => t.id !== +d.id); S.deleting = 0; render(); },
  count: (d) => { $('#scount').value = d.v; },
  setDel: (d) => { S.setDelete = +d.id; render(); }, setDelYes: (d) => { S.sets = S.sets.filter((s) => s.id !== +d.id); S.setDelete = 0; render(); },
  play: (d) => { const s = S.sets.find((x) => x.id === +d.id); if (!s.ses || s.ses.ended) s.ses = session(s.ids); S.ses = s.ses; reset(); go('session'); },
  today: () => { S.ses = session(deck(18)); reset(); go('session'); },
  hint: () => { S.hint = true; render(); },
  know: () => { S.hintUsed = S.hint; S.face = 'judge'; S.anim = 'in'; render(); },
  dont: () => { S.hintUsed = S.hint; S.face = 'dont'; S.anim = 'in'; store('dont-know', () => {}); },
  judge: (d) => store(d.v, forward),
  next: () => { if (S.ses.answers[S.cur]) { forward(); render(); } else store('dont-know', forward); },
  ignore: () => { byId.get(S.cur).status = 'ignored'; S.ses.ids = S.ses.ids.filter((x) => x !== S.cur); forward(); render(); },
  end: () => { if (S.face === 'judge') reset(); S.ses.ended = true; reset(); render(); },
  word: (d) => { S.open[d.id] = !S.open[d.id]; body(); },
  again: (d, b) => { b.disabled = true; b.textContent = 'Translating…'; setTimeout(() => { byId.get(d.id).translated = true; if (parts() === 'words') body(); }, 900); },
  status: (d) => { byId.get(d.id).status = d.v; body(); },
  page: (d) => { S.page += +d.v; S.open = {}; body(); $('.filters').scrollIntoView(); },
  ask: (d) => { S.confirm = d.v; body(); },
  run: (d) => {
    const ids = d.v === 'selected' ? [...S.sel] : found().map((x) => x.w).filter((w) => d.v === 'all' || !w.translated).map((w) => w.id), r = { total: ids.length, ok: 0, failed: 0, end: false };
    S.run = r; S.confirm = ''; body();
    const step = Math.max(1, Math.ceil(ids.length / 24));
    const t = setInterval(() => { for (const id of ids.splice(0, step)) { if (r.total > 100 && (r.ok + r.failed) % 211 === 210) r.failed++; else { r.ok++; byId.get(id).translated = true; } } if (!ids.length) { clearInterval(t); r.end = true; S.sel.clear(); if (parts() === 'words') body(); } else if ($('#run')) $('#run').textContent = runText(); }, 260);
  },
  sample: () => { S.file = 'vocab.db'; S.size = 1; S.up = 'idle'; render(); },
  upload: () => { S.up = 'busy'; render(); setTimeout(() => { const over = S.size > 4 * 1024 * 1024, no = !S.file.toLowerCase().endsWith('.db'); S.up = over || no ? 'bad' : 'ok'; S.upMsg = over ? 'The file is larger than 4 MB' : no ? 'This file is not a Kindle vocab.db' : T().words ? 'Nothing new in this file.' : 'Added 4 books, 640 words and 733 lookups.'; if (S.up === 'ok') T().words = true; if (parts() === 'upload') render(); }, 1100); },
};
const wire = () => {
  const el = $('#card'); const ask = el?.classList.contains('ask1'); if (!ask && !el?.classList.contains('more')) return; // Once answered, only down works.
  let x0 = null, y0, dx, dy;
  const show = () => { if (!ask) { el.style.transform = `translateY(${Math.max(0, dy) / 3}px)`; return; } el.style.transform = `translate(${dx}px,${S.hint ? 0 : Math.max(0, dy) / 3}px) rotate(${dx / 24}deg)`; el.querySelector('.stamp.k').style.opacity = Math.max(0, dx / 80); el.querySelector('.stamp.d').style.opacity = Math.max(0, -dx / 80); };
  el.onpointerdown = (e) => { x0 = e.clientX; y0 = e.clientY; dx = dy = 0; el.setPointerCapture(e.pointerId); el.classList.add('drag'); };
  el.onpointermove = (e) => { if (x0 === null) return; dx = e.clientX - x0; dy = e.clientY - y0; show(); };
  el.onpointerup = el.onpointercancel = (e) => {
    if (x0 === null) return; x0 = null; el.classList.remove('drag');
    if (e.type === 'pointerup') { if (ask && dx > 80) return A.know(); if (ask && dx < -80) return A.dont(); if (dy > 60 && Math.abs(dx) < 60 && $('[data-act=hint]:enabled')) return A.hint(); if (ask && dy < -90 && Math.abs(dx) < 60 && S.later) return A.ignore(); }
    dx = dy = 0; show();
  };
};

// ---------- Jump list: every page and state
const JUMP = {
  Pages: [['Sign in', 'signin', () => { S.auth = 'ok'; }], ['Cognito sign-in', 'cognito'], ['Trajectories', 'home'], ['Practice', 'practice', () => { S.tid = 1; }], ['Practice session', 'session', () => { S.ses = session(deck(20)); reset(); }], ['Practice result', 'result', () => { S.ses = null; }], ['Words', 'words', () => { S.tid = 1; }], ['Upload', 'upload', () => { S.tid = 1; S.up = 'idle'; }], ['Design system', 'design']],
  States: [['Sign-in unavailable', 'signin', () => { S.auth = 'unavailable'; }], ['No trajectories yet', 'home', () => { S.trajectories = []; }], ['Request failed', 'home', () => { S.tError = 'The service could not be reached. Please try again.'; }], ['Deleting a trajectory', 'home', () => { S.deleting = 1; }], ['Trajectory without words', 'practice', () => { S.tid = 2; T().words = false; }], ['Word with two meanings', 'words', () => { S.tid = 1; S.sort = 'az'; S.book = ''; S.q = S.status = ''; S.page = Math.floor(found().findIndex((x) => x.w.id === 'derelict') / PER) + 1; S.open = { derelict: true }; }], ['Confirming a translation', 'words', () => { S.tid = 1; S.confirm = 'missing'; }], ['Upload refused', 'upload', () => { S.tid = 1; S.file = 'holiday.jpg'; S.up = 'bad'; S.upMsg = 'This file is not a Kindle vocab.db'; }], ['Saving an answer fails', 'session', () => { S.ses = session(deck(20)); reset(); S.fail = true; }], ['Loading', 'loading'], ['Trajectory not found', 'notfound'], ['Session not found', 'nosession']],
};
const START = S.trajectories.map((t) => ({ ...t }));
const jumps = Object.values(JUMP).flat();
$('#jump').innerHTML = `<option value="">Go to a page or state…</option>${Object.entries(JUMP).map(([g, l]) => `<optgroup label="${g}">${l.map((j) => `<option value="${jumps.indexOf(j)}">${j[0]}</option>`).join('')}</optgroup>`).join('')}`;
$('#jump').onchange = (e) => { const j = jumps[e.target.value]; e.target.value = ''; if (!j) return; Object.assign(S, { tError: '', deleting: 0, editing: 0, confirm: '', fail: false, setError: '', view: '' }); for (const t of START) if (!S.trajectories.some((x) => x.id === t.id)) S.trajectories.push({ ...t }); j[2]?.(); go(j[1]); if (j[0] === 'Word with two meanings') setTimeout(() => $('tr.open')?.previousElementSibling.scrollIntoView(), 60); };
$('#later').onchange = (e) => { S.later = e.target.checked; render(); };

document.addEventListener('click', (e) => { const b = e.target.closest('[data-act]'); if (b && !b.disabled) A[b.dataset.act](b.dataset, b); const m = $('.acct[open]'); if (m && !m.contains(e.target)) m.open = false; });
document.addEventListener('submit', (e) => {
  e.preventDefault(); const f = e.target.dataset.form;
  if (f === 'rename') { const n = $('#rename').value.trim(); S.tError = !n ? 'The name must not be empty' : n.length > 60 ? 'The name must be at most 60 characters' : ''; if (!S.tError) { S.trajectories.find((t) => t.id === S.editing).name = n; S.editing = 0; } render(); }
  if (f === 'create') { const from = $('#cfrom').value, to = $('#cto').value, n = $('#cname').value.trim(); S.tError = from === to ? 'The foreign language and your language must differ' : n.length > 60 ? 'The name must be at most 60 characters' : ''; if (!S.tError) S.trajectories.push({ id: Math.max(2, ...S.trajectories.map((t) => t.id)) + 1, name: n || `${from} → ${to}`, from, to, words: false }); render(); }
  if (f === 'set') { const raw = $('#scount').value, c = Number(raw), n = $('#sname').value, max = WORDS.filter((w) => w.translated).length; S.setError = !raw || !Number.isInteger(c) || c < 1 ? 'The number of words must be a whole number of at least 1' : c > 100 ? 'A practice set has at most 100 words' : c > max ? 'The trajectory does not have that many translated words' : n && !n.trim() ? 'The name must not be empty' : n.trim().length > 60 ? 'The name must be at most 60 characters' : ''; if (S.setError) { render(); $('#scount').value = raw; $('#sname').value = n; } else { S.sets.unshift({ id: Date.now(), name: n.trim() || `${c} random ${c === 1 ? 'word' : 'words'}`, ids: deck(c), at: Date.now(), ses: null }); render(); } }
});
document.addEventListener('input', (e) => { const t = e.target; if (t.id === 'q') { S.q = t.value; S.page = 1; body(); } });
document.addEventListener('change', (e) => {
  const t = e.target;
  if (t.dataset.sel !== undefined) { if (t.checked) S.sel.add(t.dataset.sel); else S.sel.delete(t.dataset.sel); const id = t.dataset.sel; body(); [...document.querySelectorAll('[data-sel]')].find((x) => x.dataset.sel === id)?.focus({ preventScroll: true }); }
  if (['book', 'sort', 'status'].includes(t.id)) { S[t.id] = t.value; S.page = 1; S.open = {}; if (t.id === 'book') { S.sel.clear(); S.confirm = ''; } body(); }
  if (t.id === 'file' && t.files[0]) { S.file = t.files[0].name; S.size = t.files[0].size; S.up = 'idle'; render(); }
});
document.addEventListener('keydown', (e) => {
  if (parts() !== 'session' || !S.ses || S.ses.ended || e.repeat || S.save === 'busy' || e.target.closest('select,input')) return;
  const act = { ask: { ArrowRight: 'know', ArrowLeft: 'dont', ArrowDown: 'hint', ...(S.later ? { ArrowUp: 'ignore' } : {}) }, judge: { ArrowRight: 'right', ArrowLeft: 'wrong', ArrowDown: 'hint' }, dont: { ArrowRight: 'next', ArrowDown: 'hint' } }[S.face][e.key];
  if (!act || (act === 'hint' && !$('[data-act=hint]'))) return;
  e.preventDefault(); if (S.face === 'judge' && act !== 'hint') A.judge({ v: act }); else A[act]();
});
addEventListener('hashchange', () => { S.setError = ''; render(); });
render();
}
