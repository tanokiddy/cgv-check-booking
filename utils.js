import { chromium } from 'playwright';
import https from 'https';

// For retry request
let retryTime = 0;
let timerId = 0;
const TIMEDELAY = 4000;
const BOT_TOKEN = '8444600856:AAFkbTV381AEplmQi-T2g9AhKvuRwp32PpU';
const CHAT_ID = -1004471059458;

export async function sendMsgToTelegram(message) {
  if (!message || retryTime > 3) {
    return;
  }
  const payload = JSON.stringify({
    chat_id: CHAT_ID,
    text: message,
  });
  const options = {
    hostname: 'api.telegram.org',
    path: `/bot${BOT_TOKEN}/sendMessage`,
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(payload),
    },
  };
  const req = https.request(options, (res) => {
    if (res.statusCode >= 200 && res.statusCode < 300) {
      res.on('data', (d) => process.stdout.write(d));
      res.on('end', () => console.log('Send message to telegram successfully'));
      return;
    }

    res.on('data', (d) => process.stdout.write(d));
    res.on('end', () => {
      retryTime += 1;
      clearTimeout(timerId);
      timerId = setTimeout(() => {
        sendMsgToTelegram(message);
      }, TIMEDELAY * retryTime);
    });
  });

  req.on('error', () => {
    retryTime += 1;
    clearTimeout(timerId);
    timerId = setTimeout(() => {
      sendMsgToTelegram(message);
    }, TIMEDELAY * retryTime);
  });
  req.write(payload);
  req.end();
}

export async function fetchData(url) {
  const browser = await chromium.launch({
    headless: true,
    // args: [
    //   '--no-sandbox',
    //   '--disable-setuid-sandbox',
    //   '--disable-dev-shm-usage',
    //   '--disable-blink-features=AutomationControlled',
    // ],
  });

  const context = await browser.newContext({
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36',
    locale: 'vi-VN',
  });

  const page = await context.newPage();

  try {
    await page.goto(url, {
      waitUntil: 'domcontentloaded',
      timeout: 30000,
    });

    // Đợi JS challenge (nếu có) chạy xong
    await page.waitForLoadState('networkidle');

    // Nếu challenge redirect thì chờ thêm chút
    await page.waitForTimeout(1500);

    const html = await page.content();

    return html;
  } finally {
    await browser.close();
  }
}

export function getCurrentTime() {
  const date = new Date();

  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = date.getFullYear();

  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  const seconds = String(date.getSeconds()).padStart(2, '0');

  return `${hours}:${minutes}:${seconds} ${day}/${month}/${year} \n`;
}
