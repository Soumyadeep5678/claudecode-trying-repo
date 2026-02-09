// popup.js — WuxiaSpot Auto Reader Popup UI

(function () {
  'use strict';

  var playBtn = document.getElementById('playBtn');
  var stopBtn = document.getElementById('stopBtn');
  var prevBtn = document.getElementById('prevBtn');
  var nextBtn = document.getElementById('nextBtn');
  var speedSlider = document.getElementById('speed');
  var speedVal = document.getElementById('speedVal');
  var autoNextCheckbox = document.getElementById('autoNext');
  var voiceSelect = document.getElementById('voiceSelect');
  var statusEl = document.getElementById('status');
  var chapterTitleEl = document.getElementById('chapterTitle');

  var currentState = {
    isReading: false,
    isPaused: false,
    hasNext: false,
    hasPrev: false
  };

  // --- UI Updates ---

  function updateUI(st) {
    if (!st) return;
    currentState = st;

    // Chapter title
    chapterTitleEl.textContent = st.chapterTitle || 'No chapter loaded';

    // Status
    if (st.isReading && !st.isPaused) {
      statusEl.textContent = 'Reading...';
      statusEl.className = 'status';
    } else if (st.isReading && st.isPaused) {
      statusEl.textContent = 'Paused';
      statusEl.className = 'status paused';
    } else if (st.chapterTitle) {
      statusEl.textContent = 'Stopped';
      statusEl.className = 'status stopped';
    } else {
      statusEl.textContent = 'Waiting for chapter...';
      statusEl.className = 'status waiting';
    }

    // Play/Pause button
    if (st.isReading && !st.isPaused) {
      playBtn.innerHTML = '&#9208;'; // Pause icon
      playBtn.title = 'Pause';
    } else {
      playBtn.innerHTML = '&#9654;'; // Play icon
      playBtn.title = 'Play';
    }

    // Nav buttons
    prevBtn.disabled = !st.hasPrev;
    nextBtn.disabled = !st.hasNext;

    // Settings
    if (st.voiceSpeed !== undefined) {
      speedSlider.value = st.voiceSpeed;
      speedVal.textContent = st.voiceSpeed.toFixed(1) + 'x';
    }

    if (st.autoNext !== undefined) {
      autoNextCheckbox.checked = st.autoNext;
    }

    if (st.voiceName) {
      voiceSelect.value = st.voiceName;
    }
  }

  // --- Load State on Popup Open ---

  chrome.runtime.sendMessage({ type: 'GET_STATE' }, function (response) {
    if (chrome.runtime.lastError) {
      console.warn('Failed to get state:', chrome.runtime.lastError);
      return;
    }
    if (response) {
      updateUI(response);
    }
  });

  // Also load saved settings from storage
  chrome.storage.local.get(['voiceSpeed', 'autoNext', 'voiceName'], function (data) {
    if (data.voiceSpeed !== undefined) {
      speedSlider.value = data.voiceSpeed;
      speedVal.textContent = parseFloat(data.voiceSpeed).toFixed(1) + 'x';
    }
    if (data.autoNext !== undefined) {
      autoNextCheckbox.checked = data.autoNext;
    }
    if (data.voiceName) {
      voiceSelect.value = data.voiceName;
    }
  });

  // --- Populate Voice List ---

  function populateVoices() {
    var voices = speechSynthesis.getVoices();
    // Keep existing default option
    while (voiceSelect.options.length > 1) {
      voiceSelect.remove(1);
    }

    // Filter to English voices primarily
    var englishVoices = [];
    var otherVoices = [];
    for (var i = 0; i < voices.length; i++) {
      if (voices[i].lang.startsWith('en')) {
        englishVoices.push(voices[i]);
      } else {
        otherVoices.push(voices[i]);
      }
    }

    var allVoices = englishVoices.concat(otherVoices);
    for (var j = 0; j < allVoices.length; j++) {
      var opt = document.createElement('option');
      opt.value = allVoices[j].name;
      opt.textContent = allVoices[j].name + ' (' + allVoices[j].lang + ')';
      voiceSelect.appendChild(opt);
    }

    // Restore saved voice
    chrome.storage.local.get(['voiceName'], function (data) {
      if (data.voiceName) {
        voiceSelect.value = data.voiceName;
      }
    });
  }

  // Voices may load asynchronously
  if (speechSynthesis.onvoiceschanged !== undefined) {
    speechSynthesis.onvoiceschanged = populateVoices;
  }
  populateVoices();

  // --- Button Handlers ---

  playBtn.addEventListener('click', function () {
    if (currentState.isReading && !currentState.isPaused) {
      // Currently reading → pause
      chrome.runtime.sendMessage({ type: 'PAUSE_READING' });
    } else if (currentState.isReading && currentState.isPaused) {
      // Currently paused → resume
      chrome.runtime.sendMessage({ type: 'RESUME_READING' });
    } else {
      // Stopped → start
      chrome.runtime.sendMessage({ type: 'START_READING' });
    }
  });

  stopBtn.addEventListener('click', function () {
    chrome.runtime.sendMessage({ type: 'STOP_READING' });
  });

  prevBtn.addEventListener('click', function () {
    chrome.runtime.sendMessage({ type: 'SKIP_PREV' });
  });

  nextBtn.addEventListener('click', function () {
    chrome.runtime.sendMessage({ type: 'SKIP_NEXT' });
  });

  // --- Settings Handlers ---

  speedSlider.addEventListener('input', function () {
    var speed = parseFloat(speedSlider.value);
    speedVal.textContent = speed.toFixed(1) + 'x';
    chrome.runtime.sendMessage({ type: 'SET_SPEED', value: speed });
    chrome.storage.local.set({ voiceSpeed: speed });
  });

  autoNextCheckbox.addEventListener('change', function () {
    var checked = autoNextCheckbox.checked;
    chrome.runtime.sendMessage({ type: 'SET_AUTO_NEXT', value: checked });
    chrome.storage.local.set({ autoNext: checked });
  });

  voiceSelect.addEventListener('change', function () {
    var voice = voiceSelect.value || null;
    chrome.runtime.sendMessage({ type: 'SET_VOICE', value: voice });
    chrome.storage.local.set({ voiceName: voice });
  });

  // --- Listen for State Updates ---

  chrome.runtime.onMessage.addListener(function (msg) {
    if (msg.type === 'STATE_UPDATE' && msg.state) {
      updateUI(msg.state);
    }
  });
})();
