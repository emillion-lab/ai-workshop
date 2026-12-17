// Agent tools. Each tool calls ONE fixed public API host with fixed URL shapes; the model only fills
// in arguments (text, dates, numbers), never a URL. Results are trimmed and returned as plain data.

const UA = { 'User-Agent': 'ai-workshop (github.com/emillion-lab/ai-workshop)', Accept: 'application/json' };
const clip = (s, n = 1500) => String(s == null ? '' : s).slice(0, n);
const str = (v, n = 120) => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

async function getJSON(url, fetchImpl, timeoutMs = 14000) {
  const r = await (fetchImpl || fetch)(url, { headers: UA, signal: AbortSignal.timeout(timeoutMs) });
  if (!r.ok) throw new Error(`http_${r.status}`);
  return r.json();
}
async function getText(url, fetchImpl, timeoutMs = 9000) {
  const r = await (fetchImpl || fetch)(url, { headers: { ...UA, Accept: '*/*' }, signal: AbortSignal.timeout(timeoutMs) });
  if (!r.ok) throw new Error(`http_${r.status}`);
  return r.text();
}

async function geocode(place, f) {
  const d = await getJSON(`https://geocoding-api.open-meteo.com/v1/search?count=1&language=en&name=${encodeURIComponent(str(place, 80))}`, f);
  const g = d.results && d.results[0];
  if (!g) throw new Error('place_not_found');
  return { name: `${g.name}${g.country ? ', ' + g.country : ''}`, lat: g.latitude, lon: g.longitude };
}

// --- a tiny safe calculator (no eval): + - * / ^ % parentheses, decimals
export function calculate(expr) {
  const s = String(expr).replace(/\s+/g, '').replace(/,/g, '.');
  if (!/^[0-9.+\-*/^%()]{1,200}$/.test(s)) throw new Error('bad_expression');
  let i = 0;
  const peek = () => s[i];
  const num = () => { const m = s.slice(i).match(/^\d+(\.\d+)?/); if (!m) throw new Error('bad_expression'); i += m[0].length; return Number(m[0]); };
  const factor = () => {
    if (peek() === '-') { i++; return -factor(); }
    if (peek() === '(') { i++; const v = expr0(); if (s[i++] !== ')') throw new Error('bad_expression'); return v; }
    return num();
  };
  const power = () => { const b = factor(); if (peek() === '^') { i++; return b ** power(); } return b; };
  const term = () => { let v = power(); while ('*/%'.includes(peek()) && peek()) { const op = s[i++]; const r = power(); v = op === '*' ? v * r : op === '/' ? v / r : v % r; } return v; };
  const expr0 = () => { let v = term(); while ('+-'.includes(peek()) && peek()) { const op = s[i++]; const r = term(); v = op === '+' ? v + r : v - r; } return v; };
  const v = expr0();
  if (i !== s.length || !Number.isFinite(v)) throw new Error('bad_expression');
  return v;
}

