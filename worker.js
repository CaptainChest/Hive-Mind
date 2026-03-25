/**
 * Hive Mind — Multi-Agent Worker
 * Pro + Free tier support
 *
 * Add ALL secrets in Cloudflare Dashboard → Worker → Settings → Variables & Secrets:
 *
 * PRO TIER:
 *   ANTHROPIC_API_KEY
 *   OPENAI_API_KEY
 *   GEMINI_API_KEY
 *   GROK_API_KEY
 *   MISTRAL_API_KEY
 *
 * FREE TIER:
 *   GROQ_API_KEY
 *   OPENROUTER_API_KEY
 *   DEEPINFRA_API_KEY
 *   UPSTAGE_API_KEY
 *   COHERE_API_KEY
 *   (FREE tier Mistral reuses MISTRAL_API_KEY)
 *
 * POST /ask
 * Body: { question, agents: [...], mode, tier: "pro"|"free" }
 */

// ── Agent definitions ────────────────────────────────────────────────────────

const PRO_AGENTS = {
  claude_sonnet: {
    name: "Claude Sonnet",
    desc: "Best at writing quality and nuanced reasoning.",
    keyName: "ANTHROPIC_API_KEY",
    call: (key, system, prompt) => callAnthropic(key, "claude-sonnet-4-6", system, prompt),
  },
  claude_haiku: {
    name: "Claude Haiku",
    desc: "Best at speed and efficiency.",
    keyName: "ANTHROPIC_API_KEY",
    call: (key, system, prompt) => callAnthropic(key, "claude-haiku-4-5-20251001", system, prompt),
  },
  gpt5: {
    name: "GPT-5",
    desc: "Best at agentic and professional tasks.",
    keyName: "OPENAI_API_KEY",
    call: (key, system, prompt) => callOpenAI(key, "gpt-4o", system, prompt),
  },
  gemini: {
    name: "Gemini",
    desc: "Best at overall intelligence and Google integration.",
    keyName: "GEMINI_API_KEY",
    call: (key, system, prompt) => callGemini(key, system, prompt),
  },
  grok: {
    name: "Grok",
    desc: "Best at real-time information and large context.",
    keyName: "GROK_API_KEY",
    call: (key, system, prompt) => callOpenAICompat(key, "https://api.x.ai/v1/chat/completions", "grok-3", system, prompt),
  },
  mistral_pro: {
    name: "Mistral",
    desc: "Best at efficiency and multilingual tasks.",
    keyName: "MISTRAL_API_KEY",
    call: (key, system, prompt) => callOpenAICompat(key, "https://api.mistral.ai/v1/chat/completions", "mistral-large-latest", system, prompt),
  },
};

const FREE_AGENTS = {
  groq: {
    name: "Groq",
    desc: "Llama 4 Scout — extremely fast open-source model.",
    keyName: "GROQ_API_KEY",
    call: (key, system, prompt) => callOpenAICompat(key, "https://api.groq.com/openai/v1/chat/completions", "meta-llama/llama-4-scout-17b-16e-instruct", system, prompt),
  },
  openrouter: {
    name: "OpenRouter",
    desc: "Mistral 7B — free routing across top models.",
    keyName: "OPENROUTER_API_KEY",
    call: (key, system, prompt) => callOpenRouter(key, system, prompt),
  },
  deepinfra: {
    name: "DeepInfra",
    desc: "Llama 3.3 70B — powerful open-source reasoning.",
    keyName: "DEEPINFRA_API_KEY",
    call: (key, system, prompt) => callOpenAICompat(key, "https://api.deepinfra.com/v1/openai/chat/completions", "meta-llama/Llama-3.3-70B-Instruct", system, prompt),
  },
  upstage: {
    name: "Upstage",
    desc: "Solar Mini — fast and efficient Korean-built model.",
    keyName: "UPSTAGE_API_KEY",
    call: (key, system, prompt) => callOpenAICompat(key, "https://api.upstage.ai/v1/solar/chat/completions", "solar-mini", system, prompt),
  },
  mistral_free: {
    name: "Mistral",
    desc: "Mistral Small — lightweight and fast.",
    keyName: "MISTRAL_API_KEY",
    call: (key, system, prompt) => callOpenAICompat(key, "https://api.mistral.ai/v1/chat/completions", "mistral-small-latest", system, prompt),
  },
  cohere: {
    name: "Cohere",
    desc: "Command R — great at writing and summarising.",
    keyName: "COHERE_API_KEY",
    call: (key, system, prompt) => callCohere(key, system, prompt),
  },
};

