
import express from "express";
import path from "node:path";
import fs from "node:fs/promises";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: "100kb" }));
app.use(express.static(path.join(__dirname, "public")));

const SYMBOLS = {
  BTCUSDT: "BTC-USDT",
  ETHUSDT: "ETH-USDT",
  BNBUSDT: "BNB-USDT",
  SOLUSDT: "SOL-USDT",
  XRPUSDT: "XRP-USDT"
};

const INTERVALS = {
  "5m": "5m",
  "15m": "15m",
  "1h": "1H",
  "4h": "4H",
  "1d": "1D"
};

const CONFIG = {
  startingBalance: 10000,
  pollMs: 20000,
  interval: "15m",
  maxPositions: 1,
  riskPerTrade: 0.01,
  dailyLossLimit: 0.03,
  maxPositionValue: 1000,
  stopLossPct: 0.015,
  takeProfitPct: 0.03,
  feeRate: 0.001,
  minConfidence: 70
};

const DATA_DIR = path.join(__dirname, "data");
const STATE_FILE = path.join(DATA_DIR, "paper-state.json");

let state;
let busy = false;
let running = false;
let lastRun = null;
let lastError = null;

function initialState() {
  return {
    enabled: true,
    balance: CONFIG.startingBalance,
    realizedPnl: 0,
    positions: [],
    trades: [],
    daily: {
      date: new Date().toISOString().slice(0, 10),
      startEquity: CONFIG.startingBalance,
      halted: false
    }
  };
}

async function saveState() {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const temp = STATE_FILE + ".tmp";
  await fs.writeFile(temp, JSON.stringify(state, null, 2));
  await fs.rename(temp, STATE_FILE);
}

async function loadState() {
  await fs.mkdir(DATA_DIR, { recursive: true });
  try {
    state = JSON.parse(await fs.readFile(STATE_FILE, "utf8"));
    if (
      typeof state.balance !== "number" ||
      !Array.isArray(state.positions) ||
      !Array.isArray(state.trades)
    ) throw new Error("Geçersiz kayıt");
  } catch {
    state = initialState();
    await saveState();
  }
}

async function okxGet(url) {
  const response = await fetch(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(12000)
  });

  if (!response.ok) throw new Error("OKX HTTP " + response.status);

  const result = await response.json();

  if (result.code !== "0") {
    throw new Error(result.msg || "OKX API hatası");
  }

  return result.data;
}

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

function analyze(candles) {
  const closes = candles.map(c => c.close);
  const volumes = candles.map(c => c.volume);

  const price = closes.at(-1);
  const previous = closes.at(-2);
  const ema9 = ema(closes, 9);
  const ema21 = ema(closes, 21);
  const currentRsi = rsi(closes);

  const avgVolume =
    volumes.slice(-21, -1).reduce((a, b) => a + b, 0) / 20;

  const volumeRatio = avgVolume
    ? volumes.at(-1) / avgVolume
    : 0;

  const changePct = previous
    ? ((price - previous) / previous) * 100
    : 0;

  let signal = "BEKLE";
  let explanation = "Yeterli sinyal oluşmadı.";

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

  const gap = Math.abs(ema9 - ema21) / price;

  const volumeScore = volumeRatio > 1.2 ? 20 :
    volumeRatio > 0.8 ? 12 : 0;

  const momentumBull = changePct > 0.2 ? 15 :
    changePct > 0 ? 8 : 0;

  const momentumBear = changePct < -0.2 ? 15 :
    changePct < 0 ? 8 : 0;

  const gapScore = gap >= 0.003 ? 10 :
    gap >= 0.001 ? 5 : 0;

  const bullish =
    (ema9 > ema21 ? 30 : 0) +
    (currentRsi >= 50 && currentRsi < 70 ? 25 :
      ((currentRsi >= 45 && currentRsi < 50) ||
       (currentRsi >= 70 && currentRsi < 75)) ? 12 : 0) +
    volumeScore + momentumBull +
    (ema9 > ema21 ? gapScore : 0);

  const bearish =
    (ema9 < ema21 ? 30 : 0) +
    (currentRsi >= 30 && currentRsi < 50 ? 25 :
      ((currentRsi >= 50 && currentRsi < 55) ||
       currentRsi < 30) ? 12 : 0) +
    volumeScore + momentumBear +
    (ema9 < ema21 ? gapScore : 0);

  const confidence = signal === "AL"
    ? bullish
    : signal === "SAT"
      ? bearish
      : Math.max(bullish, bearish);

  return {
    price,
    changePct,
    rsi: currentRsi,
    ema9,
    ema21,
    volumeRatio,
    signal,
    explanation,
    confidence,
    signalStrength: confidence >= 70
      ? "GÜÇLÜ"
      : confidence >= 45
        ? "ORTA"
        : "ZAYIF"
  };
}

