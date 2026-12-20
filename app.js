/* 冷蔵庫レシピ — app.js
 * データはすべて localStorage（このブラウザ内）に保存します。
 * AIは各利用者が入力した Gemini APIキーで直接呼び出します。
 */
(() => {
'use strict';

// ---------- 定数 ----------
const API_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const DEFAULT_MODELS = ['gemini-flash-lite-latest', 'gemini-flash-latest'];
const SEASONING_PRESETS = [
  ['塩', 1], ['こしょう', 1], ['砂糖', 1], ['しょうゆ', 1], ['みりん', 1], ['酒', 1], ['酢', 1], ['みそ', 1],
  ['サラダ油', 1], ['ごま油', 1], ['オリーブオイル', 0], ['バター', 0], ['マヨネーズ', 1], ['ケチャップ', 1],
  ['ウスターソース', 0], ['中濃ソース', 0], ['めんつゆ', 0], ['ポン酢', 0], ['和風だしの素', 0], ['鶏がらスープの素', 0],
  ['コンソメ', 0], ['オイスターソース', 0], ['豆板醤', 0], ['片栗粉', 0], ['小麦粉', 0], ['パン粉', 0],
  ['にんにく（チューブ）', 0], ['しょうが（チューブ）', 0], ['白ごま', 0], ['カレー粉', 0], ['一味・七味', 0], ['顆粒和風だし', 0]
];
const GENRES = ['炒め物', '煮物', '焼き物', '揚げ物', '蒸し物・レンジ', 'スープ・汁物', 'サラダ・和え物', 'ご飯もの・丼', '麺類'];
const EQUIP = [['microwave', '電子レンジ'], ['oven', 'オーブン'], ['toaster', 'オーブントースター'], ['grill', '魚焼きグリル'], ['ricecooker', '炊飯器']];
const DISH_COLORS = ['#e2462c', '#2f7a50', '#c27c00', '#3a6fd8'];
const MAX_PICK = 4;
const K = { settings: 'rf.settings', seas: 'rf.seasonings', pantry: 'rf.pantry', hist: 'rf.history', session: 'rf.session', cache: 'rf.recipeCache' };

// ---------- 保存 ----------
const load = (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { toast('保存できませんでした（ブラウザの容量不足の可能性）'); } };

const settings = Object.assign({ apiKey: '', model: DEFAULT_MODELS[0], adults: 2, kids: 0, avoidDays: 14, avoidOn: true, fTime: '', fDiff: '', genres: [], burners: 2, equip: { microwave: true, ricecooker: true } }, load(K.settings, {}));
let seasonings = load(K.seas, null) || SEASONING_PRESETS.map(([name, have]) => ({ name, have: !!have, custom: false }));
if (!settings.v2) { if (settings.model === 'gemini-flash-latest') settings.model = 'gemini-flash-lite-latest'; settings.v2 = true; save(K.settings, settings); }
const pantry = Object.assign({ must: [], opt: [] }, load(K.pantry, {}));
let hist = load(K.hist, []);
let session = load(K.session, null);
let recipeCache = load(K.cache, {});

const saveSettings = () => save(K.settings, settings);
const saveSeas = () => save(K.seas, seasonings);
const savePantry = () => save(K.pantry, pantry);
const saveHist = () => save(K.hist, hist);

// ---------- ユーティリティ ----------
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const HEART = '<svg class="hrt" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3 4.5 6.7 4.5c2.1 0 3.6 1.2 5.3 3 1.7-1.8 3.2-3 5.3-3 3.7 0 5.8 3.9 4.3 7.3C19.5 16.4 12 21 12 21Z"/></svg>';
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseYmd = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const servingsOf = () => settings.adults + settings.kids * 0.5;
const fmtNum = (n) => (Math.round(n * 10) / 10).toString();

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}

function splitItems(text) {
  return text
    .replace(/([一-龠々ァ-ヶー])と(?=[一-龠々ァ-ヶー])/g, '$1、')
    .replace(/(です|でした|あります|ある)$/g, '')
    .split(/[、,，。・\s\/／]+|それから|あと(?=\S)/)
    .map((s) => s.trim())
    .filter((s) => s && s.length <= 30);
}

// ---------- 画面切り替え ----------
function showView(name) {
  $$('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + name));
  $$('.tab').forEach((t) => t.classList.toggle('active', t.dataset.view === name));
  if (name === 'calendar') renderCalendar();
  renderMultiBar();
  window.scrollTo(0, 0);
}
$$('.tab').forEach((t) => t.addEventListener('click', () => showView(t.dataset.view)));
document.addEventListener('click', (e) => {
  const g = e.target.closest('[data-goto]');
  if (g) showView(g.dataset.goto);
});

function renderHeader() {
  const s = servingsOf();
  $('#servingSummary').textContent = settings.kids ? `${fmtNum(s)}人前（大人${settings.adults}・子ども${settings.kids}）` : `${fmtNum(s)}人前`;
  $('#onboard').hidden = !!settings.apiKey;
}

// ---------- 食材 ----------
function renderPantry() {
  for (const kind of ['must', 'opt']) {
    const ul = kind === 'must' ? $('#chipsMust') : $('#chipsOpt');
    ul.innerHTML = pantry[kind].map((n, i) =>
      `<li class="chip"><button class="nm" data-move="${kind}" data-i="${i}" title="もう一方に移す">${esc(n)}</button><button class="x" data-del="${kind}" data-i="${i}" aria-label="${esc(n)}を削除">×</button></li>`
    ).join('');
  }
}
function addItems(kind, text) {
  const items = splitItems(text);
  let added = 0;
  for (const it of items) {
    if (pantry.must.includes(it) || pantry.opt.includes(it)) continue;
    pantry[kind].push(it);
    added++;
  }
  savePantry();
  renderPantry();
  return added;
}
$$('[data-add]').forEach((b) => b.addEventListener('click', () => {
  const kind = b.dataset.add;
  const inp = kind === 'must' ? $('#inMust') : $('#inOpt');
  if (!inp.value.trim()) { inp.focus(); return; }
  addItems(kind, inp.value);
  inp.value = '';
  inp.focus();
}));
[['#inMust', 'must'], ['#inOpt', 'opt']].forEach(([sel, kind]) => {
  $(sel).addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); $(`[data-add="${kind}"]`).click(); }
  });
});
document.addEventListener('click', (e) => {
  const mv = e.target.closest('[data-move]');
  if (mv) {
    const from = mv.dataset.move, to = from === 'must' ? 'opt' : 'must';
    const [it] = pantry[from].splice(+mv.dataset.i, 1);
    pantry[to].push(it);
    savePantry(); renderPantry();
    return;
  }
  const del = e.target.closest('[data-del]');
  if (del) {
    pantry[del.dataset.del].splice(+del.dataset.i, 1);
    savePantry(); renderPantry();
  }
});

// ---------- 音声入力 ----------
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null;
if (SR) {
  $$('[data-mic]').forEach((b) => {
    b.hidden = false;
    b.addEventListener('click', () => startVoice(b));
  });
}
function startVoice(btn) {
  if (rec) { rec.stop(); return; }
  const kind = btn.dataset.mic;
  rec = new SR();
  rec.lang = 'ja-JP';
  rec.interimResults = false;
  rec.maxAlternatives = 1;
  btn.classList.add('on');
  $('#listening').hidden = false;
  rec.onresult = (e) => {
    const text = [...e.results].map((r) => r[0].transcript).join('、');
    const n = addItems(kind, text);
    toast(n ? `「${text}」から${n}件追加しました` : `「${text}」：追加できる食材がありませんでした`);
  };
  rec.onerror = (e) => {
    const m = { 'not-allowed': 'マイクの使用が許可されていません', 'no-speech': '声が聞き取れませんでした', network: '音声認識にはネット接続が必要です' }[e.error];
    toast(m || '音声入力でエラーが起きました');
  };
  rec.onend = () => { btn.classList.remove('on'); $('#listening').hidden = true; rec = null; };
  try { rec.start(); } catch { rec.onend(); }
}

