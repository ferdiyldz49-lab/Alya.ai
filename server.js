import express from "express";

const app = express();
app.use(express.json({ limit: "1mb" }));
app.use(express.static("public"));

const PORT = process.env.PORT || 3000;
const API_KEY = process.env.OPENAI_API_KEY;
const MODEL = process.env.OPENAI_MODEL || "gpt-6-luna";

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, aiConfigured: Boolean(API_KEY) });
});

app.post("/api/chat", async (req, res) => {
  try {
    if (!API_KEY) {
      return res.status(503).json({
        error: "Sunucuya OPENAI_API_KEY eklenmemiş. Replit Secrets bölümünden eklemelisin."
      });
    }

    const messages = req.body?.messages;
    if (!Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ error: "Mesaj bulunamadı." });
    }

    // Only accept a small, well-formed recent conversation history.
    const safeMessages = messages.slice(-12).map((m) => {
      const role = m?.role === "assistant" ? "assistant" : "user";
      const content = typeof m?.content === "string" ? m.content.slice(0, 4000) : "";
      return { role, content };
    }).filter((m) => m.content.trim().length > 0);

    if (!safeMessages.length || safeMessages[safeMessages.length - 1].role !== "user") {
      return res.status(400).json({ error: "Son mesaj kullanıcı mesajı olmalı." });
    }

    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${API_KEY}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: MODEL,
        instructions: "Sen ALYA AI'sın. Türkçe konuş. Sıcak, açık, dürüst ve faydalı ol. Bilmediğin şeyleri uydurma. Kullanıcı Ferdi ile ALYA uygulamasını geliştiriyorsun. Kısa ve anlaşılır cevap ver.",
        input: safeMessages,
        max_output_tokens: 700
      })
    });

    const data = await response.json();

    if (!response.ok) {
      console.error("OpenAI API error:", data);
      return res.status(response.status).json({
        error: data?.error?.message || "Yapay zekâ servisi isteği tamamlayamadı."
      });
    }

    const answer = (data.output || [])
      .filter((item) => item.type === "message")
      .flatMap((item) => item.content || [])
      .filter((part) => part.type === "output_text")
      .map((part) => part.text)
      .join("\n")
      .trim();

    if (!answer) {
      return res.status(502).json({ error: "Yapay zekâdan okunabilir bir cevap gelmedi." });
    }

    res.json({ answer, model: MODEL });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Sunucu hatası. Biraz sonra tekrar dene." });
  }
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`ALYA AI 0.2 listening on port ${PORT}`);
});
