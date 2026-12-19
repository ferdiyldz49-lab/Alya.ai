import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = process.env.PORT || 3000;
const SYMBOL = process.env.BINANCE_SYMBOL || "BTCUSDT";
const INTERVAL = process.env.BINANCE_INTERVAL || "15m";

app.use(express.json({ limit: "100kb" }));
app.use(express.static(path.join(__dirname, "public")));

async function getKlines() {
  const url = new URL("https://api.binance.com/api/v3/klines");
  url.search = new URLSearchParams({ symbol: SYMBOL, interval: INTERVAL, limit: "120" });
  const response = await fetch(url, { headers: { "Accept": "application/json" } });
  if (!response.ok) throw new Error(`Binance market-data request failed (${response.status})`);
  return response.json();
}

function ema(values, period) {
  const k = 2 / (period + 1);
  let result = values[0];
  for (let i = 1; i < values.length; i++) result = values[i] * k + result * (1 - k);
  return result;
}

function rsi(values, period = 14) {
  if (values.length <= period) return null;
  let gains = 0, losses = 0;
  for (let i = values.length - period; i < values.length; i++) {
    const change = values[i] - values[i - 1];
    if (change > 0) gains += change;
    else losses -= change;
  }
  if (losses === 0) return 100;
  const rs = (gains / period) / (losses / period);
  return 100 - (100 / (1 + rs));
}

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, mode: "paper-only", symbol: SYMBOL, interval: INTERVAL, liveTrading: false });
});

app.get("/api/market", async (_req, res) => {
  try {
    const rows = await getKlines();
    const closes = rows.map(row => Number(row[4]));
    const volumes = rows.map(row => Number(row[5]));
    const last = closes.at(-1);
    const previous = closes.at(-2);
    const fastEma = ema(closes.slice(-50), 9);
    const slowEma = ema(closes.slice(-100), 21);
    const currentRsi = rsi(closes);
    const changePct = ((last - previous) / previous) * 100;
    const avgVolume = volumes.slice(-21, -1).reduce((a,b) => a+b, 0) / 20;
    const volumeRatio = avgVolume ? volumes.at(-1) / avgVolume : 0;

    let signal = "WAIT";
    let explanation = "Sinyal için yeterli doğrulama yok; bekle.";
    if (fastEma > slowEma && currentRsi >= 50 && currentRsi < 70 && volumeRatio > 0.8) {
      signal = "BUY_CANDIDATE";
      explanation = "Trend ve momentum olumlu. Bu yalnızca sanal işlem adayıdır.";
    } else if (fastEma < slowEma && currentRsi < 50) {
      signal = "SELL_CANDIDATE";
      explanation = "Trend zayıf. Sanal pozisyon varsa çıkış koşullarını değerlendir.";
    }

    res.json({
      symbol: SYMBOL,
      interval: INTERVAL,
      price: last,
      changePct,
      rsi: currentRsi,
      ema9: fastEma,
      ema21: slowEma,
      volumeRatio,
      signal,
      explanation,
      candles: rows.slice(-60).map(row => ({ time: row[0], open: Number(row[1]), high: Number(row[2]), low: Number(row[3]), close: Number(row[4]), volume: Number(row[5]) })),
      mode: "paper-only",
      liveTrading: false,
      note: "Eğitim amaçlı basit gösterge prototipi; yatırım tavsiyesi veya kârlılık garantisi değildir."
    });
  } catch (error) {
    res.status(502).json({ error: "Piyasa verisi alınamadı.", detail: error.message });
  }
});

app.get("/api/news-status", (_req, res) => {
  res.json({
    configured: false,
    message: "Haber/FED kaynak entegrasyonu sonraki aşamada eklenecek. Henüz haber tabanlı işlem kararı verilmez."
  });
});

app.listen(PORT, () => console.log(`ALYA TRADER AI running on port ${PORT}`));
