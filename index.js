import { fetchData, sendMsgToTelegram, getCurrentTime } from './utils.js';
import { JSDOM } from 'jsdom';

const DELAY_TIME = 5 * 1000; // By miliseconds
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
        sendMsgToTelegram(`${getCurrentTime()}${message}`);
      }
    })
    .catch((err) => {
      sendMsgToTelegram(err);
    });
}, DELAY_TIME);
