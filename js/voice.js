/* Aurum voice — one-shot dictation for the chat box and walk builder.
   Calls use Gemini Live (js/live.js); this file only fills text inputs. */
(function () {
  'use strict';

  const SR = window.SpeechRecognition || window.webkitSpeechRecognition || null;
  let recog = null;
  let dictTarget = null;
  let dictBtn = null;

  function ensureRecog() {
    if (!SR || recog) return recog;
    recog = new SR();
    recog.continuous = false;
    recog.interimResults = false;
    recog.lang = (window.AurumStore?.lang || 'en') + (window.AurumStore?.lang === 'zh' ? '-CN' : '');
    recog.onresult = (e) => {
      let finalText = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) finalText += e.results[i][0].transcript;
      }
      if (finalText.trim() && dictTarget) {
        dictTarget.value = (dictTarget.value ? dictTarget.value + ' ' : '') + finalText.trim();
        dictTarget.dispatchEvent(new Event('input', { bubbles: true }));
      }
    };
    recog.onend = () => {
      if (dictBtn) dictBtn.classList.remove('on');
      dictBtn = null; dictTarget = null;
    };
    recog.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        document.body.classList.remove('has-dict');
      }
    };
    return recog;
  }

  function setLang(code) {
    if (recog) recog.lang = code + (code === 'zh' ? '-CN' : '');
  }

  // One-shot dictation for chat boxes / walk builder (non-call)
  function dictateTo(inputEl, btnEl) {
    if (!SR) return;
    ensureRecog();
    if (btnEl && btnEl.classList.contains('on')) {
      try { recog.stop(); } catch (e) {}
      btnEl.classList.remove('on');
      return;
    }
    dictTarget = inputEl;
    dictBtn = btnEl;
    try { recog.start(); btnEl && btnEl.classList.add('on'); } catch (e) {}
    setTimeout(() => { btnEl && btnEl.classList.remove('on'); }, 20000);
  }

  // Live calls own the mic; these remain for callers that stop dictation or
  // speech when a call starts or ends (the old TTS path is gone).
  function stopListening() {
    if (!recog) return;
    try { recog.stop(); } catch (e) {}
    if (dictBtn) dictBtn.classList.remove('on');
    dictBtn = null; dictTarget = null;
  }
  function stopSpeaking() {}

  if (SR) document.body.classList.add('has-dict');

  window.AurumVoice = {
    setLang,
    dictateTo,
    stopListening,
    stopSpeaking
  };
})();
