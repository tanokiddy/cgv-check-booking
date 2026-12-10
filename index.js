import { chromium } from 'playwright';

// Mỗi lần check chỉ tải 1 file HTML (bản cũ mở cả trang ~20 request) nên check dày hơn được.
// Bản cũ để 1 phút từng bị CAPTCHA: nếu lại bị thì tăng lên.
const DELAY_MINUTES = 1; // 1 = 1 phút, 0.5 = 30 giây
const FULL_RELOAD_MINUTES = 30; // định kỳ mở trang đầy đủ để làm mới cookie chống bot
const CAPTCHA_PAUSE_MINUTES = 30; // gặp CAPTCHA thì nghỉ lâu cho IP "nguội" lại
const URL = 'https://www.cgv.vn/default/movies/coming-soon-1.html';
// Tên trên CGV: "AVENGERS: NGÀY TẬN THẾ" — /default/avengers-doomsday.html
const TARGET = 'avengers-doomsday';
const TARGET_NAME = 'AVENGERS: NGÀY TẬN THẾ';

const { TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID } = process.env;
let lastListing = '';
let errorCount = 0; // số lần check lỗi liên tiếp
let statusMessageId = null; // tin trạng thái đang được sửa lại sau mỗi lần check
let context = null; // trình duyệt giữ mở suốt, không mở mới mỗi lần check

const now = () => new Date().toLocaleString('vi-VN', { hour12: false });
const minutes = (m) => m * 60000 * (1 + Math.random() * 0.3); // cộng ngẫu nhiên 0–30% cho đỡ đều như bot (không bao giờ dưới m)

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

/** Tin trạng thái: chỉ 1 tin, mỗi lần check thì SỬA lại nội dung (edit không bắn noti). */
async function updateStatus(text) {
  if (statusMessageId && (await telegram('editMessageText', { message_id: statusMessageId, text }))) return;
  const msg = await sendTelegram(text, { disable_notification: true });
  statusMessageId = msg?.message_id ?? null;
}