async function getCandles(instId, interval) {
  const url = new URL(
    "https://www.okx.com/api/v5/market/candles"
  );

  url.search = new URLSearchParams({
    instId,
    bar: INTERVALS[interval],
    limit: "100"
  });

  const data = await okxGet(url);

  // Yalnızca kapanmış mumları kullan.
  const candles = data
    .filter(row => row[8] === "1")
    .reverse()
    .map(row => ({
      time: Number(row[0]),
      open: Number(row[1]),
      high: Number(row[2]),
      low: Number(row[3]),
      close: Number(row[4]),
      volume: Number(row[5])
    }));

  if (candles.length < 30) {
    throw new Error("Yeterli kapanmış mum bulunamadı.");
  }

  return candles;
}

async function getPrices() {
  const data = await okxGet(
    "https://www.okx.com/api/v5/market/tickers?instType=SPOT"
  );

  const prices = {};

  for (const ticker of data) {
    if (Object.values(SYMBOLS).includes(ticker.instId)) {
      prices[ticker.instId] = Number(ticker.last);
    }
  }

  return prices;
}

function equity(prices = {}) {
  let total = state.balance;

  for (const p of state.positions) {
    const price = prices[p.instId] || p.lastPrice || p.entryPrice;

    // Nakit + açık pozisyonun piyasa değeri - tahmini çıkış ücreti.
    const value = price * p.quantity;
    total += value - value * CONFIG.feeRate;
  }

  return total;
}

function resetDaily() {
  const today = new Date().toISOString().slice(0, 10);

  if (state.daily.date !== today) {
    state.daily = {
      date: today,
      startEquity: equity(),
      halted: false
    };
  }
}

function openPosition(symbol, instId, price, confidence) {
  const accountEquity = equity();
  const riskMoney = accountEquity * CONFIG.riskPerTrade;

  const stopDistance = price * CONFIG.stopLossPct;
  const quantityByRisk = riskMoney / stopDistance;
  const quantityByCap = CONFIG.maxPositionValue / price;

  const quantity = Math.min(quantityByRisk, quantityByCap);

  if (!Number.isFinite(quantity) || quantity <= 0) return;

  const notional = quantity * price;
  const fee = notional * CONFIG.feeRate;

  if (notional + fee > state.balance) return;

  state.balance -= notional + fee;

  const position = {
    id: `${symbol}-${Date.now()}`,
    symbol,
    instId,
    quantity,
    entryPrice: price,
    lastPrice: price,
    entryFee: fee,
    stopPrice: price * (1 - CONFIG.stopLossPct),
    takeProfitPrice: price * (1 + CONFIG.takeProfitPct),
    confidence,
    openedAt: new Date().toISOString()
  };

  state.positions.push(position);
  console.log("SANAL ALIM:", symbol, price);
}

