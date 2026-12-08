import { TEMPLATES } from './templates.js';
import { insertTextIntoSlack } from './slack-inserter.js';

/**
 * 対象URLがブラウザ版 Slack かどうかを判定する。
 * Slack 以外のタブや chrome:// 等の制限ページでは注入を行わない。
 *
 * @param {string | undefined} rawUrl
 * @returns {boolean}
 */
function isSlackUrl(rawUrl) {
  if (typeof rawUrl !== 'string') {
    return false;
  }

  try {
    const url = new URL(rawUrl);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
      return false;
    }
    return url.hostname === 'slack.com' || url.hostname.endsWith('.slack.com');
  } catch {
    return false;
  }
}

/**
 * 現在のアクティブタブを取得する。
 *
 * @param {chrome.tabs.Tab | undefined} eventTab
 * @returns {Promise<chrome.tabs.Tab | undefined>}
 */
async function resolveTargetTab(eventTab) {
  if (eventTab && typeof eventTab.id === 'number') {
    return eventTab;
  }

  const [activeTab] = await chrome.tabs.query({
    active: true,
    currentWindow: true,
  });
  return activeTab;
}

chrome.commands.onCommand.addListener(async (command, tab) => {
  const text = TEMPLATES[command];
  if (typeof text !== 'string') {
    return;
  }

  let targetTab;
  try {
    targetTab = await resolveTargetTab(tab);
  } catch {
    return;
  }

  if (!targetTab || typeof targetTab.id !== 'number' || !isSlackUrl(targetTab.url)) {
    return;
  }

  try {
    await chrome.scripting.executeScript({
      target: { tabId: targetTab.id },
      world: 'MAIN',
      func: insertTextIntoSlack,
      args: [text],
    });
  } catch {
    // 制限ページ・未読み込みタブ・閉じたタブ等ではコンソールエラーを出さずに終了する
  }
});
