

import express from "express";

const app = express();

app.use(express.json({ limit: "1mb" }));
app.use(express.static("public"));

const PORT = process.env.PORT || 3000;
const API_KEY = process.env.GROQ_API_KEY;
const MODEL = process.env.GROQ_MODEL || "llama-3.3-70b-versatile";

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    aiConfigured: Boolean(API_KEY)
  });
});

app.post("/api/chat", async (req, res) => {
  try {
    if (!API_KEY) {
      return res.status(503).json({
        error: "GROQ_API_KEY Render ayarlarında bulunamadı."
      });
    }

    const messages = req.body?.messages;

    if (!Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({
        error: "Mesaj bulunamadı."
      });
    }

    const safeMessages = messages.slice(-12).map((m) => {
      const role = m?.role === "assistant" ? "assistant" : "user";
      const content = typeof m?.content === "string"
        ? m.content.slice(0, 4000)
        : "";

      return { role, content };
    }).filter((m) => m.content.trim().length > 0);

    if (
      !safeMessages.length ||
      safeMessages[safeMessages.length - 1].role !== "user"
    ) {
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
          max_tokens: 700,
          temperature: 0.7
        })
      }
    );

    const data = await response.json();

    if (!response.ok) {
      console.error("Groq API error:", data);

      return res.status(response.status).json({
        error: data?.error?.message ||
          "Groq yapay zekâ servisi cevap vermedi."
      });
    }

    const answer =
      data.choices?.[0]?.message?.content?.trim();

    if (!answer) {
      return res.status(502).json({
        error: "Yapay zekâdan okunabilir cevap gelmedi."
      });
    }

    return res.json({
      answer,
      model: MODEL
    });

  } catch (error) {
    console.error("ALYA server error:", error);

    return res.status(500).json({
      error: "Sunucu hatası. Biraz sonra tekrar dene."
    });
  }
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`ALYA AI listening on port ${PORT}`);
});