// ---------- 調味料 ----------
function renderSeas() {
  $('#chipsSeas').innerHTML = seasonings.map((s, i) =>
    `<li class="chip ${s.have ? 'have' : ''} ${s.custom ? 'custom' : ''}"><button class="nm" data-seas="${i}" aria-pressed="${s.have}">${esc(s.name)}</button>${s.custom ? `<button class="x" data-seasdel="${i}" aria-label="${esc(s.name)}を削除">×</button>` : ''}</li>`
  ).join('');
}
$('#chipsSeas').addEventListener('click', (e) => {
  const b = e.target.closest('[data-seas]');
  if (b) { const s = seasonings[+b.dataset.seas]; s.have = !s.have; saveSeas(); renderSeas(); return; }
  const d = e.target.closest('[data-seasdel]');
  if (d) { seasonings.splice(+d.dataset.seasdel, 1); saveSeas(); renderSeas(); }
});
function addSeas() {
  const inp = $('#inSeas');
  for (const name of splitItems(inp.value)) {
    const ex = seasonings.find((s) => s.name === name);
    if (ex) ex.have = true; else seasonings.push({ name, have: true, custom: true });
  }
  inp.value = '';
  saveSeas(); renderSeas();
}
$('#addSeas').addEventListener('click', addSeas);
$('#inSeas').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); addSeas(); } });

// ---------- 人数・条件 ----------
function renderSettings() {
  $('#adults').textContent = settings.adults;
  $('#kids').textContent = settings.kids;
  $('#avoidDays').value = String(settings.avoidDays);
  $('#fAvoid').checked = settings.avoidOn;
  $('#fTime').value = settings.fTime;
  $('#fDiff').value = settings.fDiff;
  $('#fAvoid').nextElementSibling.textContent = `マンネリ防止：直近${settings.avoidDays}日間に作った料理を候補から外す`;
  $('#apiKey').value = settings.apiKey;
  $('#burners').value = String(settings.burners);
  $('#chipsGenre').innerHTML = GENRES.map((g) => `<li class="chip ${settings.genres.includes(g) ? 'have' : ''}"><button class="nm" data-genre="${esc(g)}" aria-pressed="${settings.genres.includes(g)}">${esc(g)}</button></li>`).join('');
  $('#chipsEquip').innerHTML = EQUIP.map(([k, n]) => `<li class="chip ${settings.equip[k] ? 'have' : ''}"><button class="nm" data-equip="${k}" aria-pressed="${!!settings.equip[k]}">${esc(n)}</button></li>`).join('');
  fillModelSelect(settings.modelList || DEFAULT_MODELS);
  renderHeader();
}
$$('[data-step]').forEach((b) => b.addEventListener('click', () => {
  const k = b.dataset.step, min = k === 'adults' ? 0 : 0;
  settings[k] = Math.max(min, Math.min(12, settings[k] + Number(b.dataset.d)));
  if (settings.adults + settings.kids === 0) settings[k] = 1;
  saveSettings(); renderSettings();
}));
$('#avoidDays').addEventListener('change', (e) => { settings.avoidDays = Number(e.target.value); saveSettings(); renderSettings(); });
$('#fAvoid').addEventListener('change', (e) => { settings.avoidOn = e.target.checked; saveSettings(); });
$('#chipsGenre').addEventListener('click', (e) => {
  const b = e.target.closest('[data-genre]'); if (!b) return;
  const g = b.dataset.genre;
  settings.genres = settings.genres.includes(g) ? settings.genres.filter((x) => x !== g) : [...settings.genres, g];
  saveSettings(); renderSettings();
});
$('#chipsEquip').addEventListener('click', (e) => {
  const b = e.target.closest('[data-equip]'); if (!b) return;
  settings.equip[b.dataset.equip] = !settings.equip[b.dataset.equip];
  saveSettings(); renderSettings();
});
$('#burners').addEventListener('change', (e) => { settings.burners = Number(e.target.value); saveSettings(); });
$('#fTime').addEventListener('change', (e) => { settings.fTime = e.target.value; saveSettings(); });
$('#fDiff').addEventListener('change', (e) => { settings.fDiff = e.target.value; saveSettings(); });

