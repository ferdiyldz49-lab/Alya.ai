
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: "100kb" }));
app.use(express.static(path.join(__dirname, "public")));

const symbols = {
  BTCUSDT: "BTC-USDT",
  ETHUSDT: "ETH-USDT",
  BNBUSDT: "BNB-USDT",
  SOLUSDT: "SOL-USDT",
  XRPUSDT: "XRP-USDT"
};

const intervals = {
  "5m": "5m",
  "15m": "15m",
  "1h": "1H",
  "4h": "4H",
  "1d": "1D"
};

function ema(values, period) {
  if (values.length < period) return null;

  const k = 2 / (period + 1);
  let result = values[0];

  for (let i = 1; i < values.length; i++) {
    result = values[i] * k + result * (1 - k);
  }

  return result;
}

function rsi(values, period = 14) {
  if (values.length <= period) return null;

  let gains = 0;
  let losses = 0;

  for (let i = 1; i <= period; i++) {
    const change = values[i] - values[i - 1];
    gains += Math.max(change, 0);
    losses += Math.max(-change, 0);
  }

  let avgGain = gains / period;
  let avgLoss = losses / period;

  for (let i = period + 1; i < values.length; i++) {
    const change = values[i] - values[i - 1];

    avgGain = (avgGain * (period - 1) +
      Math.max(change, 0)) / period;

    avgLoss = (avgLoss * (period - 1) +
      Math.max(-change, 0)) / period;
  }

  if (avgLoss === 0) return 100;

  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

function getSignalQuality({
  signal,
  rsiValue,
  ema9Value,
  ema21Value,
  volumeRatio,
  changePct,
  price
}) {
  const gap = price
    ? Math.abs(ema9Value - ema21Value) / price
    : 0;

  const volumeScore =
    volumeRatio > 1.2 ? 20 :
    volumeRatio > 0.8 ? 12 : 0;

  const momentumBull =
    changePct > 0.2 ? 15 :
    changePct > 0 ? 8 : 0;

  const momentumBear =
    changePct < -0.2 ? 15 :
    changePct < 0 ? 8 : 0;

  const gapScore =
    gap >= 0.003 ? 10 :
    gap >= 0.001 ? 5 : 0;

  const bullishScore =
    (ema9Value > ema21Value ? 30 : 0) +
    (rsiValue >= 50 && rsiValue < 70 ? 25 :
      (rsiValue >= 45 && rsiValue < 50) ||
      (rsiValue >= 70 && rsiValue < 75) ? 12 : 0) +
    volumeScore +
    momentumBull +
    (ema9Value > ema21Value ? gapScore : 0);

  const bearishScore =
    (ema9Value < ema21Value ? 30 : 0) +
    (rsiValue >= 30 && rsiValue < 50 ? 25 :
      (rsiValue >= 50 && rsiValue < 55) ||
      rsiValue < 30 ? 12 : 0) +
    volumeScore +
    momentumBear +
    (ema9Value < ema21Value ? gapScore : 0);

  const confidence =
    signal === "AL" ? bullishScore :
    signal === "SAT" ? bearishScore :
    Math.max(bullishScore, bearishScore);

  return {
    confidence,
    strength:
      confidence >= 70 ? "GÜÇLÜ" :
      confidence >= 45 ? "ORTA" : "ZAYIF"
  };
}

async function getMarket(symbol, interval) {
  const url = new URL("https://www.okx.com/api/v5/market/candles");

  url.search = new URLSearchParams({
    instId: symbols[symbol],
    bar: intervals[interval],
    limit: "100"
  });

  const response = await fetch(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(12000)
  });

  if (!response.ok) {
    throw new Error("OKX bağlantı hatası: " + response.status);
  }

  const result = await response.json();

  if (result.code !== "0" ||
      !Array.isArray(result.data) ||
      result.data.length < 30) {
    throw new Error(
      result.msg || "Yeterli piyasa verisi bulunamadı."
    );
  }

  // OKX verileri yeni mumdan eski muma sıralanır.
  return result.data.reverse().map(row => ({
    time: Number(row[0]),
    open: Number(row[1]),
    high: Number(row[2]),
    low: Number(row[3]),
    close: Number(row[4]),
    volume: Number(row[5])
  }));
}

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    service: "ALYA TRADER AI",
    mode: "paper-only",
    provider: "OKX",
    liveTrading: false
  });
});

app.get("/api/market", async (req, res) => {
  try {
    const symbol = String(
      req.query.symbol || "BTCUSDT"
    ).toUpperCase();

    const interval = String(
      req.query.interval || "15m"
    );

    if (!symbols[symbol]) {
      return res.status(400).json({
        error: "Desteklenmeyen kripto para."
      });
    }

    if (!intervals[interval]) {
      return res.status(400).json({
        error: "Desteklenmeyen zaman aralığı."
      });
    }

    const candles = await getMarket(symbol, interval);

    const closes = candles.map(c => c.close);
    const volumes = candles.map(c => c.volume);

    const price = closes.at(-1);
    const previous = closes.at(-2);

    const ema9 = ema(closes, 9);
    const ema21 = ema(closes, 21);
    const currentRsi = rsi(closes);

    const avgVolume = volumes
      .slice(-21, -1)
      .reduce((a, b) => a + b, 0) / 20;

    const volumeRatio = avgVolume
      ? volumes.at(-1) / avgVolume
      : 0;

    const changePct =
      ((price - previous) / previous) * 100;

    let signal = "BEKLE";
    let explanation = "Yeterli AL veya SAT koşulu oluşmadı.";

    if (
      ema9 > ema21 &&
      currentRsi >= 50 &&
      currentRsi < 70 &&
      volumeRatio > 0.8
    ) {
      signal = "AL";
      explanation = "Trend ve momentum olumlu. Sanal işlem adayı.";
    } else if (
      ema9 < ema21 &&
      currentRsi < 50
    ) {
      signal = "SAT";
      explanation = "Trend zayıf. Sanal pozisyon çıkışını değerlendir.";
    }
const quality = getSignalQuality({
  signal,
  rsiValue: currentRsi,
  ema9Value: ema9,
  ema21Value: ema21,
  volumeRatio,
  changePct,
  price
});
    res.json({
      ok: true,
      provider: "OKX",
      symbol,
      interval,
      price,
      changePct,
      rsi: currentRsi,
      ema9,
      ema21,
      volumeRatio,
      signal,
      explanation,
      confidence: quality.confidence,
signalStrength: quality.strength,
      candles,
      updatedAt: new Date().toISOString(),
      mode: "paper-only",
      liveTrading: false
    });

  } catch (error) {
    console.error("ALYA MARKET ERROR:", error.message);

    res.status(502).json({
      error: "Piyasa verisi alınamadı.",
      detail: error.message
    });
  }
});

