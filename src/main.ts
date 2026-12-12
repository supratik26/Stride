import './styles/fonts.css';
import './styles/main.css';
import { StrideApp } from './ui/app';

const app = new StrideApp();
window.addEventListener('DOMContentLoaded', () => {
  void app.init();
});
