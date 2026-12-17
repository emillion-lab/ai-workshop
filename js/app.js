// AI Workshop page. All model text is inserted with textContent; conversation lives in memory only.
const API = 'https://ai-workshop.mihov-emil.workers.dev';
const $ = (id) => document.getElementById(id);

const INFO = {
  '@cf/openai/gpt-oss-120b': ['GPT-OSS 120B', 'OpenAI', 'тежка', 117, 'мисли преди отговор', 2025],
  '@cf/meta/llama-4-scout-17b-16e-instruct': ['Llama 4 Scout', 'Meta', 'тежка', 109, 'отговаря директно', 2025],
  '@cf/openai/gpt-oss-20b': ['GPT-OSS 20B', 'OpenAI', 'средна', 21, 'мисли преди отговор', 2025],
  '@cf/google/gemma-4-26b-a4b-it': ['Gemma 4 26B', 'Google', 'средна', 26, 'мисли преди отговор', 2026],
  '@cf/meta/llama-3.3-70b-instruct-fp8-fast': ['Llama 3.3 70B', 'Meta', 'тежка', 70, 'отговаря директно', 2024],
  '@cf/mistralai/mistral-small-3.1-24b-instruct': ['Mistral Small 3.1', 'Mistral', 'средна', 24, 'отговаря директно', 2025],
  '@cf/zai-org/glm-4.7-flash': ['GLM 4.7 Flash', 'Zhipu AI', 'средна', 31, 'мисли преди отговор', 2026],
  '@cf/ibm-granite/granite-4.0-h-micro': ['Granite 4 Micro', 'IBM', 'лека', 3, 'отговаря директно', 2025],
};
const nameOf = (m) => (INFO[m] ? `${INFO[m][0]} (${INFO[m][1]})` : m.split('/').pop());
const metaOf = (m) => (INFO[m] ? `${INFO[m][2]} категория · ${INFO[m][3]}B параметъра · ${INFO[m][4]} · ${INFO[m][5]}` : '');

const TABS = {
  agent: {
    intro: 'Агентът сам търси данни с инструменти (Wikipedia, историческо време, курсове на ЕЦБ, GitHub, Hacker News, arXiv, калкулатор) и показва всяка стъпка.',
    examples: ['Какво е било времето в София на 10 ноември 1989 г.?', 'Колко долара струваше 1 евро на 2 януари 2002 г. и колко струва днес? Каква е разликата в %?', 'Какви исторически събития са станали на днешната дата?', 'Кои са най-популярните open-source проекти за ServiceNow в GitHub?', 'Намери нови научни статии за прогнозиране на задръствания с AI'],
    model: '@cf/openai/gpt-oss-120b',
  },
  chat: { intro: 'Обикновен чат с избрания модел. Разговорът се пази само в този раздел.', examples: ['Обясни ITIL 4 с прост пример от таксиметров бизнес', 'Напиши кратко мотивационно писмо за роля Service Delivery Manager', 'Дай ми 5 идеи за малък бизнес с Tesla Model S'], model: '@cf/openai/gpt-oss-120b' },
  code: { intro: 'Помощник за програмиране: пиши какво ти трябва, получаваш код с бутон „Копирай“. Кодът не се изпълнява тук.', examples: ['Python скрипт, който чете CSV с курсове на такси и смята оборот по дни', 'JavaScript функция за разстояние между две GPS точки (Haversine)', 'SQL заявка: топ 10 клиенти по оборот за последните 30 дни'], model: '@cf/zai-org/glm-4.7-flash' },
  compare: { intro: 'Един въпрос към 2–3 модела едновременно — виж кой отговаря най-добре и най-бързо. Голям срещу малък, нов срещу стар.', examples: ['Ако влак тръгва в 9:40 и пътува 2 ч и 35 мин, кога пристига?', 'Каква е столицата на Австралия и защо не е Сидни?', 'Напиши хайку за София през зимата'], model: '' },
};

const st = { tab: 'agent', history: [], models: [], busy: false };

