import './shell/styles.css';
import { AppController } from './shell/controller';
import { createServices } from './shell/services';

const root = document.querySelector<HTMLElement>('#app');
if (!root) throw new Error('App root is missing.');
new AppController(root, createServices());

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('./sw.js').catch(() => {
      // The app remains usable when service workers are disabled by the browser.
    });
  });
}
