// content.js — WuxiaSpot Auto Reader Content Script
// Runs on every WuxiaSpot page at document_idle

(function () {
  'use strict';

  const CONTENT_SELECTORS = [
    '#chapter-content',
    '.chapter-content',
    '.reading-content',
    '.text-left',
    'article.content'
  ];

  const TITLE_SELECTORS = [
    'h1',
    '.chapter-title',
    '.entry-title',
    'h2',
    '.text-center h1'
  ];

  const NEXT_SELECTORS = [
    'a.next',
    'a[rel="next"]',
    '.btn-next',
    '.chapter-nav a:last-child'
  ];

  const PREV_SELECTORS = [
    'a.prev',
    'a[rel="prev"]',
    '.btn-prev',
    '.chapter-nav a:first-child'
  ];

  const JUNK_SELECTORS = [
    'script', 'style', '.ads', '.advertisement', 'ins', 'iframe',
    '[style*="display:none"]', '[style*="display: none"]',
    '.hidden', 'noscript', '.adsbygoogle', '.ad-container',
    '.banner', '.sponsor'
  ];

  function findContentContainer() {
    for (const selector of CONTENT_SELECTORS) {
      const el = document.querySelector(selector);
      if (el) return el;
    }

    // Fallback: find a div with substantial text content
    const divs = document.querySelectorAll('div');
    for (const div of divs) {
      const paragraphs = div.querySelectorAll('p');
      const textLength = div.textContent.trim().length;
      if (paragraphs.length > 3 && textLength > 500) {
        return div;
      }
    }

    return null;
  }

  function isChapterPage() {
    return findContentContainer() !== null;
  }

  function extractChapterText() {
    const contentEl = findContentContainer();
    if (!contentEl) return null;

    const clone = contentEl.cloneNode(true);

    // Remove junk elements
    clone.querySelectorAll(JUNK_SELECTORS.join(', ')).forEach(function (el) {
      el.remove();
    });

    // Try extracting from <p> tags first
    const paragraphs = clone.querySelectorAll('p');
    if (paragraphs.length > 0) {
      var texts = [];
      paragraphs.forEach(function (p) {
        var t = p.textContent.trim();
        if (t.length >= 5) {
          texts.push(t);
        }
      });
      if (texts.length > 0) {
        return texts.join('\n\n');
      }
    }

    // Fallback: raw textContent
    var raw = clone.textContent.trim();
    // Filter out very short lines
    var lines = raw.split('\n').map(function (l) { return l.trim(); }).filter(function (l) {
      return l.length >= 5;
    });
    return lines.join('\n\n');
  }

  function extractChapterTitle() {
    for (var i = 0; i < TITLE_SELECTORS.length; i++) {
      var el = document.querySelector(TITLE_SELECTORS[i]);
      if (el && el.textContent.trim().length > 0) {
        return el.textContent.trim();
      }
    }
    return document.title || 'Chapter';
  }

  function findNavURL(selectors, keyword) {
    // Try specific selectors first
    for (var i = 0; i < selectors.length; i++) {
      var el = document.querySelector(selectors[i]);
      if (el && el.href) {
        return el.href;
      }
    }

    // Try buttons/links containing the keyword text
    var allLinks = document.querySelectorAll('a');
    for (var j = 0; j < allLinks.length; j++) {
      var link = allLinks[j];
      var text = link.textContent.trim().toUpperCase();
      if (text.includes(keyword) && link.href) {
        // Verify same domain
        try {
          var linkURL = new URL(link.href);
          if (linkURL.hostname.includes('wuxiaspot.com')) {
            return link.href;
          }
        } catch (e) {
          // Skip invalid URLs
        }
      }
    }

    return null;
  }

  function getNextChapterURL() {
    return findNavURL(NEXT_SELECTORS, 'NEXT');
  }

  function getPrevChapterURL() {
    return findNavURL(PREV_SELECTORS, 'PREV');
  }

  function getChapterInfo() {
    var text = extractChapterText();
    var nextURL = getNextChapterURL();
    var prevURL = getPrevChapterURL();
    var title = extractChapterTitle();
    return {
      text: text,
      nextURL: nextURL,
      prevURL: prevURL,
      title: title,
      currentURL: window.location.href
    };
  }

  // On page load, if it's a chapter page, notify background
  if (isChapterPage()) {
    var info = getChapterInfo();
    if (info.text && info.text.length > 0) {
      try {
        chrome.runtime.sendMessage({
          type: 'CHAPTER_READY',
          payload: info
        });
      } catch (e) {
        console.warn('WuxiaSpot Reader: Failed to send CHAPTER_READY:', e);
      }
    } else {
      console.warn('WuxiaSpot Reader: Chapter page detected but no text extracted.');
    }
  }

  // Listen for messages from background
  chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
    try {
      if (msg.type === 'NAVIGATE_NEXT') {
        var nextURL = getNextChapterURL();
        if (nextURL) {
          window.location.href = nextURL;
          sendResponse({ success: true });
        } else {
          sendResponse({ success: false, error: 'No next chapter URL found' });
        }
        return false;
      }

      if (msg.type === 'NAVIGATE_PREV') {
        var prevURL = getPrevChapterURL();
        if (prevURL) {
          window.location.href = prevURL;
          sendResponse({ success: true });
        } else {
          sendResponse({ success: false, error: 'No previous chapter URL found' });
        }
        return false;
      }

      if (msg.type === 'GET_CHAPTER_INFO') {
        var chapterInfo = getChapterInfo();
        sendResponse(chapterInfo);
        return false;
      }
    } catch (e) {
      console.error('WuxiaSpot Reader: Message handler error:', e);
      sendResponse({ success: false, error: e.message });
    }
    return false;
  });
})();
