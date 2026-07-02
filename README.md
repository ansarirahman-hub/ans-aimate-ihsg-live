# Ans_AImate — IHSG Live AI Dashboard

Template web pribadi untuk analisa saham Indonesia dengan dashboard utama IHSG.

## Fitur

- Dashboard utama IHSG
- Chart IHSG 120 hari
- Market radar saham Indonesia: BBCA, BBRI, BMRI, TLKM, ASII, ANTM, ADRO, GOTO
- Input kode saham dan analisa lengkap
- RSI 14
- MACD
- EMA 9, 20, 50, 200
- MA 20, 50, 200
- Volume ratio
- Support dan resistance
- Posisi harga terhadap range 52 minggu
- Sentimen IHSG sebagai filter pasar
- Kesimpulan: BELI BERTAHAP, BELI JIKA KONFIRMASI, TUNGGU/PANTAU, atau HINDARI DULU
- Pertimbangan scalping, swing trading, dan jangka panjang
- Watchlist, portfolio, dan jurnal trading

## Cara menjalankan

Pastikan komputer sudah terpasang Node.js.

```bash
node server.js
```

Lalu buka browser:

```text
http://localhost:3000
```

Atau:

```bash
npm start
```

## Penting

Jangan buka langsung file `index.html` jika ingin data tersambung. Jalankan `node server.js`, karena web membutuhkan backend lokal untuk mengambil data dari internet dan menghindari masalah CORS.

## Sumber data

Versi ini memakai endpoint chart Yahoo Finance lewat backend proxy lokal. Data dapat terlambat, berubah, atau gagal bila endpoint dibatasi. Untuk penggunaan resmi/komersial, gunakan data resmi IDX Data Services atau vendor data pasar berlisensi.

## Disclaimer

Web ini adalah alat bantu analisa dan edukasi. Bukan rekomendasi investasi final, bukan ajakan beli/jual, dan bukan jaminan profit. Keputusan tetap menjadi tanggung jawab pengguna.
