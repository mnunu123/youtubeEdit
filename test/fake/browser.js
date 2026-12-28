// 시험에 쓸 진짜 브라우저. 윈도우에서는 Edge, 없으면 Chrome을 쓴다.
import { chromium } from 'playwright-core';
import { findBrowser } from '../../server/windows.js';

export async function openBrowser(options = {}) {
  const executablePath = process.env.YOUTUBEEDIT_BROWSER || findBrowser('msedge') || findBrowser('chrome');
  if (!executablePath) return null;
  return chromium.launch({ executablePath, args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--force-color-profile=srgb'], ...options });
}