app.get("/api/scan", async (req, res) => {
  try {
    const interval = String(req.query.interval || "15m");

    if (!intervals[interval]) {
      return res.status(400).json({
        error: "Desteklenmeyen zaman aralığı."
      });
    }

    // OKX üzerindeki spot USDT paritelerini al.
    const tickerUrl = new URL(
      "https://www.okx.com/api/v5/market/tickers"
    );
    tickerUrl.searchParams.set("instType", "SPOT");

    const tickerResponse = await fetch(tickerUrl, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(12000)
    });

    if (!tickerResponse.ok) {
      throw new Error("OKX coin listesi alınamadı.");
    }

    const tickerResult = await tickerResponse.json();

    if (tickerResult.code !== "0") {
      throw new Error("OKX ticker hatası.");
    }

    const excluded = [
      "USDC", "USDT", "DAI", "FDUSD",
      "TUSD", "USDE", "USDS"
    ];

    const tickers = tickerResult.data
      .filter(t => {
        const parts = t.instId.split("-");
        return parts.length === 2 &&
          parts[1] === "USDT" &&
          !excluded.includes(parts[0]) &&
          Number(t.volCcy24h) > 0;
      })
      .sort((a, b) =>
        Number(b.volCcy24h) - Number(a.volCcy24h)
      )
      .slice(0, 10);

    // En yüksek hacimli 10 coini analiz et.
    const scans = await Promise.allSettled(
      tickers.map(async ticker => {
        const url = new URL(
          "https://www.okx.com/api/v5/market/candles"
        );

        url.search = new URLSearchParams({
          instId: ticker.instId,
          bar: intervals[interval],
          limit: "100"
        });

        const response = await fetch(url, {
          headers: { Accept: "application/json" },
          signal: AbortSignal.timeout(12000)
        });

        if (!response.ok) {
          throw new Error("Mum verisi alınamadı.");
        }

        const result = await response.json();

        if (result.code !== "0" ||
            !Array.isArray(result.data) ||
            result.data.length < 30) {
          throw new Error("Yetersiz mum verisi.");
        }

        const candles = result.data.reverse();
        const closes = candles.map(c => Number(c[4]));
        const volumes = candles.map(c => Number(c[5]));

        const price = closes.at(-1);
        const previous = closes.at(-2);
        const ema9 = ema(closes, 9);
        const ema21 = ema(closes, 21);
        const currentRsi = rsi(closes);

        const avgVolume = volumes
          .slice(-21, -1)
          .reduce((a, b) => a + b, 0) / 20;

        const volumeRatio = avgVolume
          ? volumes.at(-1) / avgVolume
          : 0;

        const changePct =
          ((price - previous) / previous) * 100;

        let signal = "BEKLE";
        let explanation = "Net sinyal oluşmadı.";

        if (
          ema9 > ema21 &&
          currentRsi >= 50 &&
          currentRsi < 70 &&
          volumeRatio > 0.8
        ) {
          signal = "AL";
          explanation = "Yükseliş trendi ve hacim desteği.";
        } else if (
          ema9 < ema21 &&
          currentRsi < 50
        ) {
          signal = "SAT";
          explanation = "Düşüş trendi tespit edildi.";
        }
const quality = getSignalQuality({
  signal,
  rsiValue: currentRsi,
  ema9Value: ema9,
  ema21Value: ema21,
  volumeRatio,
  changePct,
  price
});
        return {
          symbol: ticker.instId.replace("-", ""),
          price,
          changePct,
          rsi: currentRsi,
          ema9,
          ema21,
          volumeRatio,
          signal,
explanation,
confidence: quality.confidence,
signalStrength: quality.strength,
volume24h: Number(ticker.volCcy24h)
          
    
        };
      })
    );

    const results = scans
      .filter(item => item.status === "fulfilled")
      .map(item => item.value)
      .sort((a, b) => {
        const rank = { AL: 0, SAT: 1, BEKLE: 2 };
        return rank[a.signal] - rank[b.signal];
      });

    res.json({
      ok: true,
      provider: "OKX",
      interval,
      scanned: results.length,
      requested: tickers.length,
      results,
      updatedAt: new Date().toISOString(),
      mode: "paper-only",
      liveTrading: false
    });

  } catch (error) {
    console.error("ALYA SCAN ERROR:", error.message);

    res.status(502).json({
      error: "Coin taraması yapılamadı.",
      detail: error.message
    });
  }
});

app.get("/api/news-status", (_req, res) => {
  res.json({
    configured: false,
    message: "Haber entegrasyonu sonraki aşamada eklenecek."
  });
});

app.get("/", (_req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.listen(PORT, "0.0.0.0", () => {
  console.log("ALYA TRADER AI running on port " + PORT);
});
