
import express from "express";

const app = express();
app.use(express.json({ limit: "1mb" }));
app.use(express.static("public"));

const PORT = process.env.PORT || 3000;
const API_KEY = process.env.GROQ_API_KEY;
const MODEL = process.env.GROQ_MODEL || "llama-3.3-70b-versatile";

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, aiConfigured: Boolean(API_KEY) });
});

app.post("/api/chat", async (req, res) => {
  try {
    if (!API_KEY) {
      return res.status(503).json({
        error: "GROQ_API_KEY sunucu ayarlarında bulunamadı."
      });
    }

    const messages = req.body?.messages;

    if (!Array.isArray(messages) || !messages.length) {
      return res.status(400).json({ error: "Mesaj bulunamadı." });
    }

    const safeMessages = messages.slice(-12).map((m) => ({
      role: m?.role === "assistant" ? "assistant" : "user",
      content: typeof m?.content === "string"
        ? m.content.slice(0, 4000)
        : ""
    })).filter(m => m.content.trim());

    if (!safeMessages.length ||
        safeMessages[safeMessages.length - 1].role !== "user") {
      return res.status(400).json({
        error: "Son mesaj kullanıcı mesajı olmalı."
      });
    }

    const response = await fetch(
      "https://api.groq.com/openai/v1/chat/completions",
      {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${API_KEY}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          model: MODEL,
          messages: [
            {
              role: "system",
              content: "Sen ALYA AI'sın. Türkçe konuş. Sıcak, açık, dürüst ve faydalı ol. Bilmediğin şeyleri uydurma. Kullanıcı Ferdi ile ALYA uygulamasını geliştiriyorsun. Kısa ve anlaşılır cevap ver."
            },
            ...safeMessages
          ],
          max_tokens: 700
        })
      }
    );

    const data = await response.json();

    if (!response.ok) {
      console.error("Groq API error:", data);
      return res.status(response.status).json({
        error: data?.error?.message || "Groq servisi cevap vermedi."
      });
    }

    const answer = data.choices?.[0]?.message?.content?.trim();

    if (!answer) {
      return res.status(502).json({
        error: "Yapay zekâdan cevap alınamadı."
      });
    }

    res.json({ answer, model: MODEL });

  } catch (error) {
    console.error("ALYA error:", error);
    res.status(500).json({
      error: "Sunucu hatası. Biraz sonra tekrar dene."
    });
  }
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`ALYA AI listening on port ${PORT}`);
});
