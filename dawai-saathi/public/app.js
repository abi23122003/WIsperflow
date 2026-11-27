(() => {
  'use strict';

  // ── Language data ────────────────────────────────────────────────────────────
  const LANGUAGES = {
    'ta-IN': {
      name: 'Tamil',
      greeting: 'வணக்கம். உங்கள் மருந்துச் சீட்டை சொல்லுங்கள் அல்லது புகைப்படம் அனுப்புங்கள்.',
      ready: 'சாத்தி கேட்கத் தயாராக இருக்கிறார்.',
      yes: ['ஆம்', 'ஆமாம்', 'சரி', 'yes', 'ஆமா'],
      no: ['இல்லை', 'வேண்டாம்', 'no'],
      repeat: 'மருந்து விவரங்களை மீண்டும் சொல்லுங்கள் அல்லது தெளிவான புகைப்படம் அனுப்புங்கள்.',
      confirmed: 'சரி என்று சொன்னதற்கு நன்றி. உங்கள் மருந்துத் திட்டத்தைச் சேமிக்கலாம்.',
      planSaved: 'திட்டம் சேமிக்கப்பட்டது.',
      askReady: 'இப்போது என்னிடம் ஒரு கேள்வி கேளுங்கள்.',
      stopWords: ['நிறுத்து', 'நிறுத்தவும்', 'நிறுத்தப்படட்டும்', 'nirutthu'],
    },
    'hi-IN': {
      name: 'Hindi',
      greeting: 'नमस्ते। अपनी दवा की पर्ची बताइए या उसकी तस्वीर भेजिए।',
      ready: 'साथी सुनने के लिए तैयार है।',
      yes: ['हाँ', 'हां', 'जी', 'ठीक', 'yes'],
      no: ['नहीं', 'no'],
      repeat: 'कृपया दवा की जानकारी फिर से बताइए या साफ़ तस्वीर भेजिए।',
      confirmed: 'धन्यवाद। अब आप अपनी दवा योजना सेव कर सकते हैं।',
      planSaved: 'योजना सहेजी गई।',
      askReady: 'अब आप मुझसे कोई भी सवाल पूछ सकते हैं।',
      stopWords: ['रुको', 'बस', 'रुकिए', 'bas'],
    },
    'en-IN': {
      name: 'English',
      greeting: 'Hello. Please tell me about your prescription or send a photo.',
      ready: 'Saathi is ready to listen.',
      yes: ['yes', 'yeah', 'correct', 'right', 'okay'],
      no: ['no', 'not correct'],
      repeat: 'Please repeat the medicine details or send a clearer photo.',
      confirmed: 'Thank you. You can now save your medicine plan.',
      planSaved: 'Plan saved.',
      askReady: 'You can ask me a question now.',
      stopWords: ['stop', 'bas', 'nirutthu', 'enough', 'done'],
    },
  };

  const SAMPLE_PLAN = [
    { medicine: 'Metformin 500 mg', purpose: null, dose: '1 tablet', timesOfDay: ['morning', 'night'], beforeOrAfterFood: 'before', durationDays: null, confidence: 0.95, needsReview: false },
    { medicine: 'Amlodipine 5 mg', purpose: null, dose: '1 tablet', timesOfDay: ['night'], beforeOrAfterFood: 'unspecified', durationDays: null, confidence: 0.91, needsReview: false },
    { medicine: 'Amoxicillin 500 mg', purpose: null, dose: '1 tablet', timesOfDay: ['morning', 'afternoon', 'night'], beforeOrAfterFood: 'after', durationDays: 5, confidence: 0.96, needsReview: false }
  ];
  const TIMES = { morning: 8, afternoon: 13, night: 20 };

  // ── Utilities ────────────────────────────────────────────────────────────────
  const $ = (selector) => document.querySelector(selector);
  const recognitionAvailable = 'SpeechRecognition' in window || 'webkitSpeechRecognition' in window;
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;

  let language = localStorage.getItem('dawai-language') || 'ta-IN';
  let recognition = null;
  let activeMode = 'parse';
  let pendingPlan = null;
  let plan = loadPlan();
  let doseLog = loadLog();
  let currentReminder = null;
  let reminderTimer = null;
  let voices = [];
  let voiceFallbackNotified = false;
  let voiceListSettled = false;

  // Ask-mode loop state
  let askLoopActive = false;
  let askSilenceTimer = null;
  const ASK_SILENCE_MS = 8000; // 8 seconds of silence stops the loop

  function loadPlan() { try { const v = JSON.parse(localStorage.getItem('dawai-plan')); return Array.isArray(v) ? v : null; } catch (_) { return null; } }
  function loadLog() { try { const v = JSON.parse(localStorage.getItem('dawai-log')); return Array.isArray(v) ? v : []; } catch (_) { return []; } }
  function esc(value) { return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  function setStatus(text, state = '') { const el = $('#voice-status'); el.textContent = text; el.className = `voice-status ${state}`; }
  function setMessage(text, speak = false) { $('#voice-message').textContent = text; if (speak) say(text); }

  // ── Speech synthesis ─────────────────────────────────────────────────────────
  function say(text, callback) {
    if (!('speechSynthesis' in window)) { if (callback) callback(); return; }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    const selectedVoice = findVoice(language);
    const englishVoice = language === 'en-IN' ? null : findVoice('en-IN');
    const useEnglish = !selectedVoice && language !== 'en-IN';
    utterance.lang = useEnglish ? 'en-IN' : language;
    const chosen = selectedVoice || englishVoice;
    if (chosen) utterance.voice = chosen;
    utterance.rate = 0.9;
    utterance.onstart = () => setStatus('Saathi is speaking…', 'speaking');
    utterance.onend = () => { setStatus(LANGUAGES[language].ready); if (callback) callback(); };
    utterance.onerror = () => { setStatus(LANGUAGES[language].ready); if (callback) callback(); };
    window.speechSynthesis.speak(utterance);
  }
  function findVoice(locale) {
    voices = window.speechSynthesis?.getVoices() || voices;
    const prefix = locale.split('-')[0].toLowerCase();
    return voices.find((v) => v.lang.toLowerCase() === locale.toLowerCase()) ||
           voices.find((v) => v.lang.toLowerCase().startsWith(`${prefix}-`)) || null;
  }
  function checkVoice() {
    if (!('speechSynthesis' in window)) return;
    voices = window.speechSynthesis.getVoices();
    if (!voiceListSettled && !voices.length) return;
    const banner = $('#voice-banner');
    const hasVoice = Boolean(findVoice(language));
    if (!hasVoice && language !== 'en-IN') {
      voiceFallbackNotified = true;
      banner.textContent = `⚠ ${LANGUAGES[language].name} voice is not available on this device. Saathi will speak in English.`;
      banner.hidden = false;
      return;
    }
    voiceFallbackNotified = false;
    banner.textContent = '';
    banner.hidden = true;
  }
  if ('speechSynthesis' in window) {
    window.speechSynthesis.onvoiceschanged = () => { voices = window.speechSynthesis.getVoices(); voiceListSettled = true; checkVoice(); };
    voices = window.speechSynthesis.getVoices();
    if (voices.length) voiceListSettled = true;
    setTimeout(() => { voiceListSettled = true; checkVoice(); }, 1200);
  }

  // ── Label helpers ────────────────────────────────────────────────────────────
  function foodLabel(food) { return food === 'before' ? 'Before food' : food === 'after' ? 'After food' : 'Food timing not specified'; }
  function timeLabel(time) { return ({ morning: 'Morning', afternoon: 'Afternoon', night: 'Night' })[time] || time; }
  function translatedTime(time) {
    const dict = { 'ta-IN': { morning: 'காலை', afternoon: 'மதியம்', night: 'இரவு' }, 'hi-IN': { morning: 'सुबह', afternoon: 'दोपहर', night: 'रात' }, 'en-IN': { morning: 'morning', afternoon: 'afternoon', night: 'night' } };
    return dict[language][time] || time;
  }
  function translatedFood(food) {
    const dict = { 'ta-IN': { before: 'உணவுக்கு முன்', after: 'உணவுக்குப் பின்', unspecified: 'உணவு நேரம் குறிப்பிடப்படவில்லை' }, 'hi-IN': { before: 'खाने से पहले', after: 'खाने के बाद', unspecified: 'खाने का समय नहीं बताया' }, 'en-IN': { before: 'before food', after: 'after food', unspecified: 'food timing not specified' } };
    return dict[language][food] || dict[language].unspecified;
  }
  function planSpeech(items) {
    const title = { 'ta-IN': 'உங்கள் மருந்துத் திட்டம்:', 'hi-IN': 'आपकी दवा योजना:', 'en-IN': 'Here is your medicine plan:' }[language];
    const rows = items.map((item) =>
      `${item.medicine}, ${item.dose}; ${item.timesOfDay.map(translatedTime).join(', ')}; ${translatedFood(item.beforeOrAfterFood)}${item.durationDays ? `, ${item.durationDays} days` : ''}${item.needsReview ? (language === 'ta-IN' ? ', தயவுசெய்து சரிபார்க்கவும்' : language === 'hi-IN' ? ', कृपया पुष्टि करें' : ', please confirm') : ''}.`
    ).join(' ');
    const ask = { 'ta-IN': 'இது சரியா? ஆம் அல்லது இல்லை என்று சொல்லுங்கள்.', 'hi-IN': 'क्या यह सही है? हाँ या नहीं कहें।', 'en-IN': 'Is this correct? Please say yes or no.' }[language];
    return `${title} ${rows} ${ask}`;
  }

  // ── Language chooser ─────────────────────────────────────────────────────────
  function chooseLanguage(next) {
    if (!LANGUAGES[next]) return;
    language = next; localStorage.setItem('dawai-language', language); voiceFallbackNotified = false;
    document.documentElement.lang = language;
    document.querySelectorAll('.language-button').forEach((button) => {
      const selected = button.dataset.language === language;
      button.classList.toggle('selected', selected);
      button.setAttribute('aria-pressed', String(selected));
    });
    if (recognition) recognition.lang = language;
    checkVoice();
  }
  document.querySelectorAll('.language-button').forEach((button) => button.addEventListener('click', () => chooseLanguage(button.dataset.language)));
  chooseLanguage(language);

  // ── Ask-mode loop helpers ────────────────────────────────────────────────────
  function stopAskLoop(reason) {
    askLoopActive = false;
    clearTimeout(askSilenceTimer);
    if (recognition) { try { recognition.stop(); } catch (_) {} }
    setStatus(LANGUAGES[language].ready);
    if (reason === 'stop-word') {
      const msg = language === 'ta-IN' ? 'சரி. நிறுத்துகிறேன்.' : language === 'hi-IN' ? 'ठीक है। रुक रहा हूँ।' : 'Okay, stopping.';
      setMessage(msg, true);
    }
  }

  function isStopCommand(text) {
    const normalized = text.toLowerCase().trim();
    const stopWords = [...(LANGUAGES[language].stopWords || []), 'stop', 'bas', 'nirutthu'];
    return stopWords.some((w) => normalized.includes(w.toLowerCase()));
  }

  function isReminderCommand(text) {
    const normalized = text.toLowerCase();
    return ['reminder', 'yaad dilao', 'याद दिलाओ', 'ninaivoottu', 'நினைவூட்டு', 'remind'].some((w) => normalized.includes(w));
  }

  function isMissedDoseCommand(text) {
    const normalized = text.toLowerCase();
    return ['missed dose', 'missed my dose', 'dose missed', 'chhoot gaya', 'छूट गया', 'maranthen', 'மறந்தேன்'].some((w) => normalized.includes(w));
  }

  // ── Core listening ───────────────────────────────────────────────────────────
  function startListening(mode = 'parse') {
    if (!recognitionAvailable) {
      const msg = 'Voice input needs Chrome with the Web Speech API. You can still upload a photo or use the sample.';
      setStatus(msg, 'error'); setMessage(msg, true); return;
    }
    activeMode = mode;
    if (recognition) { try { recognition.stop(); } catch (_) {} }
    recognition = new Recognition();
    recognition.lang = language;
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    setStatus(mode === 'confirm' ? 'Listening for yes or no…' : mode === 'ask' ? 'Listening for your question…' : 'Listening…', 'listening');
    $('#mic-button').classList.add('is-listening');
    let received = false;

    recognition.onresult = (event) => {
      received = true;
      clearTimeout(askSilenceTimer);
      const text = event.results[0][0].transcript.trim();
      setMessage(`You said: "${text}"`);
      handleSpeech(text, mode);
    };
    recognition.onerror = (event) => {
      clearTimeout(askSilenceTimer);
      const message = event.error === 'not-allowed' || event.error === 'service-not-allowed'
        ? 'Microphone permission was denied. Allow microphone access in Chrome and try again.'
        : event.error === 'no-speech'
          ? (askLoopActive ? null : 'I did not hear speech. Please try again a little closer to the microphone.')
          : 'The microphone could not start. Check Chrome microphone access and try again.';
      if (message) { setStatus(message, 'error'); setMessage(message, true); }
      if (askLoopActive && event.error === 'no-speech') {
        // Silence timer already handles stop after 8s; just stop the loop
        stopAskLoop('silence');
      }
      $('#mic-button').classList.remove('is-listening');
    };
    recognition.onend = () => {
      $('#mic-button').classList.remove('is-listening');
      if (!received && !$('#reminder-overlay').hidden) setStatus('I did not hear you. Tap the microphone and say yes.', 'error');
      else if (!received && !askLoopActive) setStatus(LANGUAGES[language].ready);
    };
    try { recognition.start(); } catch (_) { setStatus('The microphone is already listening. Please wait.', 'error'); }
  }

  // ── Speech routing ───────────────────────────────────────────────────────────
  function handleSpeech(text, mode) {
    // Global voice commands (work in any mode except reminder)
    if (mode !== 'reminder') {
      if (isReminderCommand(text)) { triggerReminder(nextDose()); return; }
      if (isMissedDoseCommand(text) && plan) { startAskLoop(); return; }
      if (mode !== 'ask' && isStopCommand(text)) { stopAskLoop('stop-word'); return; }
    }

    if (mode === 'reminder') { handleReminderSpeech(text); return; }
    if (mode === 'confirm') {
      const normalized = text.toLowerCase();
      const copy = LANGUAGES[language];
      if (copy.yes.some((word) => normalized.includes(word))) {
        // Auto-save the plan and transition to ask mode
        autoSavePlan();
      } else if (copy.no.some((word) => normalized.includes(word))) {
        pendingPlan = null;
        $('#plan-section').hidden = true;
        const msg = copy.repeat;
        setMessage(msg, true);
      } else {
        const msg = language === 'ta-IN' ? 'ஆம் அல்லது இல்லை என்று சொல்லுங்கள்.' : language === 'hi-IN' ? 'कृपया हाँ या नहीं कहें।' : 'Please say yes or no.';
        setMessage(msg, true);
      }
      return;
    }
    if (mode === 'ask') {
      if (isStopCommand(text)) { stopAskLoop('stop-word'); return; }
      answerQuestion(text);
      return;
    }
    parsePrescription({ transcript: text });
  }

  // ── Auto-save after voice confirmation ──────────────────────────────────────
  function autoSavePlan() {
    if (!pendingPlan?.length) return;
    plan = pendingPlan;
    localStorage.setItem('dawai-plan', JSON.stringify(plan));
    doseLog = [];
    localStorage.setItem('dawai-log', JSON.stringify(doseLog));
    renderSaved();
    scheduleReminder();
    $('#saved-section').hidden = false;
    $('#plan-summary').textContent = 'Your plan is saved on this device. Reminders are ready.';

    // Speak "Plan saved" then "You can ask me a question now", then auto-start ask loop
    const savedMsg = LANGUAGES[language].planSaved;
    const askMsg = LANGUAGES[language].askReady;
    say(savedMsg, () => {
      say(askMsg, () => {
        startAskLoop();
      });
    });
  }

  // ── Ask-mode auto-loop ────────────────────────────────────────────────────────
  function startAskLoop() {
    if (!plan) {
      const msg = 'Please add and save a prescription first.';
      setMessage(msg, true);
      return;
    }
    askLoopActive = true;
    // Start listening; silence timer kicks in to stop if no speech after 8s
    startListening('ask');
    clearTimeout(askSilenceTimer);
    askSilenceTimer = setTimeout(() => {
      if (askLoopActive) stopAskLoop('silence');
    }, ASK_SILENCE_MS);
  }

  // ── Prescription parsing ─────────────────────────────────────────────────────
  async function parsePrescription(input) {
    setStatus('Reading the prescription…', 'speaking');
    setMessage('Reading your prescription…');
    try {
      const response = await fetch('/api/parse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...input, language }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'The prescription could not be read.');
      if (!Array.isArray(data.plan) || !data.plan.length) throw new Error('No medicines were found. Try a clearer photo or describe the prescription by voice.');
      showPlan(data.plan, true);
    } catch (error) {
      const msg = error.message || 'I could not read that prescription. Please try again.';
      setStatus(msg, 'error'); setMessage(msg, true);
    }
  }

  function showPlan(items, requestConfirmation) {
    pendingPlan = items;
    $('#plan-section').hidden = false;
    $('#saved-section').hidden = true;
    $('#plan-summary').textContent = items.some((item) => item.needsReview)
      ? 'Some details need your doctor\'s or pharmacist\'s confirmation.'
      : 'Please listen and check that every detail is right.';
    $('#plan-list').innerHTML = items.map((item) =>
      `<article class="medicine-card"><div class="medicine-head"><div><h3>${esc(item.medicine)}</h3>${item.purpose ? `<p class="purpose">${esc(item.purpose)}</p>` : ''}</div>${item.needsReview ? '<span class="review-badge">Please confirm</span>' : ''}</div><p class="dose-line">${esc(item.dose)}</p><div class="tag-row">${item.timesOfDay.map((time) => `<span class="time-tag">${esc(timeLabel(time))}</span>`).join('')}<span class="food-tag">${esc(foodLabel(item.beforeOrAfterFood))}</span></div>${item.durationDays ? `<p class="duration">For ${item.durationDays} days</p>` : ''}</article>`
    ).join('');
    const spoken = planSpeech(items);
    setMessage(spoken);
    say(spoken, () => { if (requestConfirmation) startListening('confirm'); });
  }

  // ── Q&A ──────────────────────────────────────────────────────────────────────
  async function answerQuestion(question) {
    if (!plan) { const msg = 'Please add and save a prescription first.'; setMessage(msg, true); return; }
    clearTimeout(askSilenceTimer);
    setStatus('Thinking about your plan…', 'speaking');
    try {
      const response = await fetch('/api/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question, plan, language }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'I could not answer just now.');
      showAnswer(data.answer);
    } catch (error) {
      const msg = error.message || 'I could not answer just now. Ask your doctor or pharmacist.';
      showAnswer(msg);
    }
  }

  function showAnswer(answer) {
    $('#answer-card').hidden = false;
    $('#answer-text').textContent = answer;
    setMessage(answer);
    // After speaking the answer, auto-listen again if ask loop is active
    say(answer, () => {
      if (askLoopActive) {
        startListening('ask');
        clearTimeout(askSilenceTimer);
        askSilenceTimer = setTimeout(() => {
          if (askLoopActive) stopAskLoop('silence');
        }, ASK_SILENCE_MS);
      }
    });
  }

  // ── UI event handlers ────────────────────────────────────────────────────────
  $('#mic-button').addEventListener('click', () => {
    if (!$('#reminder-overlay').hidden) { startListening('reminder'); return; }
    if (askLoopActive) { stopAskLoop('stop-word'); return; }
    startListening('parse');
  });

  $('#prescription-file').addEventListener('change', async (event) => {
    const file = event.target.files[0]; event.target.value = '';
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) { setMessage('Choose a JPEG, PNG, or WebP image.', true); return; }
    if (file.size >= 4 * 1024 * 1024) { setMessage('The photo must be smaller than 4 MB.', true); return; }
    const reader = new FileReader();
    reader.onload = () => parsePrescription({ image: reader.result });
    reader.onerror = () => setMessage('I could not open that photo. Please try another.', true);
    reader.readAsDataURL(file);
  });

  $('#sample-button').addEventListener('click', () => showPlan(SAMPLE_PLAN.map((item) => ({ ...item, timesOfDay: [...item.timesOfDay] })), true));
  $('#edit-plan-button').addEventListener('click', () => { if (pendingPlan) showPlan(pendingPlan, true); });

  $('#save-plan-button').addEventListener('click', () => {
    if (!pendingPlan?.length) return;
    plan = pendingPlan;
    localStorage.setItem('dawai-plan', JSON.stringify(plan));
    doseLog = [];
    localStorage.setItem('dawai-log', JSON.stringify(doseLog));
    renderSaved();
    scheduleReminder();
    $('#saved-section').hidden = false;
    $('#plan-summary').textContent = 'Your plan is saved on this device. Reminders are ready.';
    setMessage('Your plan is saved. I will remind you when it is time for each dose.');
    say('Your plan is saved. I will remind you when it is time for each dose.');
  });

  $('#ask-button').addEventListener('click', () => startAskLoop());

  // ── Reminders ────────────────────────────────────────────────────────────────
  function nextDose() {
    if (!plan?.length) return null;
    const now = new Date(); let best = null;
    plan.forEach((item, itemIndex) => (item.timesOfDay || []).forEach((time) => {
      const hour = TIMES[time]; if (hour === undefined) return;
      const date = new Date(now); date.setHours(hour, 0, 0, 0);
      if (date <= now) date.setDate(date.getDate() + 1);
      const key = `${date.toLocaleDateString('en-CA')}|${itemIndex}|${time}`;
      if (doseLog.some((entry) => entry.key === key)) { date.setDate(date.getDate() + 1); }
      if (!best || date < best.date) best = { item, itemIndex, time, date, key };
    }));
    return best;
  }

  function scheduleReminder() {
    clearTimeout(reminderTimer); if (!plan?.length) return;
    const next = nextDose(); if (!next) return;
    const delay = Math.max(1000, Math.min(next.date.getTime() - Date.now(), 2147483000));
    $('#next-reminder').textContent = `Next reminder: ${next.item.medicine} — ${timeLabel(next.time)} (${next.date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })})`;
    reminderTimer = setTimeout(() => { triggerReminder(next); }, delay);
  }

  function triggerReminder(dose = nextDose()) {
    if (!dose) return;
    // Stop any ask loop before showing reminder
    if (askLoopActive) stopAskLoop('silence');
    currentReminder = dose;
    $('#reminder-title').textContent = `Time for your ${dose.item.medicine}`;
    $('#reminder-detail').textContent = `${dose.item.dose} · ${translatedFood(dose.item.beforeOrAfterFood)} · ${translatedTime(dose.time)}`;
    $('#reminder-overlay').hidden = false;
    const spoken = language === 'ta-IN'
      ? `${dose.item.medicine}. ${dose.item.dose}. ${translatedFood(dose.item.beforeOrAfterFood)}.`
      : language === 'hi-IN'
        ? `${dose.item.medicine}. ${dose.item.dose}. ${translatedFood(dose.item.beforeOrAfterFood)}।`
        : `Time for your ${dose.item.medicine}, ${dose.item.dose}, ${translatedFood(dose.item.beforeOrAfterFood)}.`;
    $('#reminder-status').textContent = 'Say "yes" when you\'ve taken it.';
    say(spoken);
    setTimeout(() => { if (!$('#reminder-overlay').hidden) startListening('reminder'); }, 700);
  }

  function logDose(status) {
    if (!currentReminder) return;
    doseLog.push({ key: currentReminder.key, medicine: currentReminder.item.medicine, time: currentReminder.time, status, at: new Date().toISOString() });
    localStorage.setItem('dawai-log', JSON.stringify(doseLog));
    $('#reminder-overlay').hidden = true;
    currentReminder = null;
    renderSaved();
    scheduleReminder();
    const msg = status === 'taken'
      ? (language === 'ta-IN' ? 'நன்று. எடுத்ததாக பதிவு செய்தேன்.' : language === 'hi-IN' ? 'अच्छा। मैंने इसे लिया हुआ दर्ज किया।' : 'Well done. I recorded that dose as taken.')
      : (language === 'ta-IN' ? 'சரி. இந்த மருந்தை இன்னும் எடுக்கவில்லை என்று பதிவு செய்தேன்.' : language === 'hi-IN' ? 'ठीक है। मैंने इसे अभी तक नहीं लिया हुआ दर्ज किया।' : 'Okay. I recorded that you have not taken this dose yet.');
    setMessage(msg); say(msg);
  }

  function renderSaved() {
    $('#dose-log').innerHTML = doseLog.slice(-12).reverse().map((entry) =>
      `<div class="log-row"><span>${esc(entry.medicine)} · ${esc(timeLabel(entry.time))}</span><span class="log-${entry.status}">${entry.status === 'taken' ? 'Taken' : 'Not taken'}</span></div>`
    ).join('') || '<p class="small-copy">Confirmed and missed doses will appear here.</p>';
    const taken = doseLog.filter((entry) => entry.status === 'taken').length;
    $('#adherence-value').textContent = `${doseLog.length ? Math.round(taken / doseLog.length * 100) : 100}%`;
    if (plan) $('#saved-section').hidden = false;
  }

  function handleReminderSpeech(text) {
    const normalized = text.toLowerCase();
    if (LANGUAGES[language].yes.some((word) => normalized.includes(word))) logDose('taken');
    else if (LANGUAGES[language].no.some((word) => normalized.includes(word))) logDose('missed');
    else { $('#reminder-status').textContent = 'Please say yes, or tap one of the buttons.'; }
  }

  $('#taken-button').addEventListener('click', () => logDose('taken'));
  $('#missed-button').addEventListener('click', () => logDose('missed'));
  $('#demo-reminder-button').addEventListener('click', () => triggerReminder(nextDose()));

  // ── Bootstrap ────────────────────────────────────────────────────────────────
  if (!recognitionAvailable) {
    setStatus('Voice input is not supported here. Open this app in Chrome.', 'error');
    $('#mic-button').title = 'Voice input needs Chrome';
  }
  if (plan) { renderSaved(); scheduleReminder(); }
  const greeting = LANGUAGES[language].greeting;
  setTimeout(() => { $('#voice-message').textContent = greeting; say(greeting); }, 350);
})();
