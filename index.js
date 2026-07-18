import { fetchData, sendMsgToTelegram, getCurrentTime } from './utils.js';
import { JSDOM } from 'jsdom';
import http from 'http';

// const port = process.env.PORT || 3000;
// http.createServer((req, res) => {
//   res.writeHead(200, { 'Content-Type': 'text/plain' });
//   res.end('Cronjob is running...\n');
// }).listen(port, () => {
//   console.log(`Server listening on port ${port}`);
// });

const DELAY_TIME = 1000 * 60 * 10; // By minutes
let currentMessage = '';

setInterval(() => {
  fetchData('https://www.cgv.vn/default/movies/coming-soon-1.html')
    .then((res) => {
      const dom = new JSDOM(res);
      const document = dom.window.document;
      return document;
    })
    .then((document) => {
      const allNodes = Array.from(
        document.querySelectorAll(
          '.film-lists.item:has(h2.product-name a[href])',
        ),
      );
      const availableNodes = allNodes.filter((node) =>
        node.querySelector('ul.add-to-links:has(button.btn-booking)'),
      );

      const targetNode = availableNodes.find((node) =>
        node
          .querySelector('.product-name')
          ?.textContent.trim()
          .toLocaleLowerCase()
          .includes('người nhện'),
      );
      if (targetNode) {
        const title = targetNode
          .querySelector('.product-name')
          ?.textContent.trim();
        const movieInfo = Array.from(
          targetNode
            .querySelector('.product-info')
            .querySelectorAll('.cgv-movie-info'),
        ).map((node) => node.textContent.trim().replace(/\s+/g, ' '));
        const warningMsg = 'WARNING!!!! ĐÃ BẮT ĐẦU MỞ BÁN VÉ SPIDER MAN';
        const message = [title, movieInfo.join('\n')].join('\n');
        sendMsgToTelegram(`${warningMsg}\n${getCurrentTime()}\n\n${message}`);
      }

      const message = availableNodes
        .map((node) => {
          const title = node.querySelector('.product-name')?.textContent.trim();
          const movieInfo = Array.from(
            node
              .querySelector('.product-info')
              .querySelectorAll('.cgv-movie-info'),
          ).map((node) => node.textContent.trim().replace(/\s+/g, ' '));
          return [title, movieInfo.join('\n')].join('\n');
        })
        .join('\n\n--------------------\n\n');
      if (currentMessage !== message) {
        currentMessage = message;
        const title = '🎬 CGV - Phim sắp chiếu đã bắt đầu cho đặt vé';
        sendMsgToTelegram(`${title}\n${getCurrentTime()}\n\n${message}`);
      }
    })
    .catch((err) => {
      sendMsgToTelegram(JSON.stringify(err));
    });
}, DELAY_TIME);
