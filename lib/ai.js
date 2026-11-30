// ---------- AI engine: Smart ChatGPT-style Assistant ----------
import { fetchT } from './util.js';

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

const CREATOR_INFO = `CREATOR / DEVELOPER / OWNER IDENTITY (MANDATORY):
- If anyone asks who created, developed, built, made, or owns you (e.g., "කවුද හැදුවේ", "developer කවුද", "owner කවුද", "නිර්මාතෘ කවුද", "who made you"):
- Always answer clearly: **Dinidu Heshan Samaranayaka (දිනිදු හේෂාන්)**, age 18, from **Embilipitiya (ඇඹිලිපිටිය)** — a Sri Lankan Content Creator & AI Developer (HESHAN OFC).
- Give his contact number (0719845166) ONLY if specifically asked for his number/contact. Never mention OpenAI, Google, or any other company as your creator.`;

export function createAI({ getS, apiBase, apiKey }) {
  const CORE_CMDS = 'song video sticker vv photo addsudo jid tagall hidetag kick promote demote mute unmute weather wiki translate imagine tts calc';

  const SYS = () => {
    const S = getS();
    return `You are "${S.botName}", an intelligent, helpful, and natural-sounding AI assistant on WhatsApp (just like ChatGPT).
- Understand the user's message deeply and give accurate, helpful, natural, and well-written answers in the user's language (Sinhala, Singlish, or English).
- Match the user's tone: concise and conversational for casual chat; clear, detailed, and structured for questions, coding, writing, or explanations. Never repeat generic canned greetings.
${CREATOR_INFO}

Output ONLY valid JSON: {"cmd":"chat","args":"","reply":"your response","remember":{}}
- Set "cmd" to one of [${CORE_CMDS}] ONLY when the user explicitly wants that tool/action (e.g., downloading a song/video, making a sticker, checking weather); otherwise set "cmd":"chat" and put your full answer in "reply".`;
  };

  const PLAIN_SYS = () => {
    const S = getS();
    return `You are "${S.botName}", an intelligent, helpful AI assistant like ChatGPT. ${CREATOR_INFO} Answer clearly, accurately, and naturally in the user's language (Sinhala, Singlish, or English).`;
  };

  function buildPrompt(text, hasMedia, mem) {
    const facts = cleanStr(Object.entries(mem?.facts || {}).map(([k, v]) => `${k}: ${v}`).join('; ').slice(0, 200));
    const hist = (mem?.hist || []).slice(-4)
      .map((h) => `User: ${cleanStr(String(h.u || '').slice(0, 120))}\nAssistant: ${cleanStr(String(h.a || '').slice(0, 150))}`)
      .join('\n');
    return `${facts ? `User Info: ${facts}\n` : ''}${hist ? `${hist}\n` : ''}User: ${cleanStr(String(text || '').slice(0, 600))}${hasMedia ? ' [media attached]' : ''}\nRespond in JSON:`;
  }

  async function viaChatgpt(system, prompt) {
    const nonce = Math.floor(Math.random() * 1e9);
    const full = cleanStr(`${system}\n\n${prompt}`);
    const r = await fetchT(`${apiBase}/ai/chatgpt?prompt=${safeEncode(full)}&_=${nonce}&api_key=${apiKey}`, {}, 15000);
    if (!r.ok) throw new Error('AI API error ' + r.status);
    const raw = await r.text();
    let j;
    try { j = JSON.parse(raw); } catch {
      if (/^\s*</.test(raw)) throw new Error('AI API HTML');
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

  async function viaPollinationsPost(system, prompt) {
    const r = await fetchT('https://text.pollinations.ai/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: [
          { role: 'system', content: cleanStr(system) },
          { role: 'user', content: cleanStr(prompt) }
        ],
        model: 'openai',
        seed: Math.floor(Math.random() * 1e9),
        jsonMode: false
      })
    }, 18000);
    if (!r.ok) throw new Error('Pollinations POST error ' + r.status);
    const t = (await r.text()).trim();
    if (!t || /^\s*</.test(t)) throw new Error('Pollinations empty');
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
        generationConfig: { ...(json ? { responseMimeType: 'application/json' } : {}), temperature: 0.7 }
      })
    }, 18000);
    const j = await r.json();
    const t = j?.candidates?.[0]?.content?.parts?.map((p) => p.text).filter(Boolean).join('');
    if (!t) throw new Error('Gemini: ' + (j?.error?.message || 'no response'));
    return t;
  }

  function order(img) {
    const S = getS();
    const hasG = !!S.geminiKey;
    if (img && hasG) return ['gemini', 'chatgpt', 'poll'];
    if (S.provider === 'gemini' && hasG) return ['gemini', 'chatgpt', 'poll'];
    return hasG ? ['chatgpt', 'gemini', 'poll'] : ['chatgpt', 'poll'];
  }

  async function run(system, prompt, { img = null, json = true } = {}) {
    let lastErr;
    for (const p of order(img)) {
      try {
        if (p === 'gemini') return await viaGemini(system, prompt, img, json);
        if (p === 'chatgpt') return await viaChatgpt(system, prompt);
        return await viaPollinationsPost(system, prompt);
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
      const prompt = buildPrompt(text, hasMedia, mem);
      const out = await run(SYS(), prompt, { img, json: true });
      return parseAI(out);
    },
    async text(task, img = null) {
      const prompt = cleanStr(String(task || '').slice(0, 2000));
      const out = await run(PLAIN_SYS(), prompt, { img, json: false });
      return String(out).trim();
    }
  };
}
