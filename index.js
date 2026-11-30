import { chromium } from 'playwright';

const DELAY_MINUTES = 10;
const PAGES = [
  'https://www.cgv.vn/default/movies/coming-soon-1.html',
  'https://www.cgv.vn/default/movies/now-showing.html',
];
// Tên trên CGV: "AVENGERS: NGÀY TẬN THẾ" — /default/avengers-doomsday.html
const TARGET = 'avengers-doomsday';
const TARGET_NAME = 'AVENGERS: NGÀY TẬN THẾ';

const { TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID } = process.env;
let lastListing = '';
let hasError = false;
let statusMessageId = null; // tin trạng thái đang được sửa lại sau mỗi lần check

const now = () => new Date().toLocaleString('vi-VN', { hour12: false });

/** Gọi Telegram Bot API, trả về `result` hoặc null nếu lỗi. */
async function telegram(method, params) {
  try {
    const res = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: TELEGRAM_CHAT_ID, ...params }),
    });
    const data = await res.json();
    if (!data.ok) console.error(`Telegram ${method} error:`, data.description);
    return data.ok ? data.result : null;
  } catch (err) {
    console.error(`Telegram ${method} error:`, err.message);
    return null;
  }
}

// `extra`: tuỳ chọn thêm của Telegram (parse_mode, reply_markup…)
async function sendTelegram(text, extra = {}) {
  statusMessageId = null; // có tin mới -> lần sau gửi tin trạng thái mới để nó luôn nằm cuối chat
  return telegram('sendMessage', { text: text.slice(0, 4000), ...extra });
}

/**
 * Tin trạng thái: chỉ 1 tin duy nhất, mỗi lần check thì SỬA lại nội dung (edit không bắn noti).
 * `disable_notification` của Telegram chỉ tắt âm thanh, vẫn hiện thông báo -> không dùng được cho việc này.
 */
async function updateStatus(text) {
  if (statusMessageId && (await telegram('editMessageText', { message_id: statusMessageId, text }))) return;
  const msg = await sendTelegram(text, { disable_notification: true });
  statusMessageId = msg?.message_id ?? null;
}

/** Trả về danh sách phim của từng trang trong PAGES. */
async function scrapeMovies() {
  const browser = await chromium.launch({
    args: ['--disable-blink-features=AutomationControlled'], // tắt navigator.webdriver
  });
  try {
    const page = await browser.newPage({ locale: 'vi-VN' });
    const result = [];
    for (const url of PAGES) {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
      await page.waitForSelector('.film-lists', { timeout: 30000 }); // không thấy = bị chặn / lỗi trang
      result.push(
        await page.$$eval('.film-lists.item', (nodes) =>
          nodes.map((node) => ({
            href: node.querySelector('h2.product-name a')?.href ?? '',
            bookable: !!node.querySelector('button.btn-booking'),
            text: [node.querySelector('.product-name'), ...node.querySelectorAll('.cgv-movie-info')]
              .map((n) => n?.textContent.trim().replace(/\s+/g, ' '))
              .join('\n'),
          })),
        ),
      );
    }
    return result;
  } finally {
    await browser.close();
  }
}

const escapeHtml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const ICONS = { 'Thể loại': '🎭', 'Thời lượng': '⏱', 'Khởi chiếu': '📅' };

/** Tin báo mở bán: chữ in đậm + nút "Đặt vé ngay" bấm thẳng vào trang phim. */
function sendTicketAlert(movie) {
  const [title, ...info] = movie.text.split('\n');
  const infoLines = info
    .filter((line) => !line.endsWith(':')) // bỏ dòng trống kiểu "Thời lượng:"
    .map((line) => {
      const [label, ...rest] = line.split(':');
      return `${ICONS[label] ?? '▫️'} <b>${escapeHtml(label)}:</b>${escapeHtml(rest.join(':'))}`;
    });

  const text = [
    '🚨🚨🚨 <b>ĐÃ MỞ BÁN VÉ!</b> 🚨🚨🚨',
    '',
    `🎬 <b>${escapeHtml(title)}</b>`,
    '',
    ...infoLines,
    '',
    `🕒 <i>${now()}</i>`,
  ].join('\n');

  return sendTelegram(text, {
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: [[{ text: '🎟️ ĐẶT VÉ NGAY', url: movie.href }]] },
  });
}

async function check() {
  const [comingSoon, nowShowing] = await scrapeMovies();
  if (hasError) await sendTelegram('✅ CGV đã truy cập lại được');
  hasError = false;

  const target = [...comingSoon, ...nowShowing].find((m) => m.href.includes(TARGET) && m.bookable);
  if (target) await sendTicketAlert(target);

  const listing = comingSoon
    .filter((m) => m.bookable)
    .map((m) => m.text)
    .join('\n\n--------------------\n\n');
  if (listing !== lastListing) {
    lastListing = listing;
    await sendTelegram(`🎬 CGV - Phim sắp chiếu đã bắt đầu cho đặt vé\n${now()}\n\n${listing}`);
  }
  if (!target) await updateStatus(`⏳ ${TARGET_NAME}: chưa mở bán\n🕒 Check lần cuối: ${now()}`);
}

async function loop() {
  try {
    await check();
  } catch (err) {
    console.error(err);
    if (!hasError) await sendTelegram(`⚠️ Lỗi khi check CGV: ${err.message}`);
    hasError = true;
  }
  setTimeout(loop, DELAY_MINUTES * 60000);
}

loop();
