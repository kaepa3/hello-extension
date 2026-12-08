/**
 * ブラウザ版 Slack のメッセージ入力欄を特定し、既存テキストを完全にクリアしたうえで
 * 指定された定型文を挿入する。
 *
 * 注意:
 * chrome.scripting.executeScript({ func: insertTextIntoSlack, args: [text] }) で
 * シリアライズされてページ側へ注入されるため、すべてのヘルパー関数をこの関数内に閉じ込めています。
 *
 * @param {string} text 挿入する定型文
 */
export function insertTextIntoSlack(text) {
  if (typeof text !== 'string') {
    return;
  }

  const EXCLUDED_CONTEXT_SELECTOR = [
    '[data-qa="top_nav_search"]',
    '[data-qa="search_input"]',
    '[role="search"]',
    '[role="combobox"]',
  ].join(', ');

  const PANE_SELECTORS = [
    '[data-qa="threads_flexpane"]',
    '[role="dialog"]',
    '[role="complementary"]',
    '[role="main"]',
  ];

  function isEditableVisible(el) {
    if (!(el instanceof HTMLElement)) {
      return false;
    }
    if (!el.isConnected || !el.isContentEditable) {
      return false;
    }
    if (el.getAttribute('aria-disabled') === 'true') {
      return false;
    }
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function isExcludedContext(el) {
    return Boolean(el.closest(EXCLUDED_CONTEXT_SELECTOR));
  }

  function extractTextbox(container) {
    if (!(container instanceof HTMLElement)) {
      return null;
    }
    if (
      container.getAttribute('role') === 'textbox' &&
      isEditableVisible(container) &&
      !isExcludedContext(container)
    ) {
      return container;
    }

    const preferred = container.querySelector('[contenteditable="true"][role="textbox"]');
    if (preferred && isEditableVisible(preferred) && !isExcludedContext(preferred)) {
      return preferred;
    }

    const fallback = container.querySelector('[contenteditable="true"]');
    if (fallback && isEditableVisible(fallback) && !isExcludedContext(fallback)) {
      return fallback;
    }

    return null;
  }

  function pickBestCandidate(candidates, activeEl) {
    if (candidates.length === 0) {
      return null;
    }
    if (candidates.length === 1) {
      return candidates[0];
    }

    // フォーカスが入力欄外でも同じペイン（スレッド・ダイアログ・メイン領域等）内にあればそちらを優先する
    if (activeEl instanceof HTMLElement) {
      for (const paneSelector of PANE_SELECTORS) {
        const activePane = activeEl.closest(paneSelector);
        if (!activePane) {
          continue;
        }
        const matchInPane = candidates.find((el) => activePane.contains(el));
        if (matchInPane) {
          return matchInPane;
        }
      }
    }

    // モーダル/ダイアログが開いている場合は最優先、次いでメイン領域を優先する
    const inDialog = candidates.find((el) => Boolean(el.closest('[role="dialog"]')));
    if (inDialog) {
      return inDialog;
    }

    const inMain = candidates.find((el) => Boolean(el.closest('[role="main"]')));
    if (inMain) {
      return inMain;
    }

    return candidates[0];
  }

  function findSlackMessageInput() {
    const activeEl = document.activeElement;

    // 1. 現在フォーカスされている要素がメッセージ入力欄内にある場合は最優先で使用する
    if (activeEl instanceof HTMLElement) {
      const activeMessageInput = activeEl.closest('[data-qa="message_input"]');
      if (activeMessageInput) {
        const textbox = extractTextbox(activeMessageInput);
        if (textbox) {
          return textbox;
        }
      }

      const activeTextbox = activeEl.closest('[contenteditable="true"][role="textbox"]');
      if (
        activeTextbox instanceof HTMLElement &&
        isEditableVisible(activeTextbox) &&
        !isExcludedContext(activeTextbox)
      ) {
        return activeTextbox;
      }
    }

    // 2. data-qa="message_input" から表示中のメッセージ入力欄を収集する
    const messageInputCandidates = [];
    const seen = new Set();
    for (const container of document.querySelectorAll('[data-qa="message_input"]')) {
      const textbox = extractTextbox(container);
      if (textbox && !seen.has(textbox)) {
        seen.add(textbox);
        messageInputCandidates.push(textbox);
      }
    }
    const pickedFromDataQa = pickBestCandidate(messageInputCandidates, activeEl);
    if (pickedFromDataQa) {
      return pickedFromDataQa;
    }

    // 3. フォールバック: ARIA 属性（role="textbox" / aria-multiline="true"）から特定する
    const ariaSelectors = [
      '[contenteditable="true"][role="textbox"][aria-multiline="true"]',
      '[contenteditable="true"][role="textbox"]',
    ];
    for (const selector of ariaSelectors) {
      const ariaCandidates = Array.from(document.querySelectorAll(selector)).filter(
        (el) => isEditableVisible(el) && !isExcludedContext(el),
      );
      const picked = pickBestCandidate(ariaCandidates, activeEl);
      if (picked) {
        return picked;
      }
    }

    return null;
  }

  function normalizeText(value) {
    return (value || '')
      .replace(/\r\n/g, '\n')
      .replace(/\u00a0/g, ' ')
      .trim();
  }

  function moveCaretToEnd(container) {
    const selection = window.getSelection();
    if (!selection || !container) {
      return;
    }
    const lastElement = container.lastElementChild;
    const target =
      lastElement && lastElement.tagName !== 'BR' ? lastElement : container;
    const range = document.createRange();
    const lastChild = target.lastChild;
    if (lastChild && lastChild.nodeType === Node.TEXT_NODE) {
      range.setStart(lastChild, lastChild.textContent.length);
      range.collapse(true);
    } else {
      range.selectNodeContents(target);
      range.collapse(false);
    }
    selection.removeAllRanges();
    selection.addRange(range);
  }

  function findQuillInstance(editor) {
    let node = editor;
    for (let depth = 0; depth < 4 && node; depth += 1) {
      const candidate = node.__quill;
      if (
        candidate &&
        typeof candidate.setText === 'function' &&
        typeof candidate.setSelection === 'function'
      ) {
        return candidate;
      }
      node = node.parentElement;
    }
    return null;
  }

  function replaceEditorContent(editor, nextText) {
    editor.focus();

    // 1. Quill インスタンスが直接参照できる場合はネイティブ API で状態ごと上書きする
    const quill = findQuillInstance(editor);
    if (quill) {
      try {
        quill.setText(nextText, 'user');
        quill.setSelection(nextText.length, 0, 'user');
        if (normalizeText(editor.textContent) === normalizeText(nextText)) {
          return;
        }
      } catch {
        // 失敗した場合は標準 DOM API ベースの更新へフォールバックする
      }
    }

    // 2. 標準の Selection / Range API で既存テキストを全選択し、beforeinput を通知する
    const selection = window.getSelection();
    const selectAllRange = document.createRange();
    selectAllRange.selectNodeContents(editor);
    if (selection) {
      selection.removeAllRanges();
      selection.addRange(selectAllRange);
    }

    const beforeInputInit = {
      bubbles: true,
      cancelable: true,
      composed: true,
      inputType: 'insertReplacementText',
      data: nextText,
    };

    if (typeof StaticRange === 'function') {
      try {
        beforeInputInit.targetRanges = [
          new StaticRange({
            startContainer: selectAllRange.startContainer,
            startOffset: selectAllRange.startOffset,
            endContainer: selectAllRange.endContainer,
            endOffset: selectAllRange.endOffset,
          }),
        ];
      } catch {
        // StaticRange が生成できない境界の場合は省略して続行する
      }
    }

    const beforeInputEvent = new InputEvent('beforeinput', beforeInputInit);
    const defaultAllowed = editor.dispatchEvent(beforeInputEvent);
    if (!defaultAllowed && normalizeText(editor.innerText) === normalizeText(nextText)) {
      moveCaretToEnd(editor);
      return;
    }

    // 3. Range API で全子要素を削除し、エディタのブロック構造（<p>）に合わせて定型文を挿入する
    const fragment = document.createDocumentFragment();
    const lines = nextText.split('\n');
    let lastParagraph = null;

    for (const line of lines) {
      const p = document.createElement('p');
      if (line.length > 0) {
        p.appendChild(document.createTextNode(line));
      } else {
        p.appendChild(document.createElement('br'));
      }
      fragment.appendChild(p);
      lastParagraph = p;
    }

    const replaceRange = document.createRange();
    replaceRange.selectNodeContents(editor);
    replaceRange.deleteContents();
    replaceRange.insertNode(fragment);

    // キャレットを挿入テキスト末尾へ移動する
    moveCaretToEnd(lastParagraph || editor);

    // 4. 標準の InputEvent を発火し、エディタ（Quill / React 等）の内部状態を同期させる
    editor.dispatchEvent(
      new InputEvent('input', {
        bubbles: true,
        composed: true,
        inputType: 'insertReplacementText',
        data: nextText,
      }),
    );
  }

  const editor = findSlackMessageInput();
  if (!editor) {
    return;
  }

  replaceEditorContent(editor, text);
}
