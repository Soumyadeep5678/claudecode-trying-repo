// background.js — WuxiaSpot Auto Reader Background Service Worker

let state = {
  isReading: false,
  isPaused: false,
  currentChapter: null, // { text, nextURL, prevURL, title, currentURL }
  autoNext: true,
  voiceSpeed: 1.0,
  voiceName: null,
  tabId: null,
  useOffscreen: true // false = fallback to chrome.tts
};

// TTS fallback state
let ttsFallbackQueue = [];
let ttsFallbackIndex = 0;
let ttsFallbackActive = false;

// --- Initialization ---

chrome.runtime.onInstalled.addListener(function () {
  loadSettings();
});

chrome.runtime.onStartup.addListener(function () {
  loadSettings();
});

function loadSettings() {
  chrome.storage.local.get(
    ['voiceSpeed', 'autoNext', 'voiceName', 'lastChapterURL'],
    function (data) {
      if (data.voiceSpeed !== undefined) state.voiceSpeed = data.voiceSpeed;
      if (data.autoNext !== undefined) state.autoNext = data.autoNext;
      if (data.voiceName !== undefined) state.voiceName = data.voiceName;
    }
  );
}

// --- Tab lifecycle ---

chrome.tabs.onRemoved.addListener(function (tabId) {
  if (tabId === state.tabId) {
    stopEverything();
  }
});

function stopEverything() {
  state.isReading = false;
  state.isPaused = false;
  state.currentChapter = null;
  state.tabId = null;
  stopTTS();
  broadcastState();
}

// --- Offscreen Document Management ---

async function ensureOffscreenDocument() {
  var existingContexts = await chrome.runtime.getContexts({
    contextTypes: ['OFFSCREEN_DOCUMENT']
  });
  if (existingContexts.length > 0) return;

  await chrome.offscreen.createDocument({
    url: 'offscreen.html',
    reasons: ['AUDIO_PLAYBACK'],
    justification: 'TTS audio playback that persists during screen lock'
  });
}

// --- TTS Control ---

async function startReading(text) {
  if (!text || text.length === 0) return;

  try {
    await ensureOffscreenDocument();
    state.useOffscreen = true;

    chrome.runtime.sendMessage({
      type: 'SPEAK',
      target: 'offscreen',
      payload: {
        text: text,
        rate: state.voiceSpeed,
        voice: state.voiceName,
        title: state.currentChapter ? state.currentChapter.title : 'Chapter'
      }
    });
  } catch (e) {
    console.warn('Offscreen document unavailable, falling back to chrome.tts:', e);
    state.useOffscreen = false;
    startReadingWithChromeTTS(text, state.voiceSpeed);
  }
}

function stopTTS() {
  if (state.useOffscreen) {
    try {
      chrome.runtime.sendMessage({
        type: 'STOP_SPEAK',
        target: 'offscreen'
      });
    } catch (e) {
      // Offscreen doc may already be gone
    }
  } else {
    stopChromeTTS();
  }
}

function pauseTTS() {
  if (state.useOffscreen) {
    try {
      chrome.runtime.sendMessage({
        type: 'PAUSE_SPEAK',
        target: 'offscreen'
      });
    } catch (e) {
      // ignore
    }
  } else {
    try { chrome.tts.pause(); } catch (e) { /* ignore */ }
  }
}

function resumeTTS() {
  if (state.useOffscreen) {
    try {
      chrome.runtime.sendMessage({
        type: 'RESUME_SPEAK',
        target: 'offscreen'
      });
    } catch (e) {
      // ignore
    }
  } else {
    try { chrome.tts.resume(); } catch (e) { /* ignore */ }
  }
}

// --- chrome.tts Fallback ---

function splitIntoChunks(text, maxLength) {
  if (!maxLength) maxLength = 200;
  // Split on sentence boundaries
  var sentences = text.match(/[^.!?\n]+[.!?\n]+/g);
  if (!sentences) sentences = [text];

  var chunks = [];
  var current = '';

  for (var i = 0; i < sentences.length; i++) {
    var sentence = sentences[i];
    if ((current + sentence).length > maxLength && current.length > 0) {
      chunks.push(current.trim());
      current = '';
    }
    // If a single sentence is too long, split at commas/semicolons
    if (sentence.length > maxLength) {
      var subParts = sentence.match(/[^,;]+[,;]?/g) || [sentence];
      for (var j = 0; j < subParts.length; j++) {
        var part = subParts[j];
        if ((current + part).length > maxLength && current.length > 0) {
          chunks.push(current.trim());
          current = '';
        }
        // If still too long, split at nearest space
        if (part.length > maxLength) {
          var words = part.split(' ');
          for (var k = 0; k < words.length; k++) {
            if ((current + ' ' + words[k]).length > maxLength && current.length > 0) {
              chunks.push(current.trim());
              current = '';
            }
            current += (current.length > 0 ? ' ' : '') + words[k];
          }
        } else {
          current += part;
        }
      }
    } else {
      current += sentence;
    }
  }
  if (current.trim().length > 0) {
    chunks.push(current.trim());
  }
  return chunks;
}

function startReadingWithChromeTTS(text, rate) {
  var chunks = splitIntoChunks(text, 200);
  ttsFallbackQueue = chunks;
  ttsFallbackIndex = 0;
  ttsFallbackActive = true;
  speakNextChromeTTS(rate);
}