function h(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

// Plain text with ```code``` blocks rendered as <pre> + copy button.
function renderText(text) {
  const box = h('div', 'txt');
  const parts = String(text || '').split(/```/);
  parts.forEach((p, i) => {
    if (i % 2 === 0) { if (p.trim()) box.append(h('div', null, p.trim())); return; }
    const code = p.replace(/^[a-zA-Z0-9+#-]*\n/, '');
    const pre = h('pre'); pre.append(h('code', null, code));
    const b = h('button', null, 'Копирай');
    b.onclick = () => navigator.clipboard.writeText(code).then(() => { b.textContent = 'Копирано ✔'; });
    pre.append(b); box.append(pre);
  });
  return box;
}

async function post(path, body) {
  let r;
  try { r = await fetch(API + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(180000) }); } catch { throw new Error('Няма връзка със сървъра (или отговорът отне твърде дълго).'); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = { daily_limit: 'Дневният безплатен лимит е изчерпан. Опитай утре.', free_allocation_used: 'Безплатните неврони на Cloudflare за днес свършиха. Опитай след 02:00.', rate_limited: 'Твърде много заявки — изчакай минута.', model_error: 'Моделът не отговори. Опитай пак или избери друг.' }[d.error];
    throw new Error(msg || `Грешка: ${d.error || r.status}`);
  }
  return d;
}

function addUser(text) { const m = h('div', 'msg user'); m.append(h('div', 'who', 'ТИ'), document.createTextNode(text)); $('out').prepend(m); }
function addAI(model, text, extra) {
  const m = h('div', 'msg ai');
  m.append(h('div', 'who', `${nameOf(model)}${extra ? ' · ' + extra : ''}`));
  m.append(renderText(text));
  $('out').prepend(m);
  return m;
}

async function send() {
  const q = $('q').value.trim();
  if (!q || st.busy) return;
  st.busy = true; $('send').disabled = true; $('busy').textContent = st.tab === 'agent' ? 'Агентът работи… (до минута)' : 'Мисли…';
  const model = $('model').value;
  try {
    if (st.tab === 'compare') {
      const models = [...document.querySelectorAll('#compareModels input:checked')].map((x) => x.value);
      if (models.length < 2 || models.length > 3) throw new Error('Избери 2 или 3 модела.');
      addUser(q);
      const d = await post('/api/compare', { models, question: q });
      const grid = h('div', 'grid3');
      for (const r of d.results) {
        const c = h('div', 'msg ai');
        c.append(h('div', 'who', `${nameOf(r.model)} · ${(r.ms / 1000).toFixed(1)} с`), r.error ? h('div', 'err', r.error) : renderText(r.answer));
        grid.append(c);
      }
      $('out').prepend(grid);
    } else if (st.tab === 'agent') {
      addUser(q);
      const d = await post('/api/agent', { model, question: q });
      const m = addAI(model, d.answer, `${d.steps.length} стъпки${d.note ? ' · ' + d.note : ''}`);
      if (d.steps.length) {
        const ul = h('ul', 'steps');
        for (const s of d.steps) { const li = h('li'); li.append(h('b', null, `${s.ok ? '✔' : '✖'} ${s.tool}`), document.createTextNode(` ${JSON.stringify(s.args)} → ${s.result}`)); ul.append(li); }
        m.insertBefore(ul, m.children[1]);
      }
    } else {
      st.history.push({ role: 'user', content: q });
      addUser(q);
      const d = await post('/api/chat', { model, mode: st.tab, messages: st.history });
      st.history.push({ role: 'assistant', content: d.answer });
      addAI(model, d.answer);
    }
    $('q').value = '';
  } catch (e) {
    const m = h('div', 'msg'); m.append(h('div', 'err', e.message)); $('out').prepend(m);
  } finally {
    st.busy = false; $('send').disabled = false; $('busy').textContent = '';
    loadStatus();
  }
}

function setTab(t) {
  st.tab = t; st.history = [];
  for (const b of document.querySelectorAll('#tabs button')) b.classList.toggle('on', b.dataset.tab === t);
  const cfg = TABS[t];
  $('intro').textContent = cfg.intro;
  $('examples').replaceChildren(...cfg.examples.map((x) => { const b = h('button', null, x); b.onclick = () => { $('q').value = x; $('q').focus(); }; return b; }));
  $('compareModels').hidden = t !== 'compare';
  $('model').closest('label').hidden = t === 'compare';
  $('modelInfo').hidden = t === 'compare';
  if (cfg.model && st.models.includes(cfg.model)) $('model').value = cfg.model;
  showInfo();
}
function showInfo() { $('modelInfo').textContent = metaOf($('model').value); }

async function loadStatus() {
  try {
    const r = await fetch(`${API}/api/status`); const d = await r.json();
    $('status').textContent = `Днес: ${d.today.aiCalls} от ${d.today.limit} безплатни AI заявки.`;
    return d;
  } catch { $('status').textContent = 'Сървърът не отговаря в момента.'; return null; }
}

async function init() {
  for (const b of document.querySelectorAll('#tabs button')) b.onclick = () => setTab(b.dataset.tab);
  $('send').onclick = send;
  $('clear').onclick = () => { st.history = []; $('out').replaceChildren(); };
  $('q').addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) send(); });
  $('model').onchange = showInfo;
  const d = await loadStatus();
  st.models = d ? d.models : Object.keys(INFO);
  $('model').replaceChildren(...st.models.map((m) => new Option(nameOf(m), m)));
  const picks = ['@cf/openai/gpt-oss-120b', '@cf/zai-org/glm-4.7-flash', '@cf/ibm-granite/granite-4.0-h-micro'];
  $('compareModels').replaceChildren(...st.models.map((m) => { const l = h('label'); const c = document.createElement('input'); c.type = 'checkbox'; c.value = m; c.checked = picks.includes(m); l.append(c, document.createTextNode(` ${nameOf(m)} — ${metaOf(m)}`)); return l; }));
  setTab('agent');
}
init();