/** Gửi ảnh chụp màn hình kèm chú thích (multipart vì là file). */
async function sendPhoto(png, caption) {
  statusMessageId = null;
  const form = new FormData();
  form.append('chat_id', TELEGRAM_CHAT_ID);
  form.append('caption', caption.slice(0, 1000));
  form.append('photo', new Blob([png], { type: 'image/png' }), 'cgv.png');
  try {
    const res = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendPhoto`, { method: 'POST', body: form });
    if (!res.ok) console.error('Telegram sendPhoto error:', await res.text());
  } catch (err) {
    console.error('Telegram sendPhoto error:', err.message);
  }
}

/**
 * Dùng 1 profile trình duyệt cố định (.browser-profile) và giữ mở suốt:
 * cookie chống bot của CGV được giữ lại -> trông như 1 người dùng quay lại trang,
 * thay vì mỗi lần check là 1 trình duyệt mới tinh (dấu hiệu bot rất rõ).
 * HEADLESS=false để hiện cửa sổ (khi cần tự tay giải CAPTCHA).
 */
async function getPage() {
  if (!context) {
    context = await chromium.launchPersistentContext('.browser-profile', {
      headless: process.env.HEADLESS !== 'false',
      args: ['--disable-blink-features=AutomationControlled'], // tắt navigator.webdriver
      locale: 'vi-VN',
      viewport: { width: 1366, height: 768 },
    });
  }
  const page = context.pages()[0] ?? (await context.newPage());
  if (!page.uaFixed) {
    // UA mặc định có chữ "HeadlessChrome" -> CGV chặn. Bỏ chữ "Headless", giữ nguyên phần còn lại (đúng OS, đúng version)
    const ua = (await page.evaluate(() => navigator.userAgent)).replace('HeadlessChrome', 'Chrome');
    await (await context.newCDPSession(page)).send('Network.setUserAgentOverride', { userAgent: ua });
    page.uaFixed = true;
  }
  return page;
}

async function closeBrowser() {
  await context?.close().catch(() => {});
  context = null;
  lastFullLoad = 0;
}

let lastFullLoad = 0;

/** Mở trang đầy đủ (tải cả JS/CSS ~20 request): để lấy/làm mới cookie chống bot, và phát hiện CAPTCHA. */
async function fullLoad(page) {
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 45000 });
  const ok = await page.waitForSelector('.film-lists', { timeout: 30000 }).then(() => true, () => false);
  if (!ok) {
    const body = await page.evaluate(() => document.body?.innerText ?? '').catch(() => '');
    const err = new Error(`Không thấy danh sách phim (tiêu đề trang: "${await page.title()}")`);
    err.captcha = body.includes('testing whether you are a human');
    err.screenshot = await page.screenshot().catch(() => null);
    throw err;
  }
  lastFullLoad = Date.now();
}

/** Check nhẹ: chỉ tải 1 file HTML bằng cookie sẵn có của trang, đọc danh sách phim. null = không đọc được. */
function fetchMovies(page) {
  return page.evaluate(async (url) => {
    const html = await fetch(url, { credentials: 'include' }).then((r) => r.text(), () => '');
    const doc = new DOMParser().parseFromString(html, 'text/html');
    if (!doc.querySelector('.film-lists')) return null;
    return [...doc.querySelectorAll('.film-lists.item')].map((node) => ({
      href: node.querySelector('h2.product-name a')?.href ?? '',
      bookable: !!node.querySelector('button.btn-booking'),
      text: [node.querySelector('.product-name'), ...node.querySelectorAll('.cgv-movie-info')]
        .map((n) => n?.textContent.trim().replace(/\s+/g, ' '))
        .join('\n'),
    }));
  }, URL);
}

/** Trả về danh sách phim ở trang "Phim sắp chiếu". */
async function scrapeMovies() {
  const page = await getPage();
  // Mở trang đầy đủ lần đầu và mỗi FULL_RELOAD_MINUTES; các lần còn lại chỉ check nhẹ
  if (Date.now() - lastFullLoad > FULL_RELOAD_MINUTES * 60000) await fullLoad(page);
  let movies = await fetchMovies(page);
  if (!movies) {
    // Check nhẹ thất bại (cookie hết hạn / bị chặn) -> mở trang đầy đủ để làm mới hoặc chụp lại trang lỗi
    await fullLoad(page);
    movies = await fetchMovies(page);
  }
  if (!movies) throw new Error('Mở được trang nhưng không đọc được danh sách phim');
  return movies;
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
  const movies = await scrapeMovies();
  if (errorCount) await sendTelegram(`✅ CGV đã truy cập lại được\n🕒 ${now()}`);

  const target = movies.find((m) => m.href.includes(TARGET) && m.bookable);
  if (target) await sendTicketAlert(target);

  const listing = movies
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
  let delay = minutes(DELAY_MINUTES);
  try {
    await check();
    errorCount = 0;
  } catch (err) {
    console.error(err);
    errorCount += 1;
    const reason = err.captcha
      ? `🤖 CGV đang hiện CAPTCHA — tạm nghỉ ${CAPTCHA_PAUSE_MINUTES} phút`
      : err.message.split('\n')[0]; // bỏ phần call log dài của Playwright
    if (err.captcha) delay = minutes(CAPTCHA_PAUSE_MINUTES); // cố check tiếp chỉ làm bị chặn lâu hơn
    else await closeBrowser(); // lỗi khác (trình duyệt treo…) -> mở lại cho sạch

    if (errorCount === 1) {
      // Lần lỗi đầu: báo có chuông, kèm ảnh màn hình nếu có
      const caption = `⚠️ Lỗi khi check CGV\n🕒 ${now()}\n${reason}`;
      await (err.screenshot ? sendPhoto(err.screenshot, caption) : sendTelegram(caption));
    } else {
      // Các lần sau: chỉ sửa tin trạng thái (không noti) để biết lỗi gần nhất lúc mấy giờ
      await updateStatus(`❌ Vẫn lỗi (${errorCount} lần liên tiếp)\n🕒 Lỗi gần nhất: ${now()}\n${reason}`);
    }
  }
  setTimeout(loop, delay);
}

process.on('SIGINT', async () => {
  await closeBrowser();
  process.exit(0);
});

loop();
