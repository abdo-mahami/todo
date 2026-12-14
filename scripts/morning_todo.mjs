// Runs in GitHub Actions. Reads last night's Telegram message(s), asks Gemini
// to turn them into a todo list, and sends the result back to Telegram.

const { TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, GEMINI_API_KEY } = process.env;
const MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";
const LOOKBACK_HOURS = Number(process.env.LOOKBACK_HOURS || 14); // 6AM -> back to ~4PM yesterday
const TIMEZONE = process.env.TIMEZONE || "Africa/Algiers";

for (const [k, v] of Object.entries({ TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, GEMINI_API_KEY })) {
  if (!v) throw new Error(`Missing env var: ${k}`);
}

async function tg(method, body = {}) {
  const res = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await res.json();
  if (!json.ok) throw new Error(`Telegram ${method} failed: ${JSON.stringify(json)}`);
  return json.result;
}

async function toTodoList(text) {
  const prompt = `You turn a rough paragraph of tomorrow's plans into a clean todo list.
Rules:
- Reply in the same language as the input.
- One task per line, each starting with "☐ ".
- Keep the person's own wording; do NOT invent tasks, times or details.
- If times are mentioned, keep them and order the tasks by time.
- Output only the list, no intro or outro.

Input:
"""
${text}
"""`;

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": GEMINI_API_KEY },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.2 },
      }),
    }
  );
  const json = await res.json();
  const out = json?.candidates?.[0]?.content?.parts?.map((p) => p.text).join("").trim();
  if (!res.ok || !out) throw new Error(`Gemini failed: ${JSON.stringify(json)}`);
  return out;
}

async function main() {
  const updates = await tg("getUpdates", { allowed_updates: ["message"], timeout: 0 });

  const cutoff = Date.now() - LOOKBACK_HOURS * 3600 * 1000;
  const messages = updates
    .map((u) => u.message)
    .filter(
      (m) =>
        m &&
        String(m.chat.id) === String(TELEGRAM_CHAT_ID) &&
        m.text &&
        !m.text.startsWith("/") &&
        m.date * 1000 >= cutoff
    )
    .sort((a, b) => a.date - b.date);

  // Mark everything as read so it won't be picked up again
  if (updates.length) {
    await tg("getUpdates", { offset: updates[updates.length - 1].update_id + 1, timeout: 0 });
  }

  const today = new Intl.DateTimeFormat("en-GB", {
    weekday: "long", day: "numeric", month: "long", timeZone: TIMEZONE,
  }).format(new Date());

  if (messages.length === 0) {
    await tg("sendMessage", {
      chat_id: TELEGRAM_CHAT_ID,
      text: `📭 ${today}\n\nNo pre-planned tasks for today.`,
    });
    return;
  }

  const raw = messages.map((m) => m.text).join("\n");
  let list;
  try {
    list = await toTodoList(raw);
  } catch (err) {
    console.error(err);
    list = `(Gemini unavailable, here is your original note)\n\n${raw}`;
  }

  await tg("sendMessage", { chat_id: TELEGRAM_CHAT_ID, text: `📝 Today's tasks — ${today}\n\n${list}` });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