export const TOOLS = {
  wikipedia: {
    desc: 'Search Wikipedia and read the top article summaries. args: {"query": text, "lang": "bg"|"en"}',
    async run(a, f) {
      const lang = a.lang === 'bg' ? 'bg' : 'en';
      const q = str(a.query, 120);
      if (!q) throw new Error('missing_query');
      const d = await getJSON(`https://${lang}.wikipedia.org/w/api.php?action=query&list=search&format=json&srlimit=3&srsearch=${encodeURIComponent(q)}`, f);
      const hits = (d.query && d.query.search) || [];
      const out = [];
      for (const h of hits.slice(0, 2)) {
        try {
          const s = await getJSON(`https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(h.title.replace(/ /g, '_'))}`, f);
          out.push({ title: s.title, summary: clip(s.extract, 900), url: s.content_urls && s.content_urls.desktop && s.content_urls.desktop.page });
        } catch { out.push({ title: h.title }); }
      }
      return out.length ? out : 'no results';
    },
  },
  weather_history: {
    desc: 'Daily weather for a place on a past date (from 1940 to a few days ago). args: {"place": city, "date": "YYYY-MM-DD"}',
    async run(a, f) {
      if (!DATE_RE.test(a.date || '')) throw new Error('date_must_be_YYYY-MM-DD');
      const g = await geocode(a.place, f);
      const d = await getJSON(`https://archive-api.open-meteo.com/v1/archive?latitude=${g.lat}&longitude=${g.lon}&start_date=${a.date}&end_date=${a.date}&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,snowfall_sum,wind_speed_10m_max&timezone=auto`, f);
      const x = d.daily || {};
      return { place: g.name, date: a.date, temp_max_c: x.temperature_2m_max && x.temperature_2m_max[0], temp_min_c: x.temperature_2m_min && x.temperature_2m_min[0], precipitation_mm: x.precipitation_sum && x.precipitation_sum[0], snowfall_cm: x.snowfall_sum && x.snowfall_sum[0], wind_max_kmh: x.wind_speed_10m_max && x.wind_speed_10m_max[0], source: 'Open-Meteo historical archive (ERA5)' };
    },
  },
  weather_now: {
    desc: 'Current weather and the next 3 days for a place. args: {"place": city}',
    async run(a, f) {
      const g = await geocode(a.place, f);
      const d = await getJSON(`https://api.open-meteo.com/v1/forecast?latitude=${g.lat}&longitude=${g.lon}&current=temperature_2m,precipitation,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min,precipitation_sum&forecast_days=3&timezone=auto`, f);
      return { place: g.name, current: d.current, daily: d.daily, source: 'Open-Meteo' };
    },
  },
  exchange_rate: {
    desc: 'ECB exchange rate between two currencies on a date (1999 onwards) or "latest". args: {"from": "EUR", "to": "USD", "date": "YYYY-MM-DD"|"latest"}',
    async run(a, f) {
      const from = str(a.from, 3).toUpperCase(); const to = str(a.to, 3).toUpperCase();
      if (!/^[A-Z]{3}$/.test(from) || !/^[A-Z]{3}$/.test(to)) throw new Error('currency_codes_needed');
      const date = a.date && DATE_RE.test(a.date) ? a.date : 'latest';
      const d = await getJSON(`https://api.frankfurter.dev/v1/${date}?base=${from}&symbols=${to}`, f);
      return { date: d.date, base: d.base, rates: d.rates, source: 'European Central Bank via Frankfurter' };
    },
  },
  on_this_day: {
    desc: 'Historical events that happened on a calendar day. args: {"month": 1-12, "day": 1-31}',
    async run(a, f) {
      const m = Math.trunc(Number(a.month)); const dd = Math.trunc(Number(a.day));
      if (!(m >= 1 && m <= 12 && dd >= 1 && dd <= 31)) throw new Error('bad_day');
      const p = (n) => String(n).padStart(2, '0');
      const d = await getJSON(`https://en.wikipedia.org/api/rest_v1/feed/onthisday/events/${p(m)}/${p(dd)}`, f);
      return (d.events || []).slice(0, 8).map((e) => ({ year: e.year, text: clip(e.text, 200) }));
    },
  },
  github_search: {
    desc: 'Find popular GitHub repositories for a topic. args: {"query": text}',
    async run(a, f) {
      const d = await getJSON(`https://api.github.com/search/repositories?per_page=5&sort=stars&q=${encodeURIComponent(str(a.query, 100))}`, f);
      return (d.items || []).map((r) => ({ name: r.full_name, stars: r.stargazers_count, about: clip(r.description, 160), url: r.html_url, updated: r.pushed_at }));
    },
  },
  tech_news: {
    desc: 'Search Hacker News stories (tech news and discussions). args: {"query": text}',
    async run(a, f) {
      const d = await getJSON(`https://hn.algolia.com/api/v1/search?hitsPerPage=6&tags=story&query=${encodeURIComponent(str(a.query, 100))}`, f);
      return (d.hits || []).map((h) => ({ title: h.title, points: h.points, date: (h.created_at || '').slice(0, 10), url: h.url || `https://news.ycombinator.com/item?id=${h.objectID}` }));
    },
  },
  science_papers: {
    desc: 'Search arXiv scientific papers. args: {"query": text}',
    async run(a, f) {
      const xml = await getText(`https://export.arxiv.org/api/query?max_results=4&sortBy=relevance&search_query=all:${encodeURIComponent(str(a.query, 100))}`, f);
      const entries = xml.split('<entry>').slice(1);
      const tag = (e, t) => ((e.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`)) || [])[1] || '').replace(/\s+/g, ' ').trim();
      return entries.map((e) => ({ title: clip(tag(e, 'title'), 200), published: tag(e, 'published').slice(0, 10), summary: clip(tag(e, 'summary'), 350), url: tag(e, 'id') }));
    },
  },
  calculator: {
    desc: 'Exact arithmetic. args: {"expression": "e.g. (1200*0.19)+35"}',
    async run(a) { return { result: calculate(a.expression) }; },
  },
};

export async function runTool(name, args, fetchImpl) {
  const t = TOOLS[name];
  if (!t) return { error: `unknown_tool:${str(name, 40)}` };
  try {
    const r = await t.run(args && typeof args === 'object' ? args : {}, fetchImpl);
    return { ok: true, data: r };
  } catch (e) {
    return { error: str(e && e.message, 80) || 'tool_failed' };
  }
}