// ── Mode instructions ────────────────────────────────────────────────────────

const MODE_INSTRUCTIONS = {
  simple: "Give a clear, simple, easy-to-understand answer. No jargon. Be concise and direct.",
  research: "Give a thorough, well-researched answer. Cover key facts, context, and important nuances.",
  critical: "Analyse critically. Challenge assumptions, surface counterarguments, identify what most people miss.",
  specialist: "Go deep. Give an expert-level, technically detailed answer a domain specialist would appreciate.",
};

const DEBATE_PROMPT = (agents, question) =>
  `You are running a live group chat debate between these AI models: ${agents.map(a => a.name).join(", ")}.

The question: "${question}"

Generate a realistic heated back-and-forth argument. Rules:
- Each model argues from their own personality and strengths
- They disagree and challenge each other directly by name
- Short punchy messages like a real group chat — 1-3 sentences per message
- Make it genuinely argumentative and interesting

Return ONLY a valid JSON array, no other text:
[{"id":"groq","name":"Groq","message":"..."},...]

Generate 16-22 messages. Start the debate now.`;

const SYNTHESIS_PROMPT = (question, mode, responses) =>
  `You are a neutral synthesis engine. Multiple AI models answered: "${question}" in ${mode} mode.

Responses:
${responses.map(r => `[${r.name}]: ${r.response}`).join("\n\n")}

Write a unified synthesis combining the strongest insights. Be objective and concise. 3-4 paragraphs.`;

// ── Main handler ─────────────────────────────────────────────────────────────

export default {
  async fetch(request, env) {
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    };

    if (request.method === "OPTIONS") return new Response(null, { headers: cors });
    if (request.method !== "POST") return new Response("POST /ask only", { status: 405 });

    let body;
    try { body = await request.json(); }
    catch { return json({ error: "Invalid JSON" }, 400, cors); }

    const { question, agents: agentIds = [], mode = "simple", tier = "free" } = body;
    if (!question?.trim()) return json({ error: "Missing question" }, 400, cors);
    if (!agentIds.length) return json({ error: "Select at least one agent" }, 400, cors);

    const AGENTS = tier === "pro" ? PRO_AGENTS : FREE_AGENTS;
    const selected = agentIds.map(id => ({ id, ...AGENTS[id] })).filter(a => a.name);
    if (!selected.length) return json({ error: "No valid agents" }, 400, cors);

    // Controversial / debate mode
    // Pro tier → use Anthropic. Free tier → use Groq (Llama 4)
    if (mode === "controversial") {
      try {
        let raw;
        if (tier === "pro" && env.ANTHROPIC_API_KEY) {
          raw = await callAnthropic(
            env.ANTHROPIC_API_KEY,
            "claude-sonnet-4-6",
            "You are a debate simulator. Return only valid JSON arrays.",
            DEBATE_PROMPT(selected, question)
          );
        } else if (env.GROQ_API_KEY) {
          raw = await callOpenAICompat(
            env.GROQ_API_KEY,
            "https://api.groq.com/openai/v1/chat/completions",
            "meta-llama/llama-4-scout-17b-16e-instruct",
            "You are a debate simulator. Return only valid JSON arrays. No markdown, no explanation.",
            DEBATE_PROMPT(selected, question)
          );
        } else {
          // Fallback to first available agent key
          const first = selected[0];
          raw = await first.call(env[first.keyName],
            "You are a debate simulator. Return only valid JSON arrays.",
            DEBATE_PROMPT(selected, question)
          );
        }
        let debate;
        try { debate = JSON.parse(raw.replace(/```json|```/g, "").trim()); }
        catch { debate = [{ id: "system", name: "System", message: raw }]; }
        return json({ mode: "controversial", debate }, 200, cors);
      } catch (e) {
        return json({ error: "Debate failed: " + e.message }, 500, cors);
      }
    }

    // Normal modes
    const modeInstruction = MODE_INSTRUCTIONS[mode] || MODE_INSTRUCTIONS.simple;

    const settled = await Promise.allSettled(
      selected.map(async (agent) => {
        const apiKey = env[agent.keyName];
        if (!apiKey) throw new Error(`${agent.keyName} not set in Cloudflare secrets`);
        const system = `You are ${agent.name}. ${agent.desc} ${modeInstruction}`;
        const response = await agent.call(apiKey, system, `Question: "${question}"`);
        return { id: agent.id, name: agent.name, response };
      })
    );

    const results = settled.map((r, i) =>
      r.status === "fulfilled"
        ? r.value
        : { id: selected[i].id, name: selected[i].name, response: `[Error: ${r.reason?.message || "failed"}]` }
    );

    // Synthesis — pro uses Anthropic, free uses Groq
    let synthesis = null;
    if (results.length > 1) {
      try {
        if (tier === "pro" && env.ANTHROPIC_API_KEY) {
          synthesis = await callAnthropic(env.ANTHROPIC_API_KEY, "claude-sonnet-4-6", "You are a neutral synthesis engine.", SYNTHESIS_PROMPT(question, mode, results));
        } else if (env.GROQ_API_KEY) {
          synthesis = await callOpenAICompat(env.GROQ_API_KEY, "https://api.groq.com/openai/v1/chat/completions", "meta-llama/llama-4-scout-17b-16e-instruct", "You are a neutral synthesis engine.", SYNTHESIS_PROMPT(question, mode, results));
        }
      } catch { synthesis = null; }
    }

    return json({ mode, tier, results, synthesis }, 200, cors);
  },
};

