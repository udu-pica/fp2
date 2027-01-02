// ── 学習ロジック(画面に依存しない) ──
const FIELDS = {
  L: ['ライフプランニング', 'light-dark(#c74a00,#ff9a5c)'], R: ['リスク管理', 'light-dark(#b8175a,#ff86b4)'],
  F: ['金融資産運用', 'light-dark(#0b5fc4,#7db8ff)'], T: ['タックスプランニング', 'light-dark(#6438b0,#bd9cff)'],
  E: ['不動産', 'light-dark(#7a5200,#e2b45a)'], S: ['相続・事業承継', 'light-dark(#00737b,#5fd0d8)']
};
const GAPS = [1, 3, 7, 14];           // 誤答の翌日 → 正解ごとに3・7・14日後
const MOCK_SEC = 120 * 60, PASS = 36;
const pad = n => String(n).padStart(2, '0');
const dayStr = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (s, n) => { const [y, m, d] = s.split('-').map(Number); return dayStr(new Date(y, m - 1, d + n)); };
const daysTo = (a, b) => { const t = s => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); }; return Math.round((t(b) - t(a)) / 864e5); };
const shuffle = (a, rnd = Math.random) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

function grade(prev, ok, unsure, today) {
  const p = prev || {n: 0, ok: 0, step: null, due: null};
  const r = {...p, n: p.n + 1, ok: p.ok + (ok ? 1 : 0), last: today, lastOk: ok};
  if (!ok || unsure) { r.step = 0; r.due = addDays(today, GAPS[0]); }
  else if (p.due && p.due <= today) {
    if (p.step + 1 < GAPS.length) { r.step = p.step + 1; r.due = addDays(today, GAPS[r.step]); }
    else { r.step = null; r.due = null; }   // 14日後も正解なら卒業
  }
  return r;
}
const fieldStat = (qs, rec, f) => {
  const all = qs.filter(q => q.f === f), done = all.filter(q => rec[q.id]);
  return {all: all.length, done: done.length, ok: done.filter(q => rec[q.id].lastOk).length};
};
// 4択→○×。a: 1=正しい記述 0=誤った記述
function makeOX(qs, no) {
  return qs.filter(q => !no.includes(q.id)).flatMap(q => {
    const neg = q.q.includes('最も不適切');
    const stem = q.q.replace(/に関する(次の)?(一般的な)?記述のうち、最も(不)?適切なものはどれか。/, 'に関する記述')
      .replace(/として、?最も適切なものはどれか。/, 'として適切か');
    return q.c.map(([t, why], i) => ({id: `${q.id}-${i + 1}`, f: q.f, q: stem, t, why, a: (i === q.a) !== neg ? 1 : 0, e: q.e, s: q.s, v: q.v, ox: true}));
  });
}
// 過去問道場のCSV。1行=[日付, 時刻, 出典, 肢, 正誤, 分野, 細目, 同一行の何件目か]
// 形式の判別: 「肢番号」の列がないCSVは4択(肢は空にする)。列があれば一問一答で、番号が読めない行は取り込まない
const DOJO_F = {'ライフプランニングと資金計画': 'L', 'リスク管理': 'R', '金融資産運用': 'F', 'タックスプランニング': 'T', '不動産': 'E', '相続・事業承継': 'S'};
function csvRows(text) {
  const out = []; let row = [], v = '', quote = false;
  text = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) { if (c !== '"') v += c; else if (text[i + 1] === '"') { v += c; i++; } else quote = false; }
    else if (c === '"') quote = true;
    else if (c === ',') { row.push(v); v = ''; }
    else if (c === '\n') { row.push(v); out.push(row); row = []; v = ''; }
    else v += c;
  }
  if (v || row.length) { row.push(v); out.push(row); }
  return out.filter(x => x.some(y => y.trim()));
}
function parseDojo(text) {
  const [h, ...rows] = csvRows(text), at = n => (h || []).indexOf(n);
  if (['学習日', '出典', '正誤', '分野'].some(n => at(n) < 0)) return null;
  const seen = {}, list = [], four = at('肢番号') < 0; let skip = 0;
  for (const x of rows) {
    const d = (x[at('学習日')] || '').replace(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/, (_, y, m, z) => `${y}-${pad(m)}-${pad(z)}`), f = DOJO_F[x[at('分野')]];
    const src = (x[at('出典')] || '').match(/fp2-siken\.com\/kakomon\/([\w]+\/\d+)/)?.[1], ok = {'○': 1, '×': 0}[x[at('正誤')]];
    if (!/^\d{4}-\d\d-\d\d$/.test(d) || !f || !src || ok == null || !four && !/^\d+$/.test(x[at('肢番号')] || '')) { skip++; continue; }
    const base = [d, x[at('時刻')] || '', src, four ? '' : x[at('肢番号')], ok, f, x[at('細目')] || ''], k = base.join('|');
    seen[k] = (seen[k] || 0) + 1; list.push([...base, seen[k]]);
  }
  return {list, skip, m: four ? 'four' : 'ox'};
}
function mergeDojo(old, add) {
  const m = new Map(old.map(r => [r.join('|'), r])), n = m.size;
  for (const r of add) m.set(r.join('|'), r);
  return {list: [...m.values()].sort((a, b) => (a[0] + a[1] < b[0] + b[1] ? -1 : a[0] + a[1] > b[0] + b[1] ? 1 : 0)), added: m.size - n};
}
// 成績の集計。各問題・各肢の直近の解答を使う。
// m: 形式(four=4択 ox=○×)、k: 出どころ(app dojo)、g: 当てずっぽうで正解する確率。4択と○×は、どこでも足さない
const MIN = {four: 5, ox: 8};
function collect(qs, ox, topics, rec, dojo) {
  const rows = [], G = {four: .25, ox: .5}, add = (m, k, f, t, ok) => rows.push({m, k, f, t, ok: ok ? 1 : 0, g: G[m]});
  for (const q of qs) if (rec[q.id]) add('four', 'app', q.f, topics[q.id], rec[q.id].lastOk);
  for (const q of ox) if (rec[q.id]) add('ox', 'app', q.f, topics[q.id.split('-')[0]], rec[q.id].lastOk);
  const last = new Map(); for (const r of dojo) last.set(r[2] + '#' + r[3], r);
  for (const r of last.values()) add(r[3] ? 'ox' : 'four', 'dojo', r[5], r[6], r[4]);
  return rows;
}
const rate = rows => ({n: rows.length, ok: rows.reduce((a, r) => a + r.ok, 0)});
// 出題の配分に使う理解度。4択は4択の成績で決め、件数が足りないときだけ○×で代える(足さない)
function level(rows, m) {
  const own = rows.filter(r => r.m === m);
  return known(m === 'four' && own.length < MIN.four ? rows.filter(r => r.m === 'ox') : own);
}
// 推測で当たる分を除いた理解度(0〜1)。1つの形式の行だけを渡す。件数が少ないうちは0.5寄りに見る
function known(rows) {
  if (!rows.length) return .5;
  const {n, ok} = rate(rows), g = rows[0].g;
  return (Math.max(0, (ok / n - g) / (1 - g)) * n + .5 * 4) / (n + 4);
}
// 過去問道場で直近が誤答の肢を、問題ページごとにまとめる
function dojoMiss(dojo) {
  const last = new Map(), page = new Map();
  for (const r of dojo) last.set(r[2] + '#' + r[3], r);
  for (const r of last.values()) if (!r[4]) {
    const m = r[2].match(/^(\d{4})_(\d{1,2})\/(\d+)$/), x = page.get(r[2]) || {src: r[2], f: r[5], t: r[6], name: m ? `${m[1]}年${+m[2]}月 問${+m[3]}` : r[2], n: [], four: false};
    if (r[3]) x.n.push(r[3]); else x.four = true; page.set(r[2], x);
  }
  return [...page.values()].map(x => ({...x, n: x.n.sort()}));
}
function weakTopics(rows, m, min = MIN[m]) {
  const t = {}; for (const r of rows) if (r.m === m) (t[r.f + '|' + r.t] ||= []).push(r);
  return Object.entries(t).filter(([, x]) => x.length >= min).map(([k, x]) => ({f: k[0], t: k.slice(2), known: known(x), ...rate(x)})).sort((a, b) => a.known - b.known);
}
function pickDaily(qs, rec, today, size = 10, rnd = Math.random, rows = null, topicOf = {}, calc = [], m = 'four') {
  const due = qs.filter(q => rec[q.id]?.due && rec[q.id].due <= today).sort((a, b) => rec[a.id].due < rec[b.id].due ? -1 : 1);
  const fresh = shuffle(qs.filter(q => !rec[q.id]), rnd);
  const out = due.slice(0, size - Math.min(3, fresh.length));      // 新しい問題も最低3問
  const cnt = {}, w = {};
  for (const f in FIELDS) { const s = fieldStat(qs, rec, f); w[f] = 1 + 3 * (rows ? 1 - level(rows.filter(r => r.f === f), m) : s.done >= 3 ? 1 - s.ok / s.done : .5); cnt[f] = 0; }
  if (rows) {                                                       // 同じ分野なら、苦手な細目を先に
    const tk = {}, pri = q => (tk[q.f + topicOf[q.id]] ??= level(rows.filter(r => r.f === q.f && r.t === topicOf[q.id]), m));
    const o = new Map(fresh.map(q => [q, pri(q) + rnd() * .4])); fresh.sort((a, b) => o.get(a) - o.get(b));
  }
  while (out.length < size && fresh.length) {                       // 弱い分野ほど多く
    const full = out.some(q => calc.includes(q.id)), light = fresh.filter(q => !calc.includes(q.id));   // 計算問題は1回に1問まで
    const pool = full && light.length ? light : fresh;
    const f = pool.map(q => q.f).sort((a, b) => cnt[a] / w[a] - cnt[b] / w[b])[0], q = pool.find(q => q.f === f);
    fresh.splice(fresh.indexOf(q), 1); out.push(q); cnt[f]++;
  }
  const rest = qs.filter(q => !out.includes(q)).sort((a, b) =>      // 足りなければ、前回誤答・古い順
    (rec[a.id]?.lastOk ? 1 : 0) - (rec[b.id]?.lastOk ? 1 : 0) || ((rec[a.id]?.last || '') < (rec[b.id]?.last || '') ? -1 : 1));
  out.push(...rest.slice(0, size - out.length));
  return shuffle(out, rnd);
}
// 模試・腕試し。計算問題の数を本番に近づける(問題が足りない分野では増える)
const CALC_MAX = {L: 0, R: 1, F: 3, T: 1, E: 0, S: 1};
function pickPerField(qs, per = 10, calc = [], rnd = Math.random) {
  return Object.keys(FIELDS).flatMap(f => {
    const x = shuffle(qs.filter(q => q.f === f), rnd), hard = x.filter(q => calc.includes(q.id)), easy = x.filter(q => !calc.includes(q.id));
    const h = Math.max(Math.min(CALC_MAX[f], hard.length), Math.min(hard.length, per - easy.length));
    return shuffle([...hard.slice(0, h), ...easy.slice(0, per - h)], rnd);
  });
}
function cleanState(o) {                                            // 保存データ・バックアップの検査
  const s = {v: 1, rec: {}, ses: {}, exam: null, placed: false, day: {}, dojo: [], history: [], read: {}};
  if (!o || typeof o !== 'object' || o.v !== 1 || !o.rec || typeof o.rec !== 'object') return null;
  const D = /^\d{4}-\d\d-\d\d$/;
  for (const [id, r] of Object.entries(o.rec)) if (/^[A-Z]\d+(-\d)?$/.test(id) && r && Number.isInteger(r.n) && Number.isInteger(r.ok))
    s.rec[id] = {n: r.n, ok: r.ok, last: D.test(r.last) ? r.last : '2026-01-01', lastOk: !!r.lastOk, step: [0, 1, 2, 3].includes(r.step) ? r.step : null, due: D.test(r.due) && [0, 1, 2, 3].includes(r.step) ? r.due : null};
  if (D.test(o.exam)) s.exam = o.exam;
  s.placed = !!o.placed;
  if (o.day && D.test(o.day.d) && Number.isInteger(o.day.n)) s.day = {d: o.day.d, n: o.day.n};
  if (Array.isArray(o.dojo)) s.dojo = o.dojo.filter(r => Array.isArray(r) && r.length === 8 && typeof r[1] === 'string' && typeof r[3] === 'string' && D.test(r[0]) && (r[4] === 0 || r[4] === 1) && FIELDS[r[5]] && typeof r[2] === 'string' && typeof r[6] === 'string');
  for (const k of ['daily', 'field', 'place', 'mock', 'ox']) {
    const x = o.ses?.[k];
    if (x && Array.isArray(x.items) && x.items.length && x.items.every(i => i && typeof i.id === 'string' && (k === 'ox' || Array.isArray(i.o) && [...i.o].sort().join() === '0,1,2,3')))
      s.ses[k] = {...x, i: Math.min(Math.max(x.i | 0, 0), x.items.length - 1), left: Number.isFinite(x.left) ? x.left : MOCK_SEC};
  }
  // 解答履歴。pick: 選んだ選択肢(4択は0〜3、一問一答は1=○ 0=×)、未解答はnull。項目がない古い形式も読む
  if (Array.isArray(o.history)) s.history = o.history.filter(h => h && typeof h.id === 'string' && /^[A-Z]\d+(-\d)?$/.test(h.id) && typeof h.at === 'string' && Number.isFinite(Date.parse(h.at)) && typeof h.ok === 'boolean')
    .map(h => ({id: h.id, at: h.at, ok: h.ok, unsure: !!h.unsure, mode: typeof h.mode === 'string' ? h.mode : '', first: !!h.first, ...([0, 1, 2, 3, null].includes(h.pick) ? {pick: h.pick} : {})}));
  // 要点ノートを開いた記録。単元 → {n: 回数, at: 最後に開いた日時}
  for (const [u, x] of Object.entries(o.read && typeof o.read === 'object' ? o.read : {})) if (/^[A-Z]\d\d$/.test(u) && x && Number.isInteger(x.n) && x.n > 0 && typeof x.at === 'string' && Number.isFinite(Date.parse(x.at))) s.read[u] = {n: x.n, at: x.at};
  return s;
}
// 解答履歴のCSV。日時は端末の時刻(日本時間)で書く
function historyCsv(history, by, topicOf, names) {
  const cell = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
  const say = (q, p) => !q || p == null ? '' : q.ox ? (p ? '○' : '×') : q.c[p]?.[0] ?? '';
  const rows = [['日付', '時刻', '問題番号', '分野', '細目', '形式', 'モード', '結果', '自信なし', '初回', '選んだ答え', '正しい答え', '問題']];
  for (const h of history) {
    const d = new Date(h.at), q = by[h.id];
    rows.push([dayStr(d), `${pad(d.getHours())}:${pad(d.getMinutes())}`, h.id, FIELDS[h.id[0]]?.[0], topicOf(h.id), h.id.includes('-') ? '一問一答' : '4択', names[h.mode] || h.mode,
      h.ok ? '正解' : h.pick === null ? '未解答' : '不正解', h.unsure ? 'はい' : '', h.first ? 'はい' : '', say(q, h.pick), say(q, q?.a), q ? (q.t || q.q).replace(/\s+/g, ' ') : '(廃止した問題)']);
  }
  return '\uFEFF' + rows.map(x => x.map(cell).join(',')).join('\r\n');
}
if (typeof module !== 'undefined') module.exports = {grade, pickDaily, pickPerField, cleanState, addDays, daysTo, fieldStat, FIELDS, makeOX, parseDojo, mergeDojo, collect, known, level, weakTopics, rate, dojoMiss, historyCsv};

