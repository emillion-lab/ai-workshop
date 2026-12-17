# AI Workshop · AI Работилница

Free open AI models put to work: a research **agent with tools**, **chat**, a **coding helper** and a
**side-by-side model comparison**. Runs on Cloudflare Workers AI inside the free daily allocation, so it
needs no API keys and no access code.

**Live:** https://emillion-lab.github.io/ai-workshop/

## What it can do

| Tab | What happens |
|---|---|
| 🕵 Agent | The model plans, calls tools, reads the results and answers with sources. Every step is shown. |
| 💬 Chat | Plain conversation; history lives only in the browser tab. |
| ⌨ Code | Code answers with a Copy button. Code is never executed here. |
| ⚔ Compare | One question to 2–3 models at once, with timing — big vs small, new vs old. |

Agent tools (fixed public APIs only — the model fills in arguments, never URLs):

| Tool | Source |
|---|---|
| `wikipedia` | Wikipedia search + article summaries (bg / en) |
| `weather_history` | Open-Meteo historical archive, any day since 1940 |
| `weather_now` | Open-Meteo forecast |
| `exchange_rate` | European Central Bank rates via Frankfurter, 1999 onwards |
| `on_this_day` | Wikipedia "On this day" events |
| `github_search` | GitHub repository search |
| `tech_news` | Hacker News search (Algolia) |
| `science_papers` | arXiv search |
| `calculator` | Exact arithmetic (own parser, no `eval`) |

The Worker also serves `POST /api/jobs/score` for [job-radar](https://github.com/emillion-lab/job-radar).

## Models

GPT-OSS 120B / 20B (OpenAI), Llama 4 Scout and Llama 3.3 70B (Meta), Gemma 4 26B (Google),
Mistral Small 3.1, GLM 4.7 Flash (Zhipu AI), Granite 4 Micro (IBM). List in `worker/wrangler.jsonc`.

## Limits and safety

- `MAX_AI_CALLS_PER_DAY` (400) shared by everyone, `RATE_LIMIT_PER_MINUTE` (20) per IP, agent max 5 tool steps.
- Requests beyond Cloudflare's free allocation are refused, not billed (Workers Free plan).
- CORS allows only the GitHub Pages origin and localhost; all model text is rendered with `textContent`.
- Tool results are wrapped as untrusted data; the agent cannot reach arbitrary URLs.
- Open models make mistakes. Check anything important.

## Develop

```
npm test                      # Node 20+, no dependencies
cd worker && npx wrangler dev # needs a Cloudflare login for the AI binding
```

Deploy runs from `emillion-lab/mvr-worker` (`deploy-workshop.yml`), which holds the Cloudflare token.

MIT · Emil Mihov