// ── API callers ───────────────────────────────────────────────────────────────

async function callAnthropic(apiKey, model, system, prompt) {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({ model, max_tokens: 1024, system, messages: [{ role: "user", content: prompt }] }),
  });
  if (!res.ok) { const e = await res.json().catch(() => ({})); throw new Error(e.error?.message || `Anthropic ${res.status}`); }
  const data = await res.json();
  return data.content?.[0]?.text || "";
}

async function callOpenAI(apiKey, model, system, prompt) {
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": `Bearer ${apiKey}` },
    body: JSON.stringify({ model, max_tokens: 1024, messages: [{ role: "system", content: system }, { role: "user", content: prompt }] }),
  });
  if (!res.ok) { const e = await res.json().catch(() => ({})); throw new Error(e.error?.message || `OpenAI ${res.status}`); }
  const data = await res.json();
  return data.choices?.[0]?.message?.content || "";
}

async function callOpenAICompat(apiKey, endpoint, model, system, prompt) {
  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": `Bearer ${apiKey}` },
    body: JSON.stringify({ model, max_tokens: 1024, messages: [{ role: "system", content: system }, { role: "user", content: prompt }] }),
  });
  if (!res.ok) { const e = await res.json().catch(() => ({})); throw new Error(e.error?.message || `${model} ${res.status}`); }
  const data = await res.json();
  return data.choices?.[0]?.message?.content || "";
}

async function callGemini(apiKey, system, prompt) {
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${apiKey}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: system }] },
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { maxOutputTokens: 1024 },
      }),
    }
  );
  if (!res.ok) { const e = await res.json().catch(() => ({})); throw new Error(e.error?.message || `Gemini ${res.status}`); }
  const data = await res.json();
  return data.candidates?.[0]?.content?.parts?.[0]?.text || "";
}

async function callOpenRouter(apiKey, system, prompt) {
  const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${apiKey}`,
      "HTTP-Referer": "https://hive-mind.pages.dev",
      "X-Title": "Hive Mind",
    },
    body: JSON.stringify({
      model: "mistralai/mistral-7b-instruct:free",
      max_tokens: 1024,
      messages: [{ role: "system", content: system }, { role: "user", content: prompt }],
    }),
  });
  if (!res.ok) { const e = await res.json().catch(() => ({})); throw new Error(e.error?.message || `OpenRouter ${res.status}`); }
  const data = await res.json();
  return data.choices?.[0]?.message?.content || "";
}

async function callCohere(apiKey, system, prompt) {
  const res = await fetch("https://api.cohere.com/v2/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": `Bearer ${apiKey}` },
    body: JSON.stringify({
      model: "command-r-plus-08-2024",
      messages: [
        { role: "system", content: system },
        { role: "user", content: prompt },
      ],
      max_tokens: 1024,
    }),
  });
  if (!res.ok) { const e = await res.json().catch(() => ({})); throw new Error(e.error?.message || `Cohere ${res.status}`); }
  const data = await res.json();
  return data.message?.content?.[0]?.text || "";
}

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}