// ── 画面 ──
if (typeof document !== 'undefined') {
  const QS = window.QUESTIONS, OX = makeOX(QS, window.NO_OX), TP = window.TOPICS, BY = Object.fromEntries([...QS, ...OX].map(q => [q.id, q])), KEY = 'fp2-gakka';
  const app = document.getElementById('app'), today = () => dayStr(new Date());
  const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  let S, view = 'home', saveOk = true, note = '', timer = null, arm = '';
  try { S = cleanState(JSON.parse(localStorage.getItem(KEY))); } catch { }
  S ||= {v: 1, rec: {}, ses: {}, exam: null, placed: false, day: {}, dojo: [], history: [], read: {}};
  const prune = S => { for (const k in S.ses) {                                          // 更新で消えた問題を外す
    S.ses[k].items = S.ses[k].items.filter(i => BY[i.id]);
    if (!S.ses[k].items.length) delete S.ses[k]; else S.ses[k].i = Math.min(S.ses[k].i, S.ses[k].items.length - 1);
  } return S; };
  prune(S);
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); saveOk = true; } catch { saveOk = false; } };
  const record = (it, mode) => {                                    // gradeより先に呼ぶ(初回かどうかを見るため)
    it.h = new Date().toISOString();
    S.history.push({id: it.id, at: it.h, ok: it.p === BY[it.id].a, unsure: false, mode, first: !S.rec[it.id], pick: it.p ?? null});
  };
  const download = (name, text, type) => {
    const url = URL.createObjectURL(new Blob([text], {type})), l = document.createElement('a');
    l.href = url; l.download = name; document.body.append(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000);
  };
  const bump = () => { const t = today(); S.day = S.day.d === t ? {d: t, n: S.day.n + 1} : {d: t, n: 1}; };
  const NAMES = {daily: '今日の10問', field: '分野別', place: '腕試し', mock: '模擬試験', ox: '一問一答'};
  const OXT = Object.fromEntries(OX.map(q => [q.id, TP[q.id.split('-')[0]]]));
  const rowsNow = () => collect(QS, OX, TP, S.rec, S.dojo), pct = x => x.n ? Math.round(x.ok / x.n * 100) + '%' : '―', MN = {four: '4択', ox: '○×(一問一答)'};
  const weakOf = (rows, m) => weakTopics(rows, m).filter(w => w.known < .7), dojoN = m => S.dojo.filter(r => !r[3] === (m === 'four')).length;
  const start = (k, qs, extra = {}) => {
    S.ses[k] = {i: 0, items: qs.map(q => (q.ox ? {id: q.id} : {id: q.id, o: shuffle([0, 1, 2, 3])})), ...extra};
    save(); go(k);
  };
  const go = v => { view = v; arm = ''; note = ''; render(); scrollTo(0, 0); };
  const sym = f => `<span class="sym" style="--c:${FIELDS[f][1]}">${f}</span>`;
  const qtext = q => esc(q.q).replace(/最も不適切なもの/g, '<mark>最も不適切なもの</mark>');
  const dueN = () => QS.filter(q => S.rec[q.id]?.due && S.rec[q.id].due <= today()).length;

  function home() {
    const d = S.ses.daily, n = d ? d.items.length : 10, at = d ? d.items.filter(i => i.p != null).length : 0;
    const track = Array.from({length: n}, (_, i) => `<i class="${i < at ? 'd' : i === at ? 'n' : ''}"></i>`).join('<b></b>');
    const left = S.exam ? daysTo(today(), S.exam) : null, fresh = QS.filter(q => !S.rec[q.id]).length;
    const m = S.ses.mock, p = S.ses.place;
    return `<div class="hero"><div><div class="top"><span>FP2級 学科</span><button data-go="log">${left == null ? '受検日を設定' : left > 0 ? `試験まで${left}日` : left === 0 ? '今日が試験日' : '受検日を変更'}</button></div>
      <h1>今日の10問</h1><div class="track" aria-hidden="true">${track}</div>
      <p>${d ? `${at}問まで進んでいます` : `復習 ${dueN()}問・まだ解いていない問題 ${fresh}問`}</p>
      <button class="go" data-act="daily">${d ? '続きから' : S.day.d === today() ? 'もう10問解く' : 'はじめる'}</button></div></div>
    <main>${saveOk ? '' : '<p class="exp">学習記録を保存できませんでした。ブラウザの設定や空き容量を確認してください。</p>'}
      <p class="sub" style="margin-top:14px">今日解いた問題 ${S.day.d === today() ? S.day.n : 0}問</p>
      <div class="modes"><button data-act="ox"><span><b>一問一答</b><br><span class="sub">${S.ses.ox ? `${S.ses.ox.items.filter(i => i.p != null).length}/${S.ses.ox.items.length}問まで進んでいます` : '○×で20問ずつ。片手で進められます'}</span></span><span class="num">${OX.filter(q => S.rec[q.id]).length}/${OX.length}</span></button>
      ${S.placed ? '' : `<button data-act="place"><span><b>腕試し(6分野×10問)</b><br><span class="sub">得意・苦手を測り、出題の配分を決めます</span></span><span class="num">${p ? `${p.items.filter(i => i.p != null).length}/${p.items.length}` : '60問'}</span></button>`}
      <button data-act="mock"><span><b>模擬試験</b><br><span class="sub">${m ? '途中から再開できます' : `120分・${PASS}問正解で合格。中断できます`}</span></span><span class="num">${m ? `残り${Math.ceil(m.left / 60)}分` : '60問'}</span></button>
      <button data-go="notes"><span><b>要点ノート</b><br><span class="sub">単元ごとのまとめ。圏外でも読めます</span></span><span class="num">${readN(pairs)}/${Object.keys(window.NOTES).length}単元</span></button>
      <button data-go="log"><span><b>記録・AI相談・CSV読み込み</b></span><span>開く</span></button></div>
      <h2>分野別</h2><div class="fields">${Object.keys(FIELDS).map(f => { const s = fieldStat(QS, S.rec, f); return `<button data-field="${f}">${sym(f)}<span>${FIELDS[f][0]}<br><span class="sub">${s.done}/${s.all}問に解答</span></span><span class="num">${s.done ? Math.round(s.ok / s.done * 100) + '%' : '―'}</span></button>`; }).join('')}</div>
      <p class="sub" style="margin-top:22px">問題は2026年4月1日時点の法令に基づくオリジナルです。2027年5月までの学科試験が対象です。誤りが残っている可能性があるため、迷った点はテキストや公的資料でも確認してください。</p></main>`;
  }

  function options(q, it, open) {
    return it.o.map((c, n) => {
      const [t, why] = q.c[c], cls = open ? (c === q.a ? 'right' : c === it.p ? 'miss' : '') : it.p === c ? 'sel' : '';
      const tag = open ? (c === q.a ? `<strong>正解${c === it.p ? '(あなたの解答)' : ''}</strong>` : c === it.p ? '<strong>あなたの解答</strong>' : '') : '';
      return `<button class="opt ${cls}" data-pick="${c}" ${open ? 'disabled' : ''}>${tag}${n + 1}. ${esc(t)}${open ? `<small>${esc(why)}</small>` : ''}</button>`;
    }).join('');
  }
  // くわしい解説。一問一答では元の4択の解説を出す。開閉の状態は次の問題にも引き継ぐ
  let more = false; try { more = localStorage.getItem('fp2-more') === '1'; } catch { }
  const firstLine = q => q.q.split('\n')[0];
  const detail = q => {
    const d = window.DETAIL?.[q.id.split('-')[0]]; if (!d) return '';
    const list = (tag, x) => `<${tag}>${x.map(y => `<li>${esc(y)}</li>`).join('')}</${tag}>`;
    return `<details class="more" ${more ? 'open' : ''}><summary>くわしく</summary><h4>考え方</h4><p>${esc(d.k)}</p>${d.p ? `<h4>${window.NO_OX.includes(q.id) ? '解き方' : '考える順番'}</h4>${list('ol', d.p)}` : ''}
      ${d.t ? `<h4>整理</h4><table><thead><tr>${d.t[0].map(x => `<th>${esc(x)}</th>`).join('')}</tr></thead><tbody>${d.t.slice(1).map(x => `<tr>${x.map(y => `<td>${esc(y)}</td>`).join('')}</tr>`).join('')}</tbody></table>` : ''}
      ${d.w ? `<h4>ひっかけ・補足</h4>${list('ul', d.w)}` : ''}${d.r ? `<h4>あわせて確認</h4>${d.r.filter(x => BY[x]).map(x => `<details><summary>${esc(firstLine(BY[x]))}</summary><p>${esc(BY[x].e)}</p></details>`).join('')}` : ''}</details>`;
  };
  // 単元の案内と要点ノート(notes.js)。ノートは圏外でも読め、WikiのリンクとKindle版は必要なときだけ使う
  const unit = u => { const x = window.UNITS[u[0]], n = +u.slice(1), [name, slug] = x[n + 1]; return {name, code: `${x[0]}-${u.slice(1)}`, url: `https://2.fpwiki.com/fp2wikitoppage/${x[1]}/${slug}/`}; };
  const unitQs = u => QS.filter(q => window.UNIT_OF[q.id] === u), pairs = Object.keys(window.UNITS).flatMap(f => window.UNITS[f].slice(2).map((_, i) => f + pad(i + 1)));
  const wikiLink = u => { const x = unit(u); return `<a class="lnk" target="_blank" rel="noopener" href="${x.url}"><span>Wiki ${x.code} ${esc(x.name)}</span><span class="sub">要電波</span></a>`; };
  const warn = u => window.UNIT_WARN[u] ? `<p class="sub" style="margin-top:8px">注意:${esc(window.UNIT_WARN[u])}</p>` : '';
  const study = q => { const u = window.UNIT_OF[q.id.split('-')[0]]; return u ? `<div class="study">${window.NOTES[u] ? `<button data-note="${u}">要点ノート:${esc(unit(u).name)}</button>` : ''}${wikiLink(u)}${warn(u)}</div>` : ''; };
  let noteU = '', noteBack = 'notes', noteY = 0, notePrev = null;
  const when = at => { const d = new Date(at), k = dayStr(d), t = today(); return k === t ? `今日 ${d.getHours()}:${pad(d.getMinutes())}` : k === addDays(t, -1) ? '昨日' : `${k.slice(0, 4) === t.slice(0, 4) ? '' : d.getFullYear() + '/'}${d.getMonth() + 1}/${d.getDate()}`; };
  const openNote = u => { notePrev = S.read[u] || null; S.read[u] = {n: (notePrev?.n || 0) + 1, at: new Date().toISOString()}; save(); noteU = u; go('note'); };
  const readN = us => us.filter(u => window.NOTES[u] && S.read[u]).length;
  function notes() {
    const last = pairs.filter(u => window.NOTES[u] && S.read[u]).sort((a, b) => S.read[a].at < S.read[b].at ? 1 : -1)[0];
    return `<main><div class="head"><button data-go="home">戻る</button><b>要点ノート</b></div>
      <p class="sub" style="margin-top:14px">ノートは圏外でも読めます。「Wiki」はFP2級Wikiのページで、電波が必要です。圏外で詳しく読むときは、Kindle版で同じ名前の単元を開いてください。</p>
      ${last ? `<h2>最後に開いたノート</h2><button class="lnk last" data-note="${last}"><span>${unit(last).code} ${esc(unit(last).name)}</span><span class="sub seen">${when(S.read[last].at)}</span></button>` : ''}
      ${Object.keys(window.UNITS).map(f => { const us = pairs.filter(u => u[0] === f), n = us.filter(u => window.NOTES[u]).length; return `<details ${n ? 'open' : ''}><summary><b>${FIELDS[f][0]}</b> <span class="sub">${n ? `開いた単元 ${readN(us)}/${n}` : 'ノートは準備中'}</span></summary>${us.map(u => window.NOTES[u] ? `<button class="lnk" data-note="${u}"><span>${unit(u).code} ${esc(unit(u).name)}</span><span class="sub seen">${S.read[u] ? `${when(S.read[u].at)}<br>${S.read[u].n}回` : 'まだ'}</span></button>` : wikiLink(u)).join('')}</details>`; }).join('')}</main>`;
  }
  function noteView() {
    const u = noteU, n = window.NOTES[u], x = unit(u), qs = unitQs(u), i = pairs.indexOf(u), nx = pairs.slice(i + 1).find(v => window.NOTES[v]), inQuiz = noteBack !== 'notes';
    const body = y => y.t ? `<table><thead><tr>${y.t[0].map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${y.t.slice(1).map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>` : `<ul>${y.map(c => `<li>${esc(c)}</li>`).join('')}</ul>`;
    return `<main class="note"><div class="head"><button data-act="noteback">${inQuiz ? '問題に戻る' : '一覧へ'}</button>${sym(u[0])}<span class="sub">${x.code}</span></div>
      <h1>${esc(x.name)}</h1><p class="sub">${notePrev ? `${S.read[u].n}回目・前回は${when(notePrev.at)}` : 'はじめて開いたノート'}</p><p class="lead">${esc(n.o)}</p>${n.b.map(([h, y]) => `<h2>${esc(h)}</h2>${body(y)}`).join('')}
      <h2>もっと詳しく</h2>${wikiLink(u)}${warn(u)}<p class="sub" style="margin-top:8px">圏外のときは、Kindle版で「${esc(x.name)}」を開いてください。</p>
      <p class="sub">根拠:${esc(n.s)}<br>${n.c ? `照合はまだ:${esc(n.c)}<br>` : ''}2026年4月1日時点の法令に基づく独自のまとめです。</p></main>
      ${inQuiz ? '' : `<div class="foot"><div>${nx ? `<button data-note="${nx}">次のノート</button>` : ''}${qs.length ? `<button class="go" data-unit="${u}">${arm === 'unit' ? 'もう一度押すと始めます' : `この単元の4択を解く(${qs.length}問)`}</button>` : ''}</div></div>`}`;
  }
  const explain = q => `<div class="exp"><h3>ポイント</h3><p>${esc(q.e)}</p>${detail(q)}${study(q)}<p class="sub" style="margin:0">根拠:${esc(q.s)}<br>${q.v === 1 ? '主要な数字は2026年4月1日時点の資料と照合済み' : q.v === 2 ? '計算・理論の問題(法令の数字に左右されません)' : '法令の知識から作成(資料との個別照合はまだ)'}<br>細目:${esc(q.ox ? OXT[q.id] : TP[q.id])}・問題番号 ${q.id}${window.NO_OX.includes(q.id) ? '<br>計算問題。公表されている学科試験では、60問中2〜7問ほどです' : ''}</p></div>`;

  function oxView() {
    const s = S.ses.ox, it = s.items[s.i], q = BY[it.id], open = it.p != null, good = it.p === q.a;
    return `<main><div class="head"><button data-go="home">中断</button>${sym(q.f)}<span class="sub">一問一答</span><span class="num">${s.i + 1}/${s.items.length}</span></div>
      <p class="q sub" style="margin-bottom:8px">${esc(q.q)}</p><p class="q" style="font-size:19px;margin-top:0">${esc(q.t)}</p>
      ${open ? `<h2 role="status" style="margin-top:0;color:var(--${good ? 'ok' : 'ng'})">${good ? '正解' : '不正解'}(答えは${q.a ? '○' : '×'})</h2><p>${esc(q.why)}</p>${explain(q)}` : ''}</main>
      <div class="foot"><div>${open ? `${good ? `<button data-act="unsure" aria-pressed="${!!it.u}">自信なし</button>` : ''}<button class="go" data-act="next">${s.i === s.items.length - 1 ? '結果を見る' : '次へ'}</button>`
        : '<button class="oxb" data-pick="1" aria-label="正しい">○</button><button class="oxb" data-pick="0" aria-label="誤り">×</button>'}</div></div>`;
  }
  function quiz(k) {
    const s = S.ses[k], it = s.items[s.i], q = BY[it.id], open = it.p != null, last = s.i === s.items.length - 1;
    return `<main><div class="head"><button data-go="home">中断</button>${sym(q.f)}<span class="sub">${NAMES[k]}</span><span class="num">${s.i + 1}/${s.items.length}</span></div>
      <p class="q">${qtext(q)}</p>${open ? `<h2 style="margin-top:0;color:var(--${it.p === q.a ? 'ok' : 'ng'})" role="status">${it.p === q.a ? '正解' : '不正解'}</h2>` : ''}${options(q, it, open)}${open ? explain(q) : ''}</main>
      ${open ? `<div class="foot"><div>${it.p === q.a ? `<button data-act="unsure" aria-pressed="${!!it.u}">自信なし</button>` : ''}<button class="go" data-act="next">${last ? '結果を見る' : '次へ'}</button></div></div>` : ''}`;
  }
  const clock = s => `${pad(Math.floor(s / 60))}:${pad(Math.floor(s % 60))}`;
  function mock() {
    const s = S.ses.mock, it = s.items[s.i], q = BY[it.id], done = s.items.filter(i => i.p != null).length;
    if (s.list) return `<main><div class="head"><button data-act="list">問題に戻る</button><span class="num" id="clock">${clock(s.left)}</span></div><h2>解答状況 ${done}/${s.items.length}</h2>
      <p class="sub">「未」は未解答、「後」は後で見直す問題です。</p><div class="grid">${s.items.map((x, i) => `<button data-jump="${i}" aria-pressed="${x.p != null}">${i + 1}${x.m ? '後' : x.p == null ? '未' : ''}</button>`).join('')}</div>
      <p style="margin-top:20px"><button class="go" data-act="finish">${arm === 'finish' ? 'もう一度押すと採点します' : '採点する'}</button></p></main>`;
    return `<main><div class="head"><button data-go="home">中断</button><button data-act="list">一覧</button><span class="sub">${s.i + 1}/${s.items.length}</span><span class="num" id="clock">${clock(s.left)}</span></div>
      <p class="q">${qtext(q)}</p>${options(q, it, false)}<button data-act="mark" aria-pressed="${!!it.m}">後で見直す</button></main>
      <div class="foot"><div><button data-act="prev" ${s.i ? '' : 'disabled'}>前へ</button><button class="go" data-act="mnext">${s.i === s.items.length - 1 ? '一覧へ' : '次へ'}</button></div></div>`;
  }
  let R = null;
  function result() {
    const n = R.items.length, ok = R.items.filter(i => i.p === BY[i.id].a).length;
    const fs = Object.keys(FIELDS).map(f => { const x = R.items.filter(i => BY[i.id].f === f); return [f, x.length, x.filter(i => i.p === BY[i.id].a).length]; }).filter(x => x[1]);
    const miss = R.items.filter(i => i.p !== BY[i.id].a);
    return `<main><h2>${NAMES[R.k]}の結果</h2><p class="score">${ok}<span style="font-size:22px"> / ${n}問</span></p>
      <p>${R.k === 'mock' ? (n === 60 ? (ok >= PASS ? `合格ライン${PASS}問を超えました。` : `合格ラインまであと${PASS - ok}問です。`) : '') : ''}${miss.length ? '間違えた問題は明日の復習に入ります。' : '全問正解です。'}</p>
      ${fs.map(([f, a, b]) => `<div style="--c:${FIELDS[f][1]};margin:12px 0"><span>${FIELDS[f][0]}</span> <span class="num">${b}/${a}</span><div class="bar"><i style="width:${b / a * 100}%"></i></div></div>`).join('')}
      ${miss.length ? `<h2>間違えた問題</h2>${miss.map(i => `<details><summary>${esc(BY[i.id].t || BY[i.id].q.split('\n')[0])}</summary>${BY[i.id].ox ? `<p>答えは${BY[i.id].a ? '○' : '×'}。${esc(BY[i.id].why)}</p>` : `<p class="q">${qtext(BY[i.id])}</p>${options(BY[i.id], i, true)}`}${explain(BY[i.id])}</details>`).join('')}` : ''}</main>
      <div class="foot"><div><button class="go" data-go="home">ホームへ</button></div></div>`;
  }
  function log() {
    const r = Object.entries(S.rec).filter(([id]) => BY[id]).map(x => x[1]), n = r.reduce((a, x) => a + x.n, 0), wait = r.filter(x => x.due).length, rows = rowsNow();
    const table = m => `<h3>${MN[m]}</h3><table><thead><tr><th>分野</th><th>アプリ</th><th>過去問道場</th><th>正答率</th></tr></thead><tbody>${Object.keys(FIELDS).map(f => { const x = rows.filter(r => r.f === f && r.m === m), t = rate(x), c = k => { const s = rate(x.filter(r => r.k === k)); return s.n ? `${s.ok}/${s.n}` : '―'; }; return `<tr><td>${FIELDS[f][0]}</td><td>${c('app')}</td><td>${c('dojo')}</td><td class="num">${t.n >= MIN[m] ? pct(t) : '不足'}</td></tr>`; }).join('')}</tbody></table>`;
    const weakList = m => { const w = weakOf(rows, m).slice(0, 5); return `<h3>${MN[m]}</h3>${w.length ? w.map(w => `<div style="--c:${FIELDS[w.f][1]};margin:12px 0">${esc(w.t)} <span class="num">${w.ok}/${w.n}</span><div class="bar"><i style="width:${w.ok / w.n * 100}%"></i></div></div>`).join('') : `<p class="sub">${weakTopics(rows, m).length ? '目立って弱い細目はありません。' : `まだ判断できません。同じ細目を${MIN[m]}件以上解くと表示します。`}</p>`}`; };
    return `<main><div class="head"><button data-go="home">戻る</button><b>記録</b></div>
      <h2>受検日</h2><input type="date" id="exam" aria-label="受検日" value="${S.exam || ''}"><p class="sub" style="margin-top:8px">2027年は2月1日〜28日、3月1日〜24日に受検できます。</p>
      <h2>成績の一覧</h2><p class="sub">各問題の直近の解答による成績です。○×は勘でも半分当たるため、4択とは足さず、別々に集計します。「不足」は件数が少なく、まだ判断できない分野です。</p>
      ${table('four')}${table('ox')}
      <h2>弱い細目</h2><p class="sub">4択は${MIN.four}件、○×は${MIN.ox}件以上の解答があるものから、勘で当たる分を除いて選びます。○×でも弱ければ知識の不足、○×はできて4択だけ弱ければ、選択肢の比較や計算の練習不足が考えられます。</p>
      ${weakList('four')}${weakList('ox')}
      <p>アプリでのべ${n}問に解答、復習待ち${wait}問</p>
      <h2>過去問道場のCSV</h2><p class="sub">${S.dojo.length ? `${S.dojo.length}件を取り込み済み(4択${dojoN('four')}件、○×${dojoN('ox')}件、${S.dojo[0][0]}〜${S.dojo.at(-1)[0]})。` : ''}4択と一問一答のCSVを、それぞれ選んでください。形式は自動で見分け、増えた分だけ追加します。内容は端末の外に送られません。</p>
      <label class="file"><input type="file" id="csv">CSVを選ぶ</label><p id="csvmsg" role="alert">${esc(csvMsg)}</p>${dojoMiss(S.dojo).length ? `<button class="go" data-go="miss">間違えた問題を解き直す(${dojoMiss(S.dojo).length}問)</button>` : ""}
      <h2>AIに相談する</h2><p class="sub">成績のまとめと相談文をコピーして、ClaudeやGPTに貼り付けてください。</p>
      <button class="go" data-act="ai">相談用のまとめをコピー</button><textarea id="aitext" aria-label="相談用のまとめ" readonly hidden></textarea><p id="aimsg" role="alert"></p>
      <h2>解答履歴</h2><p class="sub">${S.history.length ? `${S.history.length}件を記録しています。` : 'これから解く問題を1問ずつ記録します。'}日時、選んだ答え、初回かどうかが入ったCSVです。ClaudeやGPTに添付して分析できます。</p>
      <button data-act="exportcsv" ${S.history.length ? '' : 'disabled'}>解答履歴をCSVで保存</button>
      <h2>バックアップ</h2><p class="sub">記録はこのスマホの中だけにあります。機種変更や、ブラウザのデータを消す前に、ファイルに保存してください。</p>
      <div class="row"><button class="go" data-act="exportjson">バックアップをファイルに保存</button></div>
      <label class="file"><input type="file" id="jsonfile">保存したファイルから復元</label>
      <p class="sub" style="margin-top:14px">文字でコピーして移すこともできます。</p>
      <textarea id="data" aria-label="バックアップデータ" spellcheck="false">${esc(JSON.stringify({...S, ses: {}}))}</textarea>
      <div class="row"><button data-act="copy">コピー</button><button data-act="load">${arm === 'load' ? 'もう一度押すと上書きします' : '貼り付けた記録を読み込む'}</button></div>
      <p role="status">${esc(note)}</p></main>`;
  }

  let csvMsg = '';
  function aiText() {
    const rows = rowsNow(), fr = x => { const s = rate(x); return s.n ? `${s.ok}/${s.n}` : 'なし'; };
    const byField = m => Object.keys(FIELDS).map(f => { const x = rows.filter(r => r.f === f && r.m === m), t = rate(x); return `${FIELDS[f][0]}:${t.n ? `${t.ok}/${t.n}(${t.n >= MIN[m] ? pct(t) : 'データ不足'}) 内訳 アプリ${fr(x.filter(r => r.k === 'app'))}|過去問道場${fr(x.filter(r => r.k === 'dojo'))}` : '解答なし'}`; });
    const weak = m => { const w = weakOf(rows, m).slice(0, 6); return w.length ? w.map(w => `${FIELDS[w.f][0]}>${w.t}:${w.ok}/${w.n}(${pct(w)})`) : ['該当なし(解答の件数が足りない場合を含む)']; };
    const daysOf = m => { const d = {}; for (const r of S.dojo) if (!r[3] === (m === 'four')) { const x = d[r[0]] ||= [0, 0]; x[0]++; x[1] += r[4]; } return Object.entries(d).slice(-7).map(([d, x]) => `${d}:${x[1]}/${x[0]}(${Math.round(x[1] / x[0] * 100)}%)`); };
    return ['FP2級 学科試験の学習状況です。', `作成日:${today()}`, `受検予定日:${S.exam ? `${S.exam}(あと${daysTo(today(), S.exam)}日)` : '未定(2027年2月または3月)'}`, '法令基準日:2026年4月1日', '合格基準:四答択一60問中36問', '',
      '※4択と○×(一問一答)は別の指標です。足したり、正答率を直接比べたりしないでください。勘で当たる割合は、4択が約25%、○×が約50%です。', '',
      ...['four', 'ox'].flatMap(m => [`【${MN[m]} 分野別(各問題の直近の解答)】`, ...byField(m), '', `【${MN[m]} 弱い細目(${MIN[m]}件以上)】`, ...weak(m), '']),
      ...['four', 'ox'].flatMap(m => daysOf(m).length ? [`【過去問道場 ${MN[m]} 学習日別(すべての解答)】`, ...daysOf(m), ''] : []),
      `アプリの復習待ち:${Object.entries(S.rec).filter(([id, x]) => BY[id] && x.due).length}問`, '', '【相談したいこと】', '学習時間は1日30分〜1時間です。4択と○×を分けて読み、知識不足か、4択での練習不足かを見分けたうえで、優先すべき細目と理由、次の1週間の計画を提案してください。件数が少ない項目は、判断の確かさも教えてください。'].join('\n');
  }
  let missF = '';
  function miss() {
    const all = dojoMiss(S.dojo), rows = rowsNow(), wt = {};
    for (const m of ['four', 'ox']) for (const w of weakTopics(rows, m, 1)) wt[w.f + w.t] = Math.min(wt[w.f + w.t] ?? 1, w.known);   // 弱い方の形式で並べる
    const fs = Object.keys(FIELDS).filter(f => all.some(x => x.f === f)), list = all.filter(x => !missF || x.f === missF).sort((a, b) => wt[a.f + a.t] - wt[b.f + b.t] || (a.f + a.t < b.f + b.t ? -1 : a.f + a.t > b.f + b.t ? 1 : 0));
    let t = '';
    return `<main><div class="head"><button data-go="log">戻る</button><b>過去問道場の解き直し</b></div>
      <p style="margin-top:16px">直近の解答が誤りだったのは、4択が${all.filter(x => x.four).length}問、一問一答の肢が${all.reduce((a, x) => a + x.n.length, 0)}件です。苦手な細目から並べています。</p>
      <p class="sub">リンクを開くには電波が必要です。解き直した後に新しいCSVを読み込むと、正解した分は一覧から消えます。</p>
      <div class="row">${['', ...fs].map(f => `<button data-miss="${f}" aria-pressed="${missF === f}">${f ? FIELDS[f][0] : 'すべて'}</button>`).join('')}</div>
      ${list.map(x => { const h = x.f + x.t === t ? '' : `<h2 style="font-size:17px">${esc(x.t)}</h2>`; t = x.f + x.t; return `${h}<a class="lnk" target="_blank" rel="noopener" href="https://fp2-siken.com/kakomon/${encodeURI(x.src)}.html"><span>${esc(x.name)}</span><span class="sub">${[x.four ? '4択' : '', x.n.length ? '肢' + esc(x.n.join('・')) : ''].filter(Boolean).join('、')}</span></a>`; }).join('')}</main>`;
  }
  function render() {
    clearInterval(timer);
    if (NAMES[view] && !S.ses[view]) view = 'home';
    const keep = document.getElementById('data')?.value;
    app.innerHTML = view === 'home' ? home() : view === 'log' ? log() : view === 'miss' ? miss() : view === 'notes' ? notes() : view === 'note' ? noteView() : view === 'result' ? result() : view === 'mock' ? mock() : view === 'ox' ? oxView() : quiz(view);
    if (view === 'log' && keep != null && arm) document.getElementById('data').value = keep;
    if (view === 'mock') timer = setInterval(tick, 1000);
  }
  let lastTick = Date.now();
  function tick() {
    const now = Date.now(), dt = (now - lastTick) / 1000; lastTick = now;
    if (document.hidden || dt > 5) return;                          // 画面を閉じている間は止める
    const s = S.ses.mock; if (!s) return;
    s.left = Math.max(0, s.left - dt);
    const c = document.getElementById('clock'); if (c) c.textContent = clock(s.left);
    if (Math.floor(s.left) % 10 === 0) save();
    if (!s.left) finishMock();
  }
  function finishMock() {
    const s = S.ses.mock;
    for (const it of s.items) { record(it, 'mock'); S.rec[it.id] = grade(S.rec[it.id], it.p === BY[it.id].a, false, today()); bump(); }
    R = {k: 'mock', items: s.items}; delete S.ses.mock; save(); go('result');
  }
  const acts = {
    noteback() { const y = noteY; go(noteBack); scrollTo(0, y); },
    exportcsv() { download(`fp2-history-${today()}.csv`, historyCsv(S.history, BY, id => TP[id.split('-')[0]], NAMES), 'text/csv;charset=utf-8'); },
    exportjson() { download(`fp2-backup-${today()}.json`, JSON.stringify(S), 'application/json'); },
    daily() { S.ses.daily ? go('daily') : start('daily', pickDaily(QS, S.rec, today(), 10, Math.random, rowsNow(), TP, window.NO_OX)); },
    ox() { S.ses.ox ? go('ox') : start('ox', pickDaily(OX, S.rec, today(), 20, Math.random, rowsNow(), OXT, [], 'ox')); },
    async ai() {
      const t = document.getElementById('aitext'), m = document.getElementById('aimsg'); t.value = aiText(); t.hidden = false;
      try { await navigator.clipboard.writeText(t.value); m.textContent = 'コピーしました。'; } catch { t.select(); m.textContent = '自動でコピーできません。選択された文字を長押ししてコピーしてください。'; }
    },
    place() { S.ses.place ? go('place') : start('place', shuffle(pickPerField(QS, 10, window.NO_OX))); },
    mock() { lastTick = Date.now(); S.ses.mock ? go('mock') : start('mock', pickPerField(QS, 10, window.NO_OX), {left: MOCK_SEC}); },
    next() {
      const s = S.ses[view];
      if (s.i < s.items.length - 1) { s.i++; save(); render(); scrollTo(0, 0); return; }
      R = {k: view, items: s.items}; if (view === 'place') S.placed = true;
      delete S.ses[view]; save(); go('result');
    },
    unsure() { const s = S.ses[view], it = s.items[s.i]; it.u = !it.u; const h = S.history.findLast(h => h.id === it.id && h.at === it.h); if (h) h.unsure = it.u; S.rec[it.id] = grade(it.prev, true, it.u, it.d || today()); save(); const y = scrollY; render(); scrollTo(0, y); },
    prev() { S.ses.mock.i--; save(); render(); scrollTo(0, 0); },
    mnext() { const s = S.ses.mock; if (s.i === s.items.length - 1) s.list = true; else s.i++; save(); render(); scrollTo(0, 0); },
    mark() { const s = S.ses.mock, it = s.items[s.i]; it.m = !it.m; save(); render(); },
    list() { const s = S.ses.mock; s.list = !s.list; arm = ''; save(); render(); scrollTo(0, 0); },
    finish() { if (arm === 'finish') finishMock(); else { arm = 'finish'; render(); } },
    async copy() {
      if (arm) { arm = ''; note = ''; render(); }
      const t = document.getElementById('data'); t.value = JSON.stringify({...S, ses: {}});
      try { await navigator.clipboard.writeText(t.value); note = 'コピーしました。'; } catch { t.select(); note = '自動でコピーできません。選択された文字を長押ししてコピーしてください。'; }
      document.querySelector('p[role=status]').textContent = note;
    },
    load() {
      let o = null; try { o = cleanState(JSON.parse(document.getElementById('data').value)); } catch { }
      if (!o) { note = '読み込めませんでした。コピーした文字がすべて貼り付けられているか確認してください。'; document.querySelector('p[role=status]').textContent = note; return; }
      if (arm !== 'load') { arm = 'load'; render(); return; }
      S = prune(o); save(); arm = ''; note = ''; csvMsg = ''; render(); document.querySelector('p[role=status]').textContent = '読み込みました。';
    }
  };
  app.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || b.disabled) return;
    const d = b.dataset;
    if (d.go) go(d.go);
    else if (d.note) { if (view !== 'note') { noteBack = view; noteY = scrollY; } openNote(d.note); }
    else if (d.unit) { if (S.ses.field?.items.some(i => i.p != null) && arm !== 'unit') { const y = scrollY; arm = 'unit'; render(); scrollTo(0, y); } else start('field', shuffle(unitQs(d.unit))); }
    else if (d.miss != null) { missF = d.miss; render(); }
    else if (d.act) acts[d.act]();
    else if (d.field) start('field', shuffle(QS.filter(q => q.f === d.field)));
    else if (d.jump) { const s = S.ses.mock; s.i = +d.jump; s.list = false; arm = ''; save(); render(); scrollTo(0, 0); }
    else if (d.pick) {
      const s = S.ses[view], it = s.items[s.i], y = scrollY; it.p = +d.pick;
      if (view !== 'mock') { record(it, view); it.prev = S.rec[it.id] || null; it.d = today(); S.rec[it.id] = grade(it.prev, it.p === BY[it.id].a, false, it.d); bump(); }
      save(); render(); scrollTo(0, y);
      if (view !== 'mock' && view !== 'ox') document.querySelector('h2[role=status]')?.scrollIntoView({block: 'center'});
    }
  });
  app.addEventListener('change', async e => {
    if (e.target.id === 'jsonfile' && e.target.files[0]) {
      let o = null; try { o = cleanState(JSON.parse(await e.target.files[0].text())); } catch { }
      if (o) { document.getElementById('data').value = JSON.stringify(o); arm = 'load'; note = `${Object.keys(o.rec).length}問分の記録と、解答履歴${o.history.length}件が入っています。今の記録と入れ替えるには「もう一度押すと上書きします」を押してください。`; }
      else { arm = ''; note = '読み込めませんでした。このアプリで保存したバックアップファイルか確認してください。'; }
      render(); document.querySelector('p[role=status]').scrollIntoView({block: 'center'}); return;
    }
    if (e.target.id === 'csv' && e.target.files[0]) {
      const b = await e.target.files[0].arrayBuffer(); let t;
      try { t = new TextDecoder('utf-8', {fatal: true}).decode(b); } catch { t = new TextDecoder('shift_jis').decode(b); }
      const p = parseDojo(t);
      if (!p || !p.list.length) csvMsg = '読み込めませんでした。FP2級の過去問道場から出力した成績のCSVか確認してください。';
      else { const m = mergeDojo(S.dojo, p.list); S.dojo = m.list; save(); csvMsg = `${MN[p.m]}のCSVです。${m.added}件を追加しました。重複${p.list.length - m.added}件${p.skip ? `、読み取れない行${p.skip}件` : ''}。`; }
      const y = scrollY; render(); scrollTo(0, y); return;
    } if (e.target.id === 'exam') { S.exam = e.target.value || null; save(); if (arm) { arm = ''; note = ''; render(); } document.getElementById('data').value = JSON.stringify({...S, ses: {}}); } });
  document.addEventListener('visibilitychange', () => { lastTick = Date.now(); if (document.hidden) { if (view === 'mock') save(); } else if (view === 'home') render(); });
  app.addEventListener('toggle', e => { if (e.target.classList?.contains('more') && e.target.open !== more) { more = e.target.open; try { localStorage.setItem('fp2-more', more ? '1' : '0'); } catch { } } }, true);
  addEventListener('storage', e => { if (e.key === KEY) location.reload(); });   // 別タブで進めた記録を上書きしない
  render();
  if ('serviceWorker' in navigator && self.top === self && location.protocol === 'https:' || location.hostname === 'localhost')
    navigator.serviceWorker?.register('sw.js', {updateViaCache: 'none'}).catch(() => { });
  navigator.storage?.persist?.().catch(() => { });
}
