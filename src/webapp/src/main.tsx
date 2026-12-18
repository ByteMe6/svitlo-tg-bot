// Точка входу: тема до першого рендеру (щоб не блимало), потім React.

import { createRoot } from 'react-dom/client';
import App from './App';
import './styles.css';
import { initTelegram } from './tg';
import { applyTheme } from './theme';

initTelegram();
applyTheme();

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(<App />);
}