function speakNextChromeTTS(rate) {
  if (!ttsFallbackActive || ttsFallbackIndex >= ttsFallbackQueue.length) {
    ttsFallbackActive = false;
    onChapterFinished();
    return;
  }

  var chunk = ttsFallbackQueue[ttsFallbackIndex];
  ttsFallbackIndex++;

  try {
    chrome.tts.speak(chunk, {
      rate: rate || 1.0,
      lang: 'en-US',
      onEvent: function (event) {
        if (event.type === 'end') {
          speakNextChromeTTS(rate);
        }
        if (event.type === 'error') {
          console.error('chrome.tts error:', event.errorMessage);
          speakNextChromeTTS(rate);
        }
      }
    });
  } catch (e) {
    console.error('chrome.tts.speak failed:', e);
    speakNextChromeTTS(rate);
  }
}

function stopChromeTTS() {
  ttsFallbackActive = false;
  ttsFallbackQueue = [];
  ttsFallbackIndex = 0;
  try { chrome.tts.stop(); } catch (e) { /* ignore */ }
}

// --- Chapter Navigation ---

async function onChapterFinished() {
  if (!state.autoNext || !state.currentChapter || !state.currentChapter.nextURL) {
    state.isReading = false;
    state.isPaused = false;
    broadcastState();
    return;
  }

  // Navigate to next chapter
  if (state.tabId) {
    try {
      await chrome.tabs.update(state.tabId, { url: state.currentChapter.nextURL });
      // Content script on the new page will fire CHAPTER_READY.
      // Since state.isReading is true, it will auto-start reading.
    } catch (e) {
      console.error('Failed to navigate to next chapter:', e);
      state.isReading = false;
      state.isPaused = false;
      state.tabId = null;
      broadcastState();
    }
  } else {
    state.isReading = false;
    state.isPaused = false;
    broadcastState();
  }
}

// --- State Broadcasting ---

function broadcastState() {
  var update = {
    type: 'STATE_UPDATE',
    state: {
      isReading: state.isReading,
      isPaused: state.isPaused,
      autoNext: state.autoNext,
      voiceSpeed: state.voiceSpeed,
      voiceName: state.voiceName,
      chapterTitle: state.currentChapter ? state.currentChapter.title : null,
      hasNext: !!(state.currentChapter && state.currentChapter.nextURL),
      hasPrev: !!(state.currentChapter && state.currentChapter.prevURL),
      currentURL: state.currentChapter ? state.currentChapter.currentURL : null
    }
  };

  try {
    chrome.runtime.sendMessage(update);
  } catch (e) {
    // Popup may not be open
  }
}

// --- Message Handling ---

chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
  try {
    switch (msg.type) {
      case 'CHAPTER_READY':
        state.currentChapter = msg.payload;
        if (sender.tab) {
          state.tabId = sender.tab.id;
        }
        // Save last chapter URL
        if (msg.payload.currentURL) {
          chrome.storage.local.set({ lastChapterURL: msg.payload.currentURL });
        }
        // Auto-start if reading
        if (state.isReading && !state.isPaused) {
          startReading(msg.payload.text);
        }
        broadcastState();
        break;

      case 'START_READING':
        state.isReading = true;
        state.isPaused = false;
        if (state.currentChapter && state.currentChapter.text) {
          startReading(state.currentChapter.text);
        }
        broadcastState();
        break;

      case 'STOP_READING':
        state.isReading = false;
        state.isPaused = false;
        stopTTS();
        broadcastState();
        break;

      case 'PAUSE_READING':
        state.isPaused = true;
        pauseTTS();
        broadcastState();
        break;

      case 'RESUME_READING':
        state.isPaused = false;
        resumeTTS();
        broadcastState();
        break;

      case 'SKIP_NEXT':
        stopTTS();
        onChapterFinished();
        break;

      case 'SKIP_PREV':
        stopTTS();
        if (state.currentChapter && state.currentChapter.prevURL && state.tabId) {
          state.isReading = true;
          state.isPaused = false;
          chrome.tabs.update(state.tabId, { url: state.currentChapter.prevURL }).catch(
            function (e) {
              console.error('Failed to navigate to prev chapter:', e);
              state.isReading = false;
              broadcastState();
            }
          );
        }
        break;

      case 'TTS_FINISHED':
        onChapterFinished();
        break;

      case 'SET_SPEED':
        state.voiceSpeed = msg.value;
        chrome.storage.local.set({ voiceSpeed: msg.value });
        broadcastState();
        break;

      case 'SET_AUTO_NEXT':
        state.autoNext = msg.value;
        chrome.storage.local.set({ autoNext: msg.value });
        broadcastState();
        break;

      case 'SET_VOICE':
        state.voiceName = msg.value;
        chrome.storage.local.set({ voiceName: msg.value });
        broadcastState();
        break;

      case 'GET_STATE':
        sendResponse({
          isReading: state.isReading,
          isPaused: state.isPaused,
          autoNext: state.autoNext,
          voiceSpeed: state.voiceSpeed,
          voiceName: state.voiceName,
          chapterTitle: state.currentChapter ? state.currentChapter.title : null,
          hasNext: !!(state.currentChapter && state.currentChapter.nextURL),
          hasPrev: !!(state.currentChapter && state.currentChapter.prevURL),
          currentURL: state.currentChapter ? state.currentChapter.currentURL : null
        });
        return true; // async response

      default:
        break;
    }
  } catch (e) {
    console.error('Background message handler error:', e);
  }
  return false;
});
