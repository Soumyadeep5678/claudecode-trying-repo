// offscreen.js — WuxiaSpot Auto Reader TTS Engine
// This is the most critical file. It handles TTS playback and keeps
// the process alive when the phone screen is locked.

(function () {
  'use strict';

  var keepAlive = document.getElementById('keepAlive');
  var utteranceQueue = [];
  var isSpeaking = false;
  var currentRate = 1.0;
  var currentVoiceName = null;
  var watchdogTimer = null;

  // --- Keep-Alive Audio ---

  function startKeepAlive(title) {
    keepAlive.volume = 0.01; // Nearly silent but holds audio focus
    keepAlive.play().catch(function (err) {
      console.warn('Keep-alive play failed:', err);
    });

    // Media Session API for lock-screen controls
    if ('mediaSession' in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: title || 'WuxiaSpot Reader',
        artist: 'Reading aloud...',
        album: 'WuxiaSpot Novel'
      });

      navigator.mediaSession.setActionHandler('play', function () {
        resumeSpeaking();
      });

      navigator.mediaSession.setActionHandler('pause', function () {
        pauseSpeaking();
      });

      navigator.mediaSession.setActionHandler('nexttrack', function () {
        // Skip to next chapter
        stopSpeaking();
        try {
          chrome.runtime.sendMessage({ type: 'TTS_FINISHED' });
        } catch (e) {
          console.error('Failed to send TTS_FINISHED:', e);
        }
      });

      navigator.mediaSession.setActionHandler('previoustrack', function () {
        // Go to previous chapter
        stopSpeaking();
        try {
          chrome.runtime.sendMessage({ type: 'SKIP_PREV' });
        } catch (e) {
          console.error('Failed to send SKIP_PREV:', e);
        }
      });
    }
  }

  function stopKeepAlive() {
    keepAlive.pause();
    keepAlive.currentTime = 0;
  }

  // --- Text Chunking ---

  function splitIntoChunks(text, maxLength) {
    if (!maxLength) maxLength = 200;

    // Split on sentence boundaries
    var sentences = text.match(/[^.!?\n]+[.!?\n]+/g);
    if (!sentences) {
      sentences = [text];
    }

    var chunks = [];
    var current = '';

    for (var i = 0; i < sentences.length; i++) {
      var sentence = sentences[i].trim();
      if (sentence.length === 0) continue;

      if ((current + ' ' + sentence).length > maxLength && current.length > 0) {
        chunks.push(current.trim());
        current = '';
      }

      // Single sentence exceeds maxLength — split at comma/semicolon
      if (sentence.length > maxLength) {
        if (current.length > 0) {
          chunks.push(current.trim());
          current = '';
        }
        var subParts = sentence.match(/[^,;]+[,;]?/g) || [sentence];
        for (var j = 0; j < subParts.length; j++) {
          var part = subParts[j].trim();
          if (part.length === 0) continue;

          if ((current + ' ' + part).length > maxLength && current.length > 0) {
            chunks.push(current.trim());
            current = '';
          }

          // Still too long — split at nearest space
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
            current += (current.length > 0 ? ' ' : '') + part;
          }
        }
      } else {
        current += (current.length > 0 ? ' ' : '') + sentence;
      }
    }

    if (current.trim().length > 0) {
      chunks.push(current.trim());
    }

    return chunks;
  }

  // --- TTS Playback ---

  function speakText(text, rate, voiceName, title) {
    // Stop any current speech
    speechSynthesis.cancel();
    clearWatchdog();

    currentRate = rate || 1.0;
    currentVoiceName = voiceName || null;

    // Start keep-alive audio BEFORE TTS — critical for lock-screen survival
    startKeepAlive(title);

    var chunks = splitIntoChunks(text, 200);
    utteranceQueue = chunks;
    isSpeaking = true;

    speakNextChunk();
  }

  function speakNextChunk() {
    clearWatchdog();

    if (utteranceQueue.length === 0 || !isSpeaking) {
      // Done with all chunks — chapter finished
      isSpeaking = false;
      stopKeepAlive();
      try {
        chrome.runtime.sendMessage({ type: 'TTS_FINISHED' });
      } catch (e) {
        console.error('Failed to send TTS_FINISHED:', e);
      }
      return;
    }

    var text = utteranceQueue.shift();
    var utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = currentRate;
    utterance.lang = 'en-US';

    // Set voice if specified
    if (currentVoiceName) {
      var voices = speechSynthesis.getVoices();
      for (var i = 0; i < voices.length; i++) {
        if (voices[i].name === currentVoiceName) {
          utterance.voice = voices[i];
          break;
        }
      }
    }

    utterance.onend = function () {
      clearWatchdog();
      if (isSpeaking) {
        speakNextChunk();
      }
    };

    utterance.onerror = function (e) {
      console.error('TTS utterance error:', e.error);
      clearWatchdog();
      // Try next chunk anyway
      if (isSpeaking) {
        speakNextChunk();
      }
    };

    speechSynthesis.speak(utterance);

    // Watchdog timer: if utterance hasn't ended in 30 seconds,
    // force-cancel and move on (Android bug workaround)
    watchdogTimer = setTimeout(function () {
      console.warn('TTS watchdog triggered — forcing next chunk');
      speechSynthesis.cancel();
      if (isSpeaking) {
        speakNextChunk();
      }
    }, 30000);
  }

  function clearWatchdog() {
    if (watchdogTimer) {
      clearTimeout(watchdogTimer);
      watchdogTimer = null;
    }
  }

  function pauseSpeaking() {
    isSpeaking = false;
    clearWatchdog();
    speechSynthesis.pause();
    // Keep the keep-alive audio playing so the process stays alive
  }

  function resumeSpeaking() {
    isSpeaking = true;
    speechSynthesis.resume();
    // Restart watchdog
    watchdogTimer = setTimeout(function () {
      console.warn('TTS watchdog triggered after resume — forcing next chunk');
      speechSynthesis.cancel();
      if (isSpeaking) {
        speakNextChunk();
      }
    }, 30000);
  }

  function stopSpeaking() {
    isSpeaking = false;
    clearWatchdog();
    speechSynthesis.cancel();
    utteranceQueue = [];
    stopKeepAlive();
  }

  // --- Ensure voices are loaded ---

  if (speechSynthesis.onvoiceschanged !== undefined) {
    speechSynthesis.onvoiceschanged = function () {
      // Voices are now available
    };
  }
  // Trigger initial load
  speechSynthesis.getVoices();

  // --- Message Handling ---

  chrome.runtime.onMessage.addListener(function (msg) {
    if (msg.target !== 'offscreen') return;

    try {
      switch (msg.type) {
        case 'SPEAK':
          speakText(
            msg.payload.text,
            msg.payload.rate,
            msg.payload.voice,
            msg.payload.title
          );
          break;

        case 'STOP_SPEAK':
          stopSpeaking();
          break;

        case 'PAUSE_SPEAK':
          pauseSpeaking();
          break;

        case 'RESUME_SPEAK':
          resumeSpeaking();
          break;
      }
    } catch (e) {
      console.error('Offscreen message handler error:', e);
    }
  });
})();