// ---------- APIキー・モデル ----------
function fillModelSelect(list) {
  const sel = $('#model');
  const all = [...new Set([settings.model, ...list])].filter(Boolean);
  sel.innerHTML = all.map((m) => `<option value="${esc(m)}">${esc(m)}</option>`).join('');
  sel.value = settings.model;
}
$('#toggleKey').addEventListener('click', (e) => {
  const i = $('#apiKey');
  i.type = i.type === 'password' ? 'text' : 'password';
  e.currentTarget.textContent = i.type === 'password' ? '表示' : '隠す';
});
$('#model').addEventListener('change', (e) => { settings.model = e.target.value; saveSettings(); });
$('#saveKey').addEventListener('click', () => {
  settings.apiKey = $('#apiKey').value.trim();
  settings.model = $('#model').value;
  saveSettings(); renderHeader();
  setApiStatus(settings.apiKey ? '保存しました。「接続テスト」で確認できます。' : 'APIキーを削除しました。', true);
});
function setApiStatus(msg, ok) {
  const s = $('#apiStatus');
  s.textContent = msg;
  s.className = 'status ' + (ok ? 'ok' : 'ng');
}
$('#loadModels').addEventListener('click', async (e) => {
  const key = $('#apiKey').value.trim();
  if (!key) { setApiStatus('先にAPIキーを入力してください。', false); return; }
  const btn = e.currentTarget; btn.disabled = true;
  try {
    const res = await fetch(`${API_BASE}/models?pageSize=200`, { headers: { 'x-goog-api-key': key } });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw apiError(res.status, data);
    const list = (data.models || [])
      .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
      .map((m) => m.name.replace(/^models\//, ''))
      .filter((n) => /^gemini/.test(n) && !/(embed|image|tts|audio|live|vision|robotics|computer)/i.test(n));
    settings.modelList = [...new Set([...DEFAULT_MODELS, ...list])];
    saveSettings(); fillModelSelect(settings.modelList);
    setApiStatus(`${list.length}個のモデルが使えます。迷ったら「gemini-flash-lite-latest」がおすすめです（混雑しにくく速い）。`, true);
  } catch (err) { setApiStatus(err.message, false); }
  btn.disabled = false;
});
$('#testKey').addEventListener('click', async (e) => {
  const key = $('#apiKey').value.trim();
  if (!key) { setApiStatus('APIキーを入力してください。', false); return; }
  const btn = e.currentTarget; btn.disabled = true;
  setApiStatus('確認中…', true);
  try {
    const out = await callGemini('「OK」とだけ返してください。', null, { key, model: $('#model').value, json: false, noFallback: true });
    setApiStatus(`接続できました（${$('#model').value}）：${String(out).slice(0, 20)}`, true);
  } catch (err) { setApiStatus(err.message, false); }
  btn.disabled = false;
});

// ---------- Gemini 呼び出し ----------
// 無料枠の回数上限は「モデルごと」に別々。混雑(503)や上限(429)のときは同じモデルで粘らず、
// 別のモデルに切り替えて1回だけ試す。1日の上限に達したモデルは当日中は使わない。
const EXHAUSTED_KEY = 'rf.exhausted';
function exhaustedToday() {
  const d = load(EXHAUSTED_KEY, {});
  return d.date === quotaDay() ? d.models || [] : [];
}
function markExhausted(model) {
  const list = exhaustedToday();
  if (!list.includes(model)) list.push(model);
  save(EXHAUSTED_KEY, { date: quotaDay(), models: list });
}
// 無料枠の1日の上限は太平洋時間0時にリセットされる
function quotaDay() {
  try { return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' }); }
  catch { return new Date(Date.now() - 17 * 3600e3).toISOString().slice(0, 10); }
}
function isDailyQuota(data) {
  const s = JSON.stringify(data?.error?.details || []) + (data?.error?.message || '');
  return /PerDay|per day|daily/i.test(s);
}
function apiError(status, data) {
  const msg = data?.error?.message || '';
  let m;
  if (status === 400 && /api key/i.test(msg)) m = 'APIキーが正しくありません。設定画面で貼り付け直してください。';
  else if (status === 400) m = `リクエストが受け付けられませんでした（${msg.slice(0, 80)}）`;
  else if (status === 401 || status === 403) m = 'このAPIキーでは利用できません。キーが有効か確認してください。';
  else if (status === 404) m = 'このモデルは使えません。設定画面で「一覧を取得」してモデルを選び直してください。';
  else if (status === 429 && isDailyQuota(data)) m = '今日の無料枠を使い切りました。日本時間17時ごろ（夏時間中は16時ごろ）にリセットされます。';
  else if (status === 429) m = '短時間に使いすぎました。1分ほど待ってからもう一度お試しください。';
  else if (status >= 500) m = 'Geminiが混み合っています。数分おいてからもう一度お試しください。';
  else m = `エラーが起きました（${status}）`;
  const e = new Error(m); e.status = status; e.daily = status === 429 && isDailyQuota(data); return e;
}
async function callGeminiOnce(model, key, prompt, schema, opt) {
  const body = {
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: { temperature: opt.temperature ?? 0.9 }
  };
  if (opt.system) body.systemInstruction = { parts: [{ text: opt.system }] };
  if (opt.json !== false) {
    body.generationConfig.responseMimeType = 'application/json';
    if (schema) body.generationConfig.responseSchema = schema;
  }
  let res;
  try {
    res = await fetch(`${API_BASE}/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify(body),
      signal: opt.signal
    });
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new Error('通信できませんでした。インターネット接続を確認してください。');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw apiError(res.status, data);
  const cand = data.candidates?.[0];
  const text = (cand?.content?.parts || []).filter((p) => !p.thought && typeof p.text === 'string').map((p) => p.text).join('');
  if (!text) {
    const r = cand?.finishReason || data.promptFeedback?.blockReason || '不明';
    throw new Error(`AIから回答が得られませんでした（理由：${r}）。もう一度お試しください。`);
  }
  if (opt.json === false) return text;
  try { return JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, '')); }
  catch { throw new Error('AIの回答を読み取れませんでした。もう一度お試しください。'); }
}
function fallbackModels(first) {
  const stable = (settings.modelList || []).filter((m) => /flash/.test(m) && !/(preview|exp|pro|thinking)/i.test(m));
  return [...new Set([first, ...DEFAULT_MODELS, ...stable])];
}
async function callGemini(prompt, schema, opt = {}) {
  const key = opt.key || settings.apiKey;
  if (!key) throw new Error('Gemini APIキーが未設定です。「設定」から登録してください。');
  const first = opt.model || settings.model;
  if (opt.noFallback) return callGeminiOnce(first, key, prompt, schema, opt);
  const skip = exhaustedToday();
  const order = fallbackModels(first).filter((m) => !skip.includes(m)).slice(0, 2); // 最大2モデル＝最大2回まで
  if (!order.length) throw new Error('今日はどのモデルも無料枠を使い切りました。日本時間17時ごろ（夏時間中は16時ごろ）にリセットされます。');
  let lastErr;
  for (const model of order) {
    try {
      const out = await callGeminiOnce(model, key, prompt, schema, opt);
      if (model !== first) toast(`混雑のため ${model} で作りました`);
      return out;
    } catch (err) {
      if (err.name === 'AbortError') throw err;
      lastErr = err;
      if (err.daily) markExhausted(model);
      if (!(err.status >= 500 || err.status === 429 || err.status === 404)) throw err; // キー不正などは切り替えても無駄
    }
  }
  throw lastErr;
}

const S = (type, extra = {}) => ({ type, ...extra });
const ITEM = S('OBJECT', {
  properties: { name: S('STRING'), amount: S('NUMBER', { nullable: true }), unit: S('STRING'), note: S('STRING', { nullable: true }) },
  required: ['name', 'amount', 'unit']
});
const RECIPE_SCHEMA = S('OBJECT', {
  properties: {
    title: S('STRING'),
    summary: S('STRING'),
    servings: S('NUMBER'),
    time_min: S('INTEGER'),
    difficulty: S('STRING', { enum: ['かんたん', 'ふつう', '本格'] }),
    ingredients: S('ARRAY', { items: ITEM }),
    seasonings: S('ARRAY', { items: ITEM }),
    steps: S('ARRAY', { items: S('OBJECT', { properties: { text: S('STRING'), timer_sec: S('INTEGER', { nullable: true }) }, required: ['text', 'timer_sec'] }) }),
    tips: S('ARRAY', { items: S('STRING') }),
    uses: S('ARRAY', { items: S('STRING') }),
    genre: S('STRING', { enum: GENRES })
  },
  required: ['genre', 'title', 'summary', 'servings', 'time_min', 'difficulty', 'ingredients', 'seasonings', 'steps', 'tips', 'uses']
});
// 提案とレシピを1回の呼び出しでまとめて受け取る（無料枠の回数を節約）
const SUGGEST_SCHEMA = S('OBJECT', { properties: { suggestions: S('ARRAY', { items: RECIPE_SCHEMA }) }, required: ['suggestions'] });
const RECIPE_RULES = (sv) => `- servingsは${sv}、分量はすべて${sv}人前で書く
- amountは数値（例：0.5、2、150）。「少々」「適量」「ひとつまみ」はamountをnullにしてunitに書く
- ingredientsは食材（水を含めてよい）、seasoningsは調味料。noteは「一口大に切る」など下ごしらえの補足（なければnull）
- stepsは1つの手順に1〜2動作で、5〜9手順。焼く・煮る・蒸らす・レンジ加熱など待ち時間がある手順はtimer_secに秒数を入れ、それ以外はnull
- tipsはおいしく作るコツを1〜2個
- usesには使う食材（調味料は除く）を書く
- time_minは下ごしらえを含む目安の分数
- genreは料理の種類（${GENRES.join('／')}のどれか1つ）`;

const SYSTEM = 'あなたは日本の家庭料理に詳しい料理アシスタントです。冷蔵庫にある食材と家にある調味料だけで作れる、現実的でおいしい家庭料理を提案します。指定されていない食材や調味料は絶対に使いません（水は使ってよい）。分量は日本の家庭で一般的な単位（g、ml、個、本、枚、大さじ、小さじ、カップなど）で示します。';

function recentTitles() {
  const since = new Date(); since.setDate(since.getDate() - settings.avoidDays);
  const s = ymd(since);
  return [...new Set(hist.filter((h) => h.date >= s).map((h) => h.title))];
}
function buildContext() {
  return {
    must: [...pantry.must],
    opt: [...pantry.opt],
    seas: seasonings.filter((s) => s.have).map((s) => s.name),
    adults: settings.adults,
    kids: settings.kids,
    servings: servingsOf(),
    time: settings.fTime,
    diff: settings.fDiff,
    avoid: settings.avoidOn ? recentTitles() : [],
    genres: [...settings.genres],
    burners: settings.burners,
    equip: EQUIP.filter(([k]) => settings.equip[k]).map(([, n]) => n)
  };
}
function conditionText(c) {
  const lines = [
    `【必ず使う食材】${c.must.length ? c.must.join('、') + '（どの料理にもこれらを全部使う）' : 'なし'}`,
    `【あれば使う食材】${c.opt.length ? c.opt.join('、') + '（使っても使わなくてもよい）' : 'なし'}`,
    `【使える調味料】${c.seas.length ? c.seas.join('、') : 'なし'}（これ以外の調味料は使わない。水は可）`,
    `【人数】${c.kids ? `大人${c.adults}人・子ども${c.kids}人（子どもは大人の半量として合計${fmtNum(c.servings)}人前）` : `${fmtNum(c.servings)}人前`}`,
    `【調理時間】${c.time ? c.time + '分以内' : '指定なし'}`,
    `【難易度】${c.diff || '指定なし'}`
  ];
  if (c.genres?.length) lines.push(`【料理の種類】${c.genres.join('、')}（この種類の料理だけを出す）`);
  if (c.burners) lines.push(`【台所の設備】コンロ${c.burners}口${c.equip?.length ? '、' + c.equip.join('、') : ''}（これ以外の調理器具が必要な料理は出さない）`);
  if (c.avoid.length) lines.push(`【避ける料理】${c.avoid.join('、')}（最近作ったので、同じ料理やよく似た料理は出さない）`);
  return lines.join('\n');
}

// ---------- 提案 ----------
const POT_SVG = '<svg class="pot" viewBox="0 0 64 64" aria-hidden="true"><path class="steam" d="M22 18c-3-4 3-6 0-10" stroke="#e2462c" stroke-width="3" fill="none" stroke-linecap="round"/><path class="steam" d="M32 18c-3-4 3-6 0-10" stroke="#e2462c" stroke-width="3" fill="none" stroke-linecap="round"/><path class="steam" d="M42 18c-3-4 3-6 0-10" stroke="#e2462c" stroke-width="3" fill="none" stroke-linecap="round"/><rect x="10" y="26" width="44" height="26" rx="8" fill="#1f5c3a"/><rect x="6" y="22" width="52" height="7" rx="3.5" fill="#2f7a50"/><rect x="2" y="32" width="8" height="5" rx="2.5" fill="#1f5c3a"/><rect x="54" y="32" width="8" height="5" rx="2.5" fill="#1f5c3a"/></svg>';
let suggestCtrl = null;

$('#btnSuggest').addEventListener('click', async () => {
  const out = $('#results');
  if (!settings.apiKey) { out.innerHTML = '<p class="err">Gemini APIキーが未設定です。「設定」から登録してください。</p>'; return; }
  // 入力欄に残っている文字も取り込む
  if ($('#inMust').value.trim()) { addItems('must', $('#inMust').value); $('#inMust').value = ''; }
  if ($('#inOpt').value.trim()) { addItems('opt', $('#inOpt').value); $('#inOpt').value = ''; }
  if (!pantry.must.length && !pantry.opt.length) { out.innerHTML = '<p class="err">食材を1つ以上入力してください。</p>'; return; }

  const ctx = buildContext();
  const btn = $('#btnSuggest');
  btn.disabled = true;
  suggestCtrl?.abort(); suggestCtrl = new AbortController();
  out.innerHTML = `<div class="loading">${POT_SVG}レシピを考えています…（20〜40秒ほどかかります）</div>`;
  out.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const prompt = `${conditionText(ctx)}\n\n上の条件で作れる家庭料理を5品、それぞれ材料と作り方まで含めて提案してください。\n- 料理名は分かりやすい一般的な名前にする\n${ctx.genres.length > 1 ? '- 5品は【料理の種類】の中でなるべく種類を振り分ける\n' : ctx.genres.length ? '' : '- 5品は和・洋・中や調理法（炒める・煮る・焼くなど）が偏らないようにする\n'}- summaryは40字以内で味や特徴を書く\n${RECIPE_RULES(fmtNum(ctx.servings))}`;
  try {
    const data = await callGemini(prompt, SUGGEST_SCHEMA, { system: SYSTEM, signal: suggestCtrl.signal });
    const list = (data.suggestions || []).filter((s) => s && s.title).map((r) => ({ ...r, servings: Number(r.servings) || ctx.servings, createdAt: Date.now() }));
    if (!list.length) throw new Error('提案が見つかりませんでした。食材や条件を変えてお試しください。');
    session = { ctx, suggestions: list, picked: [], plans: {}, at: Date.now() };
    save(K.session, session);
    renderResults();
  } catch (err) {
    if (err.name !== 'AbortError') out.innerHTML = `<p class="err">${esc(err.message)}</p>`;
  }
  btn.disabled = false;
});

const CHECK_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z"/></svg>';
function renderResults() {
  const out = $('#results');
  if (!session?.suggestions?.length) { out.innerHTML = ''; renderMultiBar(); return; }
  session.picked ||= []; session.plans ||= {};
  const c = session.ctx;
  out.innerHTML = `<div class="res-head"><h2>おすすめ ${session.suggestions.length}品</h2><small>${esc(fmtNum(c.servings))}人前・${esc(c.must.concat(c.opt).slice(0, 4).join('、'))}${c.must.length + c.opt.length > 4 ? ' ほか' : ''}</small></div>
    <p class="hint pick-hint">右の「選ぶ」で2〜${MAX_PICK}品を選ぶと、まとめて調理できます。</p>` +
    session.suggestions.map((s, i) => {
      const pi = session.picked.indexOf(i);
      const col = pi >= 0 ? DISH_COLORS[pi] : '';
      return `
      <div class="sug ${pi >= 0 ? 'picked' : ''}" ${pi >= 0 ? `style="--dc:${col}"` : ''}>
        <button class="sug-main" data-sug="${i}">
          <h3>${esc(s.title)}</h3>
          <p>${esc(s.summary)}</p>
          <div class="meta"><span class="tag t">${esc(s.time_min)}分</span>${s.genre ? `<span class="tag g">${esc(s.genre)}</span>` : ''}<span class="tag">${esc(s.difficulty)}</span>${(s.uses || []).slice(0, 4).map((u) => `<span class="tag">${esc(u)}</span>`).join('')}</div>
        </button>
        <button class="pick" data-pick="${i}" aria-pressed="${pi >= 0}" aria-label="${esc(s.title)}を${pi >= 0 ? '選択から外す' : '選ぶ'}">${pi >= 0 ? `<span class="pnum">${pi + 1}</span>` : CHECK_SVG}<span>${pi >= 0 ? '選択中' : '選ぶ'}</span></button>
      </div>`;
    }).join('');
  renderMultiBar();
}
function renderMultiBar() {
  const n = session?.picked?.length || 0;
  const show = n >= 2 && $('#view-search').classList.contains('active');
  $('#multiBar').hidden = !show;
  document.body.classList.toggle('has-bar', show);
  $('#pickGo').textContent = `${n}品をまとめて作る`;
}
$('#results').addEventListener('click', (e) => {
  const pk = e.target.closest('[data-pick]');
  if (pk) {
    const i = +pk.dataset.pick;
    const at = session.picked.indexOf(i);
    if (at >= 0) session.picked.splice(at, 1);
    else if (session.picked.length >= MAX_PICK) { toast(`まとめて作れるのは${MAX_PICK}品までです`); return; }
    else session.picked.push(i);
    save(K.session, session); renderResults();
    return;
  }
  const b = e.target.closest('[data-sug]');
  if (b) openSuggestion(session.suggestions[+b.dataset.sug]);
});
$('#pickClear').addEventListener('click', () => { session.picked = []; save(K.session, session); renderResults(); });
$('#pickGo').addEventListener('click', () => openMulti());

// ---------- 詳細 ----------
let current = null; // { recipe, disp }
let multi = null;   // まとめて作る { dishes:[{recipe,color}], disp, plan }
let detailCtrl = null;

function cacheKey(title, ctx) { return [title, ctx.servings, ctx.must.join('|'), ctx.opt.join('|'), ctx.seas.length].join('#'); }

async function openSuggestion(sug) {
  multi = null;
  const ctx = session.ctx;
  const key = cacheKey(sug.title, ctx);
  openSheet();
  if (sug.steps?.length) { showRecipe(sug); return; }
  if (recipeCache[key]) { showRecipe(recipeCache[key]); return; }
  $('#detailBody').innerHTML = `<h2 class="d-title" id="dTitle">${esc(sug.title)}</h2><div class="loading">${POT_SVG}レシピを書いています…</div>`;
  detailCtrl?.abort(); detailCtrl = new AbortController();
  const prompt = `${conditionText(ctx)}\n\n上の条件で「${sug.title}」のレシピを作ってください（概要：${sug.summary}）。\n- servingsは${fmtNum(ctx.servings)}、分量はすべて${fmtNum(ctx.servings)}人前で書く\n- amountは数値（例：0.5、2、150）。「少々」「適量」「ひとつまみ」はamountをnullにしてunitに書く\n- ingredientsは食材（水を含めてよい）、seasoningsは調味料。noteは「一口大に切る」など下ごしらえの補足（なければnull）\n- stepsは1つの手順に1〜2動作で、6〜10手順。焼く・煮る・蒸らす・レンジ加熱など待ち時間がある手順はtimer_secに秒数を入れ、それ以外はnull\n- tipsはおいしく作るコツを2〜3個`;
  try {
    const r = await callGemini(prompt, RECIPE_SCHEMA, { system: SYSTEM, temperature: 0.6, signal: detailCtrl.signal });
    if (!r?.steps?.length) throw new Error('レシピを作れませんでした。もう一度お試しください。');
    r.title = r.title || sug.title;
    r.summary = r.summary || sug.summary;
    r.servings = Number(r.servings) || ctx.servings;
    r.createdAt = Date.now();
    recipeCache[key] = r;
    const keys = Object.keys(recipeCache);
    if (keys.length > 30) keys.sort((a, b) => (recipeCache[a].createdAt || 0) - (recipeCache[b].createdAt || 0)).slice(0, keys.length - 30).forEach((k) => delete recipeCache[k]);
    save(K.cache, recipeCache);
    if (!$('#detail').hidden) showRecipe(r);
  } catch (err) {
    if (err.name !== 'AbortError') $('#detailBody').insertAdjacentHTML('beforeend', `<p class="err">${esc(err.message)}</p>`);
    $('.sheet-body .loading')?.remove();
  }
}

function openSheet() {
  $('#detail').hidden = false;
  $('#detail').scrollTop = 0;
  document.body.style.overflow = 'hidden';
  window.history.pushState({ sheet: 'detail' }, '');
  sheetPushed = true;
}
let sheetPushed = false;
let ignorePop = 0;
function closeSheet(fromPop) {
  detailCtrl?.abort();
  planCtrl?.abort();
  multi = null;
  $('#detail').hidden = true;
  document.body.style.overflow = '';
  if (!fromPop && sheetPushed) { sheetPushed = false; ignorePop++; window.history.back(); }
  sheetPushed = false;
}
$('#closeDetail').addEventListener('click', () => closeSheet(false));
window.addEventListener('popstate', () => {
  if (ignorePop) { ignorePop--; return; }
  if (!$('#cook').hidden) { closeCook(true); return; }
  if (!$('#detail').hidden) closeSheet(true);
});

// 分量の換算と表示
const SPOON = /^(大さじ|小さじ)/;
const COUNT = /^(個|本|枚|株|玉|片|束|パック|切れ|尾|丁|袋|缶|かけ|房|合)/;
function frac(v, step) {
  const q = Math.round(v / step) * step;
  if (q <= 0) return null;
  const whole = Math.floor(q + 1e-9), rest = Math.round((q - whole) * 12) / 12;
  const f = { 0: '', [1 / 4]: '1/4', [1 / 3]: '1/3', [1 / 2]: '1/2', [2 / 3]: '2/3', [3 / 4]: '3/4' };
  const key = Object.keys(f).find((k) => Math.abs(Number(k) - rest) < 0.02);
  const fs = key !== undefined ? f[key] : fmtNum(rest);
  if (!whole) return fs;
  return fs ? `${whole}と${fs}` : String(whole);
}
function fmtAmount(item, factor) {
  const unit = item.unit || '';
  if (item.amount === null || item.amount === undefined || isNaN(item.amount)) return unit || '適量';
  const v = item.amount * factor;
  if (SPOON.test(unit)) return `${unit}${frac(v, 0.25) ?? '少々'}`;
  if (/^カップ/.test(unit)) return `${frac(v, 0.25) ?? '少々'}${unit}`;
  if (/^(g|ml|cc|グラム|ミリリットル)$/i.test(unit)) {
    const r = v >= 100 ? Math.round(v / 10) * 10 : v >= 20 ? Math.round(v / 5) * 5 : Math.max(1, Math.round(v));
    return `${r}${unit}`;
  }
  if (COUNT.test(unit) || !unit) return `${frac(v, v < 1 ? 0.25 : 0.5) ?? '少し'}${unit}`;
  return `${frac(v, 0.5) ?? fmtNum(v)}${unit}`;
}
function ingRows(items, factor) {
  return (items || []).map((it) => `<tr><td>${esc(it.name)}${it.note ? `<span class="note">${esc(it.note)}</span>` : ''}</td><td class="amt">${esc(fmtAmount(it, factor))}</td></tr>`).join('');
}
const fmtTimer = (sec) => `${Math.floor(sec / 60)}:${pad(sec % 60)}`;
const timerLabel = (sec) => sec >= 60 ? `${Math.round(sec / 60)}分` : `${sec}秒`;

function showRecipe(r, disp, back) {
  multi = null;
  current = { recipe: r, disp: disp || servingsOf(), back: back || null };
  renderRecipe();
}
function renderRecipe() {
  const { recipe: r, disp } = current;
  const factor = disp / (r.servings || disp);
  $('#detailBody').innerHTML = `
    ${current.back ? '<button class="btn ghost back-multi" data-back-multi>← まとめて作る画面に戻る</button>' : ''}
    <h2 class="d-title" id="dTitle">${esc(r.title)}</h2>
    <div class="meta"><span class="tag t">${esc(r.time_min)}分</span><span class="tag">${esc(r.difficulty)}</span></div>
    ${r.summary ? `<p class="d-sum">${esc(r.summary)}</p>` : ''}
    <div class="d-actions">
      <button class="btn accent big" id="startCook">調理モード</button>
      <button class="btn primary big" id="madeIt">作った！</button>
    </div>
    <div class="serv">
      <span>分量</span>
      <button class="icon-btn" data-serv="-0.5" aria-label="減らす">−</button>
      <output>${esc(fmtNum(disp))}人前</output>
      <button class="icon-btn" data-serv="0.5" aria-label="増やす">＋</button>
      ${disp !== r.servings ? `<button class="btn ghost" data-serv="reset">元に戻す</button>` : ''}
      <small>AIが${esc(fmtNum(r.servings))}人前で作ったレシピを換算しています</small>
    </div>
    <h3>材料</h3>
    <table class="ing"><tbody>${ingRows(r.ingredients, factor)}</tbody></table>
    <h3>調味料</h3>
    <table class="ing"><tbody>${ingRows(r.seasonings, factor) || '<tr><td>なし</td><td></td></tr>'}</tbody></table>
    <h3>作り方</h3>
    <ol class="d-steps">${r.steps.map((s) => `<li>${esc(s.text)}${s.timer_sec ? `<br><span class="tm">タイマー ${esc(timerLabel(s.timer_sec))}</span>` : ''}</li>`).join('')}</ol>
    ${r.tips?.length ? `<h3>コツ</h3><ul class="tips">${r.tips.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
    <p class="hint">分量や加熱時間は目安です。火の通りや味を確かめながら調整してください。</p>`;
}
$('#detailBody').addEventListener('click', (e) => {
  if (multi) { onMultiClick(e); return; }
  if (e.target.closest('[data-back-multi]') && current?.back) { multi = current.back; current = null; renderMulti(); $('#detail').scrollTop = 0; return; }
  const sv = e.target.closest('[data-serv]');
  if (sv && current) {
    current.disp = sv.dataset.serv === 'reset' ? current.recipe.servings : Math.max(0.5, Math.min(20, current.disp + Number(sv.dataset.serv)));
    renderRecipe();
    return;
  }
  if (e.target.closest('#startCook')) openCook({ dishes: [{ recipe: current.recipe }], disp: current.disp, mode: 'tabs' });
  if (e.target.closest('#madeIt')) openMade([{ recipe: current.recipe }], current.disp);
});

// ---------- まとめて作る ----------
function multiKey(dishes) { return dishes.map((d) => d.recipe.title).join('｜'); }
function openMulti() {
  const dishes = session.picked.map((i, n) => ({ recipe: session.suggestions[i], color: DISH_COLORS[n] }));
  multi = { dishes, disp: servingsOf(), plan: session.plans?.[multiKey(dishes)] || null, loading: false };
  current = null;
  openSheet();
  renderMulti();
}
const dot = (c) => `<i class="dot" style="background:${c}"></i>`;
function mergedIngredients(dishes, disp) {
  const map = new Map();
  for (const d of dishes) {
    const f = disp / (d.recipe.servings || disp);
    for (const [kind, list] of [['ing', d.recipe.ingredients], ['seas', d.recipe.seasonings]]) {
      for (const it of list || []) {
        const key = kind + '|' + it.name + '|' + (it.unit || '');
        const row = map.get(key) || { kind, name: it.name, unit: it.unit, amount: 0, colors: [] };
        if (it.amount === null || it.amount === undefined || isNaN(it.amount) || row.amount === null) row.amount = null;
        else row.amount += it.amount * f;
        if (!row.colors.includes(d.color)) row.colors.push(d.color);
        map.set(key, row);
      }
    }
  }
  return [...map.values()];
}
function mergedRows(rows) {
  return rows.map((r) => `<tr><td>${r.colors.map(dot).join('')}${esc(r.name)}</td><td class="amt">${esc(fmtAmount(r, 1))}</td></tr>`).join('');
}
function planHtml(plan, dishes) {
  return `<div class="plan">
    <p class="plan-sum"><b>約${esc(plan.total_min)}分</b>　${esc(plan.overview || '')}</p>
    <ol class="d-steps plan-steps">${plan.steps.map((st) => {
      const d = dishes[st.dish - 1];
      return `<li style="--dc:${d ? d.color : 'var(--sub)'}"><span class="dl">${esc(d ? d.recipe.title : '共通の下ごしらえ')}</span>${esc(st.text)}${st.timer_sec ? `<br><span class="tm">タイマー ${esc(timerLabel(st.timer_sec))}</span>` : ''}${st.note ? `<span class="pn">${esc(st.note)}</span>` : ''}</li>`;
    }).join('')}</ol></div>`;
}
function renderMulti() {
  const { dishes, disp, plan, loading } = multi;
  const rows = mergedIngredients(dishes, disp);
  const total = Math.max(...dishes.map((d) => Number(d.recipe.time_min) || 0));
  $('#detailBody').innerHTML = `
    <h2 class="d-title" id="dTitle">${dishes.length}品をまとめて作る</h2>
    <ul class="multi-dishes">${dishes.map((d, i) => `<li style="--dc:${d.color}"><span class="mn">${i + 1}</span><span class="mt">${esc(d.recipe.title)}</span><span class="tag t">${esc(d.recipe.time_min)}分</span></li>`).join('')}</ul>
    <div class="serv">
      <span>分量</span>
      <button class="icon-btn" data-mserv="-0.5" aria-label="減らす">−</button>
      <output>各${esc(fmtNum(disp))}人前</output>
      <button class="icon-btn" data-mserv="0.5" aria-label="増やす">＋</button>
    </div>
    <div class="mode-cards">
      <div class="mode">
        <h3>料理ごとに進める</h3>
        <p>料理をタブで切り替えながら、自分のペースで進めます。タイマーは同時にいくつでも動かせます。</p>
        <button class="btn primary big" data-act="tabs">料理ごとに調理開始</button>
      </div>
      <div class="mode">
        <h3>AIに段取りを組んでもらう</h3>
        <p>待ち時間を使って1本の手順に組み直し、全部がなるべく同じころに完成するようにします（コンロ${esc(settings.burners)}口${EQUIP.filter(([k]) => settings.equip[k]).length ? '・' + EQUIP.filter(([k]) => settings.equip[k]).map(([, n]) => n).join('・') : ''}）。</p>
        ${plan
          ? `<button class="btn accent big" data-act="plan">段取りで調理開始</button><button class="btn ghost" data-act="replan">段取りを作り直す</button>`
          : `<button class="btn accent big" data-act="makeplan" ${loading ? 'disabled' : ''}>${loading ? '段取りを考えています…' : '段取りを作る（AIを1回使います）'}</button>`}
      </div>
    </div>
    <div id="planArea">${loading ? `<div class="loading">${POT_SVG}段取りを考えています…（20秒ほど）</div>` : plan ? `<h3>段取り</h3>${planHtml(plan, dishes)}` : ''}</div>
    <h3>まとめ材料（${esc(fmtNum(disp))}人前 × ${dishes.length}品）</h3>
    <table class="ing"><tbody>${mergedRows(rows.filter((r) => r.kind === 'ing'))}</tbody></table>
    <h3>調味料</h3>
    <table class="ing"><tbody>${mergedRows(rows.filter((r) => r.kind === 'seas')) || '<tr><td>なし</td><td></td></tr>'}</tbody></table>
    <p class="hint">色の印は、その材料を使う料理です。1品だけで調理するときは、一覧から料理名をタップしてください。いちばん長い料理は約${esc(total)}分です。</p>
    <button class="btn primary big made-all" data-act="made">全部作った！</button>`;
}
let planCtrl = null;
async function makePlan() {
  const { dishes } = multi;
  multi.loading = true; renderMulti();
  planCtrl?.abort(); planCtrl = new AbortController();
  const equip = EQUIP.filter(([k]) => settings.equip[k]).map(([, n]) => n);
  const body = dishes.map((d, i) => `料理${i + 1}：${d.recipe.title}\n` + d.recipe.steps.map((st, j) => `  ${j + 1}. ${st.text}${st.timer_sec ? `（${timerLabel(st.timer_sec)}）` : ''}`).join('\n')).join('\n\n');
  const prompt = `次の${dishes.length}品を1人で同時に作ります。\n【台所の設備】コンロ${settings.burners}口${equip.length ? '、' + equip.join('、') : ''}\n\n${body}\n\n全部の料理がなるべく同じころにできあがるように、作業を1本の手順に組み直してください。\n- 洗う・切る・計量などの下ごしらえは、料理をまたいでまとめてよい。複数の料理にまたがる手順はdishを0にする\n- それ以外の手順は、dishに料理番号（1〜${dishes.length}）を入れる\n- 煮る・焼く・蒸らす・レンジ加熱など待ち時間がある手順はtimer_secに秒数を入れ、待っている間にできる作業をすぐ次に置く。その場合noteに「タイマーを動かしたまま次へ」などと短く書く（なければnull）\n- 同時に使うコンロは${settings.burners}口まで。設備にない器具は使わない\n- 各料理の作業内容は変えず、順番と組み合わせだけを変える。分量は書かない\n- 冷めるとおいしくない料理は最後に仕上げる\n- total_minは全体の目安の分数、overviewは段取りの要点を60字以内で`;
  const PLAN_SCHEMA = S('OBJECT', {
    properties: {
      total_min: S('INTEGER'),
      overview: S('STRING'),
      steps: S('ARRAY', { items: S('OBJECT', { properties: { dish: S('INTEGER'), text: S('STRING'), timer_sec: S('INTEGER', { nullable: true }), note: S('STRING', { nullable: true }) }, required: ['dish', 'text', 'timer_sec', 'note'] }) })
    },
    required: ['total_min', 'overview', 'steps']
  });
  try {
    const plan0 = await callGemini(prompt, PLAN_SCHEMA, { system: 'あなたは家庭料理の段取りが得意な料理アシスタントです。限られたコンロと時間で、複数の料理を効率よく同時に仕上げる手順を考えます。', temperature: 0.4, signal: planCtrl.signal });
    if (!multi || multiKey(multi.dishes) !== multiKey(dishes)) return;
    const plan = plan0;
    plan.steps = (plan.steps || []).filter((x) => x && x.text).map((x) => ({ ...x, dish: Number.isInteger(x.dish) && x.dish >= 0 && x.dish <= dishes.length ? x.dish : 0 }));
    if (!plan.steps.length) throw new Error('段取りを作れませんでした。もう一度お試しください。');
    multi.plan = plan;
    session.plans ||= {}; session.plans[multiKey(dishes)] = plan; save(K.session, session);
    multi.loading = false; renderMulti();
    $('#planArea').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (err) {
    if (!multi || err.name === 'AbortError') return;
    multi.loading = false; renderMulti();
    if (err.name !== 'AbortError') $('#planArea').innerHTML = `<p class="err">${esc(err.message)}</p>`;
  }
}
function onMultiClick(e) {
  const sv = e.target.closest('[data-mserv]');
  if (sv) { multi.disp = Math.max(0.5, Math.min(20, multi.disp + Number(sv.dataset.mserv))); renderMulti(); return; }
  const md = e.target.closest('.multi-dishes li');
  if (md) {
    const i = [...md.parentNode.children].indexOf(md);
    const r = multi.dishes[i].recipe, d = multi.disp;
    showRecipe(r, d, multi);
    $('#detail').scrollTop = 0;
    return;
  }
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (act === 'tabs') openCook({ dishes: multi.dishes, disp: multi.disp, mode: 'tabs' });
  else if (act === 'plan') openCook({ dishes: multi.dishes, disp: multi.disp, mode: 'plan', plan: multi.plan });
  else if (act === 'makeplan' || act === 'replan') makePlan();
  else if (act === 'made') openMade(multi.dishes, multi.disp);
}

// ---------- 作った！（カレンダー記録） ----------
let madeDishes = [], madeDisp = 0;
function openMade(dishes, disp) {
  madeDishes = dishes; madeDisp = disp;
  $('#madeDate').value = ymd(new Date());
  $('#madeList').innerHTML = dishes.map((d, i) => `<div class="made-row"><span class="mt">${d.color && dishes.length > 1 ? dot(d.color) : ''}${esc(d.recipe.title)}</span><label class="check"><input type="checkbox" data-good="${i}"> <span>おいしかった</span></label></div>`).join('');
  $('#madeModal').hidden = false;
  $('#madeSave').focus();
}
$('#madeCancel').addEventListener('click', () => { $('#madeModal').hidden = true; });
$('#madeModal').addEventListener('click', (e) => { if (e.target.id === 'madeModal') $('#madeModal').hidden = true; });
$('#madeSave').addEventListener('click', () => {
  const date = $('#madeDate').value || ymd(new Date());
  madeDishes.forEach((d, i) => {
    hist.push({ id: uid(), date, title: d.recipe.title, recipe: d.recipe, servings: madeDisp, good: !!$(`[data-good="${i}"]`)?.checked, savedAt: Date.now() });
  });
  saveHist();
  $('#madeModal').hidden = true;
  calSel = date; calMonth = parseYmd(date); calMonth.setDate(1);
  toast(madeDishes.length > 1 ? `${date.slice(5).replace('-', '/')} に${madeDishes.length}品を記録しました` : `${date.slice(5).replace('-', '/')} に「${madeDishes[0].recipe.title}」を記録しました`);
});

// ---------- 調理モード ----------
// cook = { dishes:[{recipe,color,idx,done}], disp, mode:'tabs'|'plan', plan, pi, active }
let cook = null, wakeLock = null, audioCtx = null;
let timers = [], timerIv = null;
async function requestWake() {
  try {
    if ('wakeLock' in navigator) {
      wakeLock = await navigator.wakeLock.request('screen');
      $('#wakeNote').textContent = '調理モード中は画面が消えません';
    } else $('#wakeNote').textContent = 'この端末では画面のスリープ防止が使えません';
  } catch { $('#wakeNote').textContent = '画面のスリープ防止を有効にできませんでした'; }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && !$('#cook').hidden) requestWake();
});
function openCook(opt) {
  cook = {
    dishes: opt.dishes.map((d, i) => ({ recipe: d.recipe, color: d.color || DISH_COLORS[i], idx: 0, done: false })),
    disp: opt.disp, mode: opt.mode, plan: opt.plan || null, pi: 0, active: 0
  };
  $('#cook').hidden = false;
  $('#cookIngrList').hidden = true;
  window.history.pushState({ sheet: 'cook' }, '');
  requestWake();
  renderCook();
}
function closeCook(fromPop) {
  $('#cook').hidden = true;
  timers = []; clearInterval(timerIv); timerIv = null;
  try { wakeLock?.release(); } catch {}
  wakeLock = null;
  if (!fromPop) { ignorePop++; window.history.back(); }
}
// 今表示している手順 { text, timer_sec, note, key, label, color, dishTitle }
function curStep() {
  if (cook.mode === 'plan') {
    const st = cook.plan.steps[cook.pi];
    const d = cook.dishes[st.dish - 1];
    return { text: st.text, timer_sec: st.timer_sec, note: st.note, key: 'p' + cook.pi, color: d ? d.color : '#8a958d', dishTitle: d ? d.recipe.title : '共通の下ごしらえ', label: `${d ? d.recipe.title : '下ごしらえ'}（段取り${cook.pi + 1}）` };
  }
  const d = cook.dishes[cook.active], st = d.recipe.steps[d.idx];
  return { text: st.text, timer_sec: st.timer_sec, note: null, key: cook.active + '-' + d.idx, color: d.color, dishTitle: d.recipe.title, label: `${d.recipe.title}（手順${d.idx + 1}）` };
}
function renderCook() {
  const multiDish = cook.dishes.length > 1;
  const st = curStep();
  // タブ
  const tabs = $('#cookTabs');
  tabs.hidden = !(multiDish && cook.mode === 'tabs');
  if (!tabs.hidden) {
    tabs.innerHTML = cook.dishes.map((d, i) => `<button role="tab" class="ctab ${i === cook.active ? 'on' : ''} ${d.done ? 'done' : ''}" style="--dc:${d.color}" data-ctab="${i}" aria-selected="${i === cook.active}">${d.done ? CHECK_SVG : ''}<span>${esc(d.recipe.title)}</span><small>${d.done ? '完成' : `${d.idx + 1}/${d.recipe.steps.length}`}</small></button>`).join('');
  }
  // 料理ラベル
  const lab = $('#cookDish');
  lab.hidden = !multiDish;
  lab.textContent = st.dishTitle;
  lab.style.setProperty('--dc', st.color);
  $('#cookText').textContent = st.text;
  $('#cookNote').hidden = !st.note;
  $('#cookNote').textContent = st.note || '';
  // 進み具合とボタン
  let i, n;
  if (cook.mode === 'plan') { i = cook.pi; n = cook.plan.steps.length; $('#cookCount').textContent = `段取り ${i + 1} / ${n}`; }
  else { const d = cook.dishes[cook.active]; i = d.idx; n = d.recipe.steps.length; $('#cookCount').textContent = multiDish ? `手順 ${i + 1} / ${n}` : `手順 ${i + 1} / ${n}`; }
  $('#cookPrev').disabled = i === 0;
  const last = i === n - 1;
  const allOthersDone = cook.mode === 'tabs' && cook.dishes.every((d, k) => k === cook.active || d.done);
  $('#cookNext').textContent = !last ? '次へ' : cook.mode === 'plan' || !multiDish || allOthersDone ? '完成！' : 'この料理は完成';
  // 材料
  $('#cookIngrList').innerHTML = multiDish
    ? mergedIngredients(cook.dishes, cook.disp).map((r) => `<div><span>${r.colors.map(dot).join('')}${esc(r.name)}</span><b>${esc(fmtAmount(r, 1))}</b></div>`).join('')
    : (() => { const r = cook.dishes[0].recipe, f = cook.disp / (r.servings || cook.disp); return [...(r.ingredients || []), ...(r.seasonings || [])].map((it) => `<div><span>${esc(it.name)}</span><b>${esc(fmtAmount(it, f))}</b></div>`).join(''); })();
  renderTimers();
}
function renderTimers() {
  if (!cook) return;
  const now = Date.now();
  const st = curStep();
  // 動いているタイマーの一覧
  $('#cookTimers').innerHTML = timers.map((t) => {
    const left = Math.ceil((t.end - now) / 1000);
    return `<div class="tchip ${left <= 0 ? 'ring' : ''}" style="--dc:${t.color}"><span class="tl">${esc(t.label)}</span><b>${left <= 0 ? '時間です！' : fmtTimer(left)}</b><button data-tstop="${t.id}" aria-label="タイマーを止める">×</button></div>`;
  }).join('');
  // この手順のタイマー
  const box = $('#cookTimer');
  const mine = timers.find((t) => t.key === st.key);
  if (mine) {
    const left = Math.ceil((mine.end - now) / 1000);
    box.hidden = false;
    box.classList.toggle('done', left <= 0);
    $('#timerOut').textContent = fmtTimer(Math.max(0, left));
    $('#timerBtn').textContent = '止める';
  } else if (st.timer_sec) {
    box.hidden = false; box.classList.remove('done');
    $('#timerOut').textContent = fmtTimer(st.timer_sec);
    $('#timerBtn').textContent = timers.length ? 'このタイマーも開始' : 'タイマー開始';
  } else box.hidden = true;
}
function beep() {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    for (let i = 0; i < 3; i++) {
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.frequency.value = 880; o.connect(g); g.connect(audioCtx.destination);
      const t = audioCtx.currentTime + i * 0.45;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.3, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
      o.start(t); o.stop(t + 0.4);
    }
  } catch {}
  navigator.vibrate?.([300, 150, 300, 150, 300]);
}
function tick() {
  const now = Date.now();
  for (const t of timers) {
    const left = Math.ceil((t.end - now) / 1000);
    if (left <= 0 && !t.rang) { t.rang = true; t.lastBeep = now; beep(); toast(`${t.label}のタイマーが終わりました`); }
    else if (left <= 0 && now - t.lastBeep > 5000 && left > -60) { t.lastBeep = now; beep(); }
  }
  renderTimers();
  if (!timers.length) { clearInterval(timerIv); timerIv = null; }
}
function stopTimerById(id) { timers = timers.filter((t) => t.id !== id); renderTimers(); }
$('#timerBtn').addEventListener('click', () => {
  const st = curStep();
  const mine = timers.find((t) => t.key === st.key);
  if (mine) { stopTimerById(mine.id); return; }
  if (!st.timer_sec) return;
  try { audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)(); audioCtx.resume(); } catch {}
  timers.push({ id: uid(), key: st.key, label: st.label, color: st.color, end: Date.now() + st.timer_sec * 1000, rang: false, lastBeep: 0 });
  if (!timerIv) timerIv = setInterval(tick, 250);
  renderTimers();
});
$('#cookTimers').addEventListener('click', (e) => {
  const b = e.target.closest('[data-tstop]');
  if (b) stopTimerById(b.dataset.tstop);
});
$('#cookTabs').addEventListener('click', (e) => {
  const b = e.target.closest('[data-ctab]');
  if (b) { cook.active = +b.dataset.ctab; renderCook(); }
});
function finishCook() {
  const dishes = cook.dishes, disp = cook.disp;
  closeCook(false);
  toast('おつかれさまでした！');
  setTimeout(() => openMade(dishes, disp), 300);
}
$('#cookPrev').addEventListener('click', () => {
  if (cook.mode === 'plan') { if (cook.pi > 0) cook.pi--; }
  else { const d = cook.dishes[cook.active]; if (d.idx > 0) { d.idx--; d.done = false; } }
  renderCook();
});
$('#cookNext').addEventListener('click', () => {
  if (cook.mode === 'plan') {
    if (cook.pi < cook.plan.steps.length - 1) { cook.pi++; renderCook(); } else finishCook();
    return;
  }
  const d = cook.dishes[cook.active];
  if (d.idx < d.recipe.steps.length - 1) { d.idx++; renderCook(); return; }
  d.done = true;
  const next = cook.dishes.findIndex((x) => !x.done);
  if (next < 0) { finishCook(); return; }
  toast(`「${d.recipe.title}」ができました`);
  cook.active = next;
  renderCook();
});
$('#cookClose').addEventListener('click', () => closeCook(false));
$('#cookIngr').addEventListener('click', () => { $('#cookIngrList').hidden = !$('#cookIngrList').hidden; });
document.addEventListener('keydown', (e) => {
  if ($('#cook').hidden) return;
  if (e.key === 'ArrowRight') $('#cookNext').click();
  if (e.key === 'ArrowLeft') $('#cookPrev').click();
});

// ---------- カレンダー ----------
let calMonth = new Date(); calMonth.setDate(1);
let calSel = ymd(new Date());
let pendingDel = null;
function renderCalendar() {
  const y = calMonth.getFullYear(), m = calMonth.getMonth();
  $('#calTitle').textContent = `${y}年${m + 1}月`;
  const first = new Date(y, m, 1).getDay();
  const days = new Date(y, m + 1, 0).getDate();
  const byDate = {};
  for (const h of hist) (byDate[h.date] ||= []).push(h);
  const today = ymd(new Date());
  let html = '';
  for (let i = 0; i < first; i++) html += '<div class="day blank"></div>';
  for (let d = 1; d <= days; d++) {
    const ds = `${y}-${pad(m + 1)}-${pad(d)}`, list = byDate[ds] || [];
    html += `<button class="day ${ds === today ? 'today' : ''} ${ds === calSel ? 'sel' : ''}" data-day="${ds}" aria-label="${m + 1}月${d}日 ${list.length}件${list.some((h) => h.good) ? '（おいしかったあり）' : ''}"><span class="n">${d}</span>${list.slice(0, 2).map((h) => `<span class="m ${h.good ? 'good' : ''}">${h.good ? '♥ ' : ''}${esc(h.title)}</span>`).join('')}${list.length > 2 ? `<span class="more">ほか${list.length - 2}件</span>` : ''}</button>`;
  }
  $('#calGrid').innerHTML = html;
  renderDay();
}
function renderDay() {
  const list = hist.filter((h) => h.date === calSel);
  const d = parseYmd(calSel);
  const wd = '日月火水木金土'[d.getDay()];
  $('#dayPanel').innerHTML = `<h2>${d.getMonth() + 1}月${d.getDate()}日（${wd}）</h2>` + (list.length
    ? list.map((h) => `<div class="entry"><span class="t">${h.good ? HEART : ''}${esc(h.title)}</span><button class="btn good-btn ${h.good ? 'on' : ''}" data-good-entry="${esc(h.id)}" aria-pressed="${!!h.good}">${HEART}おいしかった</button><button class="btn" data-view-entry="${esc(h.id)}">レシピ</button><button class="btn ${pendingDel === h.id ? 'accent' : ''}" data-del-entry="${esc(h.id)}">${pendingDel === h.id ? '本当に削除' : '削除'}</button></div>`).join('')
    : '<p class="hint">この日の記録はありません。レシピ画面の「作った！」で記録できます。</p>');
}
$('#calGrid').addEventListener('click', (e) => {
  const b = e.target.closest('[data-day]');
  if (b) { calSel = b.dataset.day; pendingDel = null; renderCalendar(); }
});
$('#calPrev').addEventListener('click', () => { calMonth.setMonth(calMonth.getMonth() - 1); renderCalendar(); });
$('#calNext').addEventListener('click', () => { calMonth.setMonth(calMonth.getMonth() + 1); renderCalendar(); });
$('#dayPanel').addEventListener('click', (e) => {
  const g = e.target.closest('[data-good-entry]');
  if (g) {
    const h = hist.find((x) => x.id === g.dataset.goodEntry);
    if (h) { h.good = !h.good; saveHist(); renderCalendar(); toast(h.good ? `「${h.title}」をおいしかった料理にしました` : 'チェックを外しました'); }
    return;
  }
  const v = e.target.closest('[data-view-entry]');
  if (v) {
    const h = hist.find((x) => x.id === v.dataset.viewEntry);
    if (h?.recipe) { openSheet(); showRecipe(h.recipe, h.servings || h.recipe.servings); }
    return;
  }
  const d = e.target.closest('[data-del-entry]');
  if (d) {
    const id = d.dataset.delEntry;
    if (pendingDel === id) {
      hist = hist.filter((x) => x.id !== id);
      saveHist(); pendingDel = null; renderCalendar(); toast('記録を削除しました');
    } else { pendingDel = id; renderDay(); }
  }
});

// ---------- バックアップ ----------
$('#exportData').addEventListener('click', () => {
  const { apiKey, ...rest } = settings;
  const data = { app: 'fridge-recipe', version: 1, exportedAt: new Date().toISOString(), settings: rest, seasonings, pantry, history: hist };
  const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `冷蔵庫レシピ_バックアップ_${ymd(new Date())}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast('バックアップを書き出しました');
});
$('#importData').addEventListener('change', async (e) => {
  const f = e.target.files?.[0];
  if (!f) return;
  try {
    const d = JSON.parse(await f.text());
    if (d.app !== 'fridge-recipe') throw new Error();
    if (d.settings) { const key = settings.apiKey; Object.assign(settings, d.settings, { apiKey: key }); saveSettings(); }
    if (Array.isArray(d.seasonings)) { seasonings = d.seasonings.filter((s) => s && s.name); saveSeas(); }
    if (d.pantry) { pantry.must = d.pantry.must || []; pantry.opt = d.pantry.opt || []; savePantry(); }
    if (Array.isArray(d.history)) { hist = d.history.filter((h) => h && h.date && h.title); saveHist(); }
    renderAll();
    toast('バックアップを読み込みました');
  } catch { toast('このファイルは読み込めませんでした'); }
  e.target.value = '';
});

// ---------- 起動 ----------
function renderAll() { renderSettings(); renderPantry(); renderSeas(); renderResults(); }
renderAll();

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  // 新しい版が届いたら1回だけ自動で再読み込みする（初回インストール時は除く）
  const hadController = !!navigator.serviceWorker.controller;
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloaded) return;
    reloaded = true;
    location.reload();
  });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' })
    .then((reg) => reg.update())
    .catch(() => {});
}
})();
