# ALYA AI 0.2

Telefon tarayıcısından erişilebilen, Node.js sunuculu AI sohbet prototipi.

## Replit kurulumu
1. Replit'te yeni bir **Node.js** repl oluştur.
2. Bu ZIP içindeki dosyaları proje köküne yükle; `public` klasörü korunmalı.
3. Shell/Console üzerinden `npm install` çalıştır.
4. Tools > Secrets bölümüne `OPENAI_API_KEY` adında secret ekle ve kendi API anahtarını değer olarak gir.
5. İsteğe bağlı `OPENAI_MODEL` secret'ı ekleyebilirsin. Varsayılan model `gpt-6-luna`.
6. Run komutuyla `npm start` çalıştır. Replit webview/preview adresini aç.

## Güvenlik ve ücret
- API anahtarını HTML/JavaScript dosyasına koyma; yalnızca Replit Secrets'ta tut.
- ChatGPT aboneliği API kullanım ücretini kapsamaz. API kullanımı ayrı faturalandırılır.
- Harcama limitlerini API Platform'da ayarla ve kullanımı takip et.
- Bu prototipte kullanıcı girişi, kalıcı sohbet hafızası ve kötüye kullanım koruması henüz yok. Herkese açık yayınlamadan önce bunları ekle.