function closePosition(position, price, reason) {
  const gross = (price - position.entryPrice) * position.quantity;
  const exitFee = price * position.quantity * CONFIG.feeRate;
  const net = gross - exitFee - position.entryFee;

  state.balance += price * position.quantity - exitFee;
  state.realizedPnl += net;

  const trade = {
    id: position.id,
    symbol: position.symbol,
    entryPrice: position.entryPrice,
    exitPrice: price,
    quantity: position.quantity,
    grossPnl: gross,
    fees: position.entryFee + exitFee,
    netPnl: net,
    reason,
    openedAt: position.openedAt,
    closedAt: new Date().toISOString()
  };

  state.trades.unshift(trade);
  state.trades = state.trades.slice(0, 500);

  state.positions = state.positions.filter(
    p => p.id !== position.id
  );

  console.log("SANAL SATIŞ:", position.symbol, reason, net);
}

async function engineCycle() {
  if (busy || !state) return;

  busy = true;

  try {
    resetDaily();

    // Fiyat ve analiz verilerini al.
    const [prices, analyses] = await Promise.all([
      getPrices(),
      Promise.allSettled(
        Object.entries(SYMBOLS).map(async ([symbol, instId]) => {
          const candles = await getCandles(instId, CONFIG.interval);
          return {
            symbol,
            instId,
            analysis: analyze(candles)
          };
        })
      )
    ]);

    const successful = analyses
      .filter(x => x.status === "fulfilled")
      .map(x => x.value);

    // Önce açık pozisyonları kontrol et.
    for (const position of [...state.positions]) {
      const price = prices[position.instId];

      if (!Number.isFinite(price) || price <= 0) continue;

      position.lastPrice = price;

      let reason = null;

      if (price <= position.stopPrice) {
        reason = "STOP_LOSS";
      } else if (price >= position.takeProfitPrice) {
        reason = "TAKE_PROFIT";
      } else {
        const item = successful.find(
          x => x.symbol === position.symbol
        );

        if (
          item?.analysis.signal === "SAT" &&
          item.analysis.confidence >= CONFIG.minConfidence
        ) {
          reason = "STRONG_SELL_SIGNAL";
        }
      }

      if (reason) {
        closePosition(position, price, reason);
      }
    }

    // Günlük toplam öz sermaye düşüşünü kontrol et.
    const dailyLoss = state.daily.startEquity - equity(prices);

    if (dailyLoss >= state.daily.startEquity * CONFIG.dailyLossLimit) {
      for (const position of [...state.positions]) {
        const price = prices[position.instId];
        if (Number.isFinite(price) && price > 0) {
          closePosition(position, price, "DAILY_LOSS_LIMIT");
        }
      }

      state.daily.halted = true;
      state.enabled = false;
    }

    // Yeni alımlar.
    if (
      state.enabled &&
      !state.daily.halted &&
      state.positions.length < CONFIG.maxPositions
    ) {
      for (const item of successful) {
        const { symbol, instId, analysis } = item;

        if (state.positions.some(p => p.symbol === symbol)) continue;

        const price = prices[instId];

        if (
          analysis.signal === "AL" &&
          analysis.confidence >= CONFIG.minConfidence &&
          Number.isFinite(price) &&
          price > 0
        ) {
          openPosition(
            symbol,
            instId,
            price,
            analysis.confidence
          );
          break;
        }
      }
    }

    lastRun = new Date().toISOString();
    lastError = null;
    await saveState();

  } catch (error) {
    lastError = error.message;
    console.error("ALYA ENGINE:", error.message);
  } finally {
    busy = false;
  }
}

function summary() {
  const positions = state.positions.map(p => ({
    ...p,
    unrealizedPnl:
      (p.lastPrice - p.entryPrice) * p.quantity -
      p.entryFee -
      p.lastPrice * p.quantity * CONFIG.feeRate
  }));

  return {
    ok: true,
    mode: "paper-only",
    liveTrading: false,
    engine: {
      running,
      enabled: state.enabled,
      busy,
      pollSeconds: CONFIG.pollMs / 1000,
      lastRun,
      lastError
    },
    settings: CONFIG,
    account: {
      balance: state.balance,
      equity: equity(),
      realizedPnl: state.realizedPnl,
      openPositions: positions.length,
      dailyHalted: state.daily.halted
    },
    positions,
    recentTrades: state.trades.slice(0, 30)
  };
}

