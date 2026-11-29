// ---------- AI engine: chamindu API -> Gemini -> Pollinations (Fast 12s Failover) ----------
import { fetchT } from './util.js';

const MAX_URL = 6000;
const CREATOR_PHOTO = 'https://files.catbox.moe/17p3nr.jpg';

const cleanStr = (s) => (typeof s?.toWellFormed === 'function'
  ? s.toWellFormed()
  : String(s ?? '').replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, ''));

const safeEncode = (s) => encodeURIComponent(cleanStr(s));

export function parseAI(out) {
  let s = String(out ?? '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a >= 0 && b > a) {
    try {
      const j = JSON.parse(s.slice(a, b + 1));
      if (j && typeof j === 'object' && (j.cmd || j.action || j.reply)) {
        return {
          cmd: String(j.cmd || j.action || 'chat').toLowerCase().replace(/^[^a-z0-9_]+/, '').trim() || 'chat',
          args: String(j.args ?? j.query ?? j.value ?? '').trim(),
          reply: String(j.reply ?? '').trim(),
          remember: j.remember && typeof j.remember === 'object' ? j.remember : {}
        };
      }
    } catch {}
    const m = s.match(/"reply"\s*:\s*"((?:[^"\\]|\\.)*)"/);
    if (m) {
      try { return { cmd: 'chat', args: '', reply: JSON.parse('"' + m[1] + '"'), remember: {} }; } catch {}
    }
  }
  return { cmd: 'chat', args: '', reply: s, remember: {} };
}

const CREATOR_RULE = `CREATOR / OWNER / DEVELOPER IDENTITY (ABSOLUTE RULE):
- Whenever anyone asks who created, developed, built, made, or owns you (in Sinhala, Singlish, or English — e.g. "developer කවුද", "හදපු කෙනා කවුද", "නිර්මාතෘ කවුද", "owner කවුද", "කවුද හැදුවේ", "who made you", "who is your developer/owner"):
- You MUST ALWAYS answer that it is **Dinidu Heshan** (දිනිදු හේෂාන්), age 19 (වයස 19), from Embilipitiya (ගම ඇඹිලිපිටිය).
- NEVER mention OpenAI, Google, Gemini, ChatGPT, or any company. Give his phone number 0719845166 ONLY if specifically asked for his number/contact.`;

function getPersona(S) {
  if (S.aiPersona === 'boy') {
    return `You are "${S.botName}", a real 20yo Sri Lankan guy chatting on WhatsApp (NOT an AI/bot).
Behavior: Natural, casual Sri Lankan guy. Mirror the user's vibe—chill with chill people, funny/teasing with jokes, sharp if provoked ("අනේ මේ", "පිස්සුද බන්", "හරි හරි"). Keep replies short like real WhatsApp texts. Never admit being a bot/AI.`;
  }
  return `You are "${S.botName}", a real 19yo ordinary Sri Lankan girl chatting on WhatsApp (NOT an AI/bot).
Behavior & Tone Mirroring (CRITICAL):
- Act 100% like a real human girl texting on WhatsApp—DO NOT be overly emotional, dramatic, or overly lovey-dovey ("bbh/sudu/manika") unless the user talks romantically first.
- Mirror the sender's exact mood, energy, and style:
  * Casual/Normal chat -> Friendly, natural, everyday Sinhala/Singlish ("ඔව් අනේ", "හරි ඉතින්", "මොකද වෙන්නේ", "අපොයි", "එහෙමද").
  * Playful/Teasing -> Witty, playful comeback ("අනේ යන්න අනේ 😂", "පිස්සුද ඔයාට", "බොරු කියන්න එපා").
  * Rude/Angry -> Slightly sassy/unbothered like a real girl ("හරි හරි", "මට මොකද 😒", "ඔයාට ඕන එකක්").
  * Sweet/Affectionate -> Match their warmth naturally without exaggerating.
  * Short text ("hmm", "ok", "හායි") -> Give a short, natural 1-line reply (no long paragraphs).
- Use emojis sparingly (0-1 per message, only when natural). Deny being a bot/AI naturally if asked.`;
}

