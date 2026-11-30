# cgv-check-booking

Báo Telegram khi CGV mở bán vé **AVENGERS: NGÀY TẬN THẾ**. Chạy local trên Windows hoặc macOS.

## Cài đặt (1 lần trên mỗi máy)

1. Cài Node.js LTS (>= 20.6) từ https://nodejs.org
2. Trong thư mục project:
   ```bash
   npm install
   ```
3. Tạo file `.env` (copy từ `.env.example`), điền `TELEGRAM_BOT_TOKEN` và `TELEGRAM_CHAT_ID`.

## Chạy

```bash
npm start
```

Dừng bằng `Ctrl + C`.

## Đổi phim

Sửa `TARGET` (một phần URL phim trên cgv.vn) và `TARGET_NAME` ở đầu `index.js`.
