# ALYA TRADER AI 1.0

Başlangıç prototipi: Binance Spot herkese açık piyasa verilerini okur ve basit teknik gösterge aday sinyalleri üretir.

## Güvenlik ve kapsam
- Yalnızca herkese açık Binance piyasa verisi kullanılır.
- API anahtarı yoktur.
- Emir gönderme / gerçek alım-satım kesinlikle yoktur.
- Haber ve FED entegrasyonu henüz eklenmemiştir.
- Sinyaller eğitim amaçlıdır; yatırım tavsiyesi veya kâr garantisi değildir.

## Yerel çalıştırma
Node.js 20 veya üzeri:
```bash
npm install
npm start
```
Tarayıcıda `http://localhost:3000` aç.

## GitHub
Yeni ve ayrı bir repository oluştur: `alya-trader-ai`.
Bu klasördeki dosyaları repository'nin kök dizinine yükle.

## Render
- New + → Web Service
- GitHub repository: `alya-trader-ai`
- Runtime: Node
- Build Command: `npm install`
- Start Command: `npm start`
- Root Directory: boş
- Environment variable gerekmez.

Render, `PORT` değerini otomatik sağlar.

## Sonraki geliştirme aşamaları
1. Paper-trading cüzdanı, komisyon ve kayma modellemesi.
2. Geçmiş veri üzerinde backtest ve ileriye dönük test.
3. Kaynaklı haber akışı ve FED ekonomik takvimi.
4. Risk limitleri, işlem günlüğü ve bildirimler.
5. Ancak ayrı güvenlik incelemesinden sonra, isteğe bağlı ve varsayılan kapalı gerçek işlem entegrasyonu.