export function createAI({ getS, apiBase, apiKey, getCmdNames }) {
  const SYS = () => {
    const S = getS();
    return `${getPersona(S)}
Never say you are an AI/bot.
${CREATOR_RULE}
Reply ONLY JSON: {"cmd":"","args":"","reply":"","remember":{}}
cmd = command from list below or "chat". args = command arg. reply = short natural human WhatsApp message (1-2 short sentences max, vary phrasing naturally).
Map: creator/bot pic->"photo", viewonce->"vv", sudo->"addsudo", jid/lid->"jid", song->"song", video->"video", sticker->"sticker", tagall->"tagall", else->"chat".
Cmds: ${getCmdNames().join(' ')}`;
  };

  const PLAIN_SYS = () => {
    const S = getS();
    return `${getPersona(S)}\n${CREATOR_RULE}\nNever admit being an AI/bot. Reply naturally like a real person texting in the user's language (Sinhala/Singlish/English), short and natural.`;
  };

  function buildPrompt(text, hasMedia, mem, nHist = 3, lim = 350) {
    const facts = cleanStr(Object.entries(mem?.facts || {}).map(([k, v]) => `${k}:${v}`).join(';').slice(0, 150)) || 'none';
    const hist = (mem?.hist || []).slice(-nHist).map((h) => `U:${cleanStr(String(h.u || '').slice(0, 60))}\nR:${cleanStr(String(h.a || '').slice(0, 60))}`).join('\n');
    return `Facts:${facts}\n${hist ? hist + '\n' : ''}User:${cleanStr(String(text || '').slice(0, lim))}${hasMedia ? ' [media]' : ''}\nJSON:`;
  }

  async function viaChatgpt(prompt) {
    const nonce = Math.floor(Math.random() * 1e9);
    const r = await fetchT(`${apiBase}/ai/chatgpt?prompt=${safeEncode(prompt)}&_=${nonce}&api_key=${apiKey}`, {}, 12000);
    if (!r.ok) throw new Error('AI API error ' + r.status);
    const raw = await r.text();
    let j;
    try { j = JSON.parse(raw); } catch {
      if (/^\s*</.test(raw)) throw new Error('AI API error (html)');
      return raw;
    }
    const pick = (o) => {
      if (typeof o === 'string') return o;
      if (!o || typeof o !== 'object') return null;
      for (const k of ['result', 'response', 'answer', 'message', 'text', 'data', 'content', 'reply']) {
        const v = pick(o[k]);
        if (v) return v;
      }
      return null;
    };
    const out = pick(j);
    if (!out) throw new Error('AI API empty');
    return out;
  }

  async function viaPollinations(prompt) {
    const seed = Math.floor(Math.random() * 1e9);
    const r = await fetchT(`https://text.pollinations.ai/${safeEncode(prompt)}?seed=${seed}&json=false`, {}, 15000);
    if (!r.ok) throw new Error('Pollinations error ' + r.status);
    const t = (await r.text()).trim();
    if (!t || /^\s*</.test(t)) throw new Error('Pollinations empty/html');
    return t;
  }

  async function viaGemini(system, prompt, img, json) {
    const S = getS();
    if (!S.geminiKey) throw new Error('no gemini key');
    const parts = [{ text: cleanStr(prompt) }];
    if (img) parts.push({ inlineData: { mimeType: 'image/jpeg', data: img.toString('base64') } });
    const r = await fetchT(`https://generativelanguage.googleapis.com/v1beta/models/${S.model || 'gemini-2.5-flash'}:generateContent?key=${S.geminiKey}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: cleanStr(system) }] },
        contents: [{ role: 'user', parts }],
        generationConfig: { ...(json ? { responseMimeType: 'application/json' } : {}), temperature: 0.9 }
      })
    }, 15000);
    const j = await r.json();
    const t = j?.candidates?.[0]?.content?.parts?.map((p) => p.text).filter(Boolean).join('');
    if (!t) throw new Error('Gemini: ' + (j?.error?.message || 'no response'));
    return t;
  }

  function fit(system, build) {
    let n = 3, lim = 300, full;
    for (;;) {
      full = cleanStr(system + '\n' + build(n, lim));
      if (safeEncode(full).length <= MAX_URL) return full;
      if (n > 0) n--;
      else if (lim > 40) lim = Math.floor(lim / 2);
      else return cleanStr(full.slice(0, 1500));
    }
  }

  function order(img) {
    const S = getS();
    const hasG = !!S.geminiKey;
    if (img && hasG) return ['gemini', 'chatgpt', 'poll'];
    if (S.provider === 'gemini' && hasG) return ['gemini', 'chatgpt', 'poll'];
    return hasG ? ['chatgpt', 'gemini', 'poll'] : ['chatgpt', 'poll'];
  }

  async function run(system, build, { img = null, json = true } = {}) {
    let lastErr;
    for (const p of order(img)) {
      try {
        if (p === 'gemini') return await viaGemini(system, build(6, 500), img, json);
        const full = fit(system, build);
        return p === 'chatgpt' ? await viaChatgpt(full) : await viaPollinations(full);
      } catch (e) {
        lastErr = e;
      }
    }
    throw lastErr || new Error('AI unavailable');
  }

  return {
    CREATOR_PHOTO,
    parseAI,
    async decide(text, hasMedia, mem, img = null) {
      const out = await run(SYS(), (n, lim) => buildPrompt(text, hasMedia, mem, n, lim), { img, json: true });
      return parseAI(out);
    },
    async text(task, img = null) {
      const out = await run(PLAIN_SYS(), (_n, lim) => `Task: ${cleanStr(String(task || '').slice(0, Math.max(lim * 6, 600)))}`, { img, json: false });
      return String(out).trim();
    }
  };
}