// HEALTH
app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    service: "ALYA TRADER AI",
    provider: "OKX",
    mode: "paper-only",
    liveTrading: false,
    pollSeconds: CONFIG.pollMs / 1000
  });
});

// MARKET
app.get("/api/market", async (req, res) => {
  try {
    const symbol = String(req.query.symbol || "BTCUSDT").toUpperCase();
    const interval = String(req.query.interval || "15m");

    if (!SYMBOLS[symbol] || !INTERVALS[interval]) {
      return res.status(400).json({ error: "Geçersiz coin veya zaman aralığı." });
    }

    const candles = await getCandles(SYMBOLS[symbol], interval);

    res.json({
      ok: true,
      provider: "OKX",
      symbol,
      interval,
      ...analyze(candles),
      candles,
      mode: "paper-only",
      liveTrading: false,
      updatedAt: new Date().toISOString()
    });

  } catch (error) {
    res.status(502).json({
      error: "Piyasa verisi alınamadı.",
      detail: error.message
    });
  }
});

// COIN SCAN
app.get("/api/scan", async (req, res) => {
  try {
    const interval = String(req.query.interval || "15m");

    if (!INTERVALS[interval]) {
      return res.status(400).json({ error: "Geçersiz zaman aralığı." });
    }

    const results = await Promise.allSettled(
      Object.entries(SYMBOLS).map(async ([symbol, instId]) => {
        const candles = await getCandles(instId, interval);
        return { symbol, ...analyze(candles) };
      })
    );

    const data = results
      .filter(x => x.status === "fulfilled")
      .map(x => x.value)
      .sort((a, b) => b.confidence - a.confidence);

    res.json({
      ok: true,
      provider: "OKX",
      interval,
      scanned: data.length,
      requested: Object.keys(SYMBOLS).length,
      results: data,
      mode: "paper-only",
      liveTrading: false
    });

  } catch (error) {
    res.status(502).json({
      error: "Coin taraması yapılamadı.",
      detail: error.message
    });
  }
});

// PAPER ACCOUNT
app.get("/api/paper/status", (_req, res) => {
  res.json(summary());
});

// ENABLE
app.post("/api/paper/enable", async (_req, res) => {
  if (state.daily.halted) {
    return res.status(409).json({
      ok: false,
      error: "Günlük zarar limiti doldu. Yeni gün başlamadan motor açılamaz."
    });
  }

  state.enabled = true;
  await saveState();

  res.json(summary());
});

// PAUSE: Açık pozisyonlar izlenmeye devam eder.
app.post("/api/paper/pause", async (_req, res) => {
  state.enabled = false;
  await saveState();

  res.json({
    ok: true,
    message: "Yeni alımlar durduruldu. Açık pozisyonlar izlenmeye devam edecek.",
    ...summary()
  });
});

// RESET
app.post("/api/paper/reset", async (req, res) => {
  if (state.positions.length) {
    return res.status(409).json({
      error: "Açık pozisyon varken hesap sıfırlanamaz."
    });
  }

  if (req.body?.confirm !== "RESET-PAPER-ACCOUNT") {
    return res.status(400).json({
      error: "Sıfırlama onayı gerekli."
    });
  }

  state = initialState();
  await saveState();

  res.json(summary());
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

await loadState();

app.listen(PORT, "0.0.0.0", () => {
  console.log("ALYA TRADER AI running on port " + PORT);

  running = true;

  // İlk kontrol hemen, sonraki kontroller 20 saniyede bir.
  engineCycle();
  const timer = setInterval(engineCycle, CONFIG.pollMs);
  timer.unref?.();
});
