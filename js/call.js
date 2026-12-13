/* Aurum phone call ? minimal pill UI (avatar + photo/mic/end), hands-free conversation.
   Hands-free loop (like Gemini Live): Aurum speaks -> mic opens automatically ->
   visitor speaks -> Aurum answers -> mic opens again. No button between turns.
   Barge-in: visitor speech while Aurum talks stops playback.
   No transcript text on screen; greetings never assume the visitor's location. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const D = window.AURUM_DATA;
  const byId = window.AurumMap.byId;

  const GREET = {
    en: "Hello, Aurum here. What would you like to know?",
    de: "Hallo, hier ist Aurum. Was m?chten Sie wissen?",
    fr: "Bonjour, ici Aurum. Que souhaitez-vous savoir ?",
    es: "Hola, soy Aurum. ?Qu? le gustar?a saber?",
    it: "Buongiorno, sono Aurum. Che cosa desidera sapere?",
    nl: "Hallo, met Aurum. Wat wilt u weten?",
    pl: "Dzie? dobry, tu Aurum. W czym mog? pom?c?",
    zh: "????????????????",
    ja: "???????????????????????",
    ko: "?????, ?????. ??? ???????"
  };

  let callActive = false;
  let callStop = null;
  let callTimer = null, callStart = 0;
  let ringTO = null, ringT = null, actx = null;
  let heard = '', partial = '', silT = null, turnSent = false, talkBusy = false;
  let demoRun = 0;

  function lang() { return window.AurumStore?.lang || 'en'; }
  function tState(st) { const b = $('callBar'); if (b) b.dataset.state = st; }
  function vib(p) { try { navigator.vibrate && navigator.vibrate(p); } catch (e) {} }

  document.addEventListener('pointerdown', () => {
    try {
      if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
      if (actx.state === 'suspended') actx.resume();
    } catch (e) {}
  }, { capture: true });

  function tone(on, gap, reps, f1, f2, vol) {
    if (!actx) return;
    const t = actx.currentTime, g = actx.createGain();
    g.gain.value = 0; g.connect(actx.destination);
    for (let r = 0; r < reps; r++) { const o = t + r * (on + gap); g.gain.setValueAtTime(vol, o); g.gain.setValueAtTime(0, o + on); }
    for (const f of [f1, f2]) {
      const os = actx.createOscillator(); os.frequency.value = f; os.connect(g);
      os.start(t); os.stop(t + reps * (on + gap) + 0.05);
    }
  }
  function startRing() {
    stopRing();
    const r = () => { tone(0.4, 0.2, 2, 400, 450, 0.16); vib([400, 200, 400]); };
    r(); ringT = setInterval(r, 3000);
  }
  function stopRing() { clearInterval(ringT); ringT = null; vib(0); }

  function tick() { /* timer kept for internal use; pill shows no text */ }
  function startTimer() { callStart = Date.now(); clearInterval(callTimer); callTimer = setInterval(tick, 1000); }

  function resetCall() { heard = ''; partial = ''; }
  function showCall(ringing) {
    const cb = $('callBar'), rb = $('ringBar');
    if (cb) cb.hidden = ringing;
    if (rb) rb.hidden = !ringing;
  }

  let speakGen = 0;
  async function speakThen(text) {
    if (!callActive) return;
    const gen = ++speakGen;
    tState('speak');
    // Mic stays open during speech so the visitor can barge in (Gemini-style)
    if (window.AurumVoice.hasSTT) window.AurumVoice.startListening();
    await window.AurumVoice.speak(text, lang());
    if (!callActive || gen !== speakGen) return; // interrupted ? visitor turn already handled
    yourTurn();
  }

  function yourTurn() {
    if (!callActive) return;
    heard = ''; partial = ''; turnSent = false;
    tState('listen');
    if (window.AurumVoice.hasSTT) window.AurumVoice.startListening();
  }

  async function storyFor(s) {
    const lg = lang();
    if (lg === 'en') return s.s;
    const key = lg + s.id;
    if (window.AurumUI?.trCache?.[key]) return window.AurumUI.trCache[key];
    try {
      const r = await fetch('/api/translate', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: s.s, lang: lg, name: s.n })
      });
      if (r.ok) {
        const j = await r.json();
        if (j.text) { window.AurumUI.trCache[key] = j.text; return j.text; }
      }
    } catch (e) {}
    return s.s;
  }

  // "Talk to the Guide" from an attraction card: tell its story, interruptible.
  // Neutral wording ? never assumes the visitor is at the place.
  async function talkAbout(s) {
    window.AurumUI?.beginConversation?.(); // capture position once, at conversation start
    callActive = true; callStop = s; resetCall();
    showCall(false); startTimer();
    tState('think');
    const story = await storyFor(s);
    if (!callActive) return;
    const en = lang() === 'en';
    speakThen(en ? `${s.n}. ${story} Ask me anything about it ? just talk, you can interrupt me.` : story);
  }

  function startCall() {
    if (callActive) { showCall(false); return; }
    window.AurumUI?.beginConversation?.(); // capture position once, at call start
    callActive = true; callStop = null; resetCall();
    showCall(false); tState('think');
    tone(0.4, 0.2, 2, 400, 450, 0.08);
    setTimeout(() => {
      if (!callActive) return;
      startTimer();
      speakThen(GREET[lang()] || GREET.en);
    }, 1500);
  }

  // ---- Start-page intake: a short, natural chat that plans your walk ----
  // One question at a time (theme -> length -> mobility -> children), then
  // builds the walk from the visitor's current position. Never a form.
  let intake = null; // { step, theme, length, mobility, children }
  const INTAKE_INTRO = {
    en: "Hello, and welcome to Bath — I'm Aurum, your guide. I can plan a walk for you, tell you the stories behind the places you pass, and answer questions as you go. Just talk, and you can interrupt me any time. So — what sort of tour would you like? Perhaps Georgian architecture, Roman history, Jane Austen, or something quieter?",
    de: "Hallo und willkommen in Bath — ich bin Aurum, Ihr Reiseführer. Ich kann eine Route für Sie planen, Ihnen die Geschichten der Orte erzählen und Ihre Fragen unterwegs beantworten. Sprechen Sie einfach, Sie können mich jederzeit unterbrechen. Was für eine Tour wünschen Sie sich? Vielleicht georgianische Architektur, römische Geschichte, Jane Austen oder etwas Ruhigeres?",
    fr: "Bonjour et bienvenue à Bath — je suis Aurum, votre guide. Je peux préparer une promenade pour vous, vous raconter l'histoire des lieux et répondre à vos questions en chemin. Parlez simplement, vous pouvez m'interrompre à tout moment. Alors — quel type de visite souhaitez-vous ? Architecture géorgienne, histoire romaine, Jane Austen, ou quelque chose de plus tranquille ?",
    es: "Hola y bienvenido a Bath — soy Aurum, tu guía. Puedo planear un paseo para ti, contarte las historias de los lugares y responder tus preguntas en el camino. Solo habla, y puedes interrumpirme cuando quieras. Entonces, ¿qué tipo de tour te gustaría? ¿Arquitectura georgiana, historia romana, Jane Austen, o algo más tranquilo?",
    it: "Ciao e benvenuto a Bath — sono Aurum, la tua guida. Posso pianificare una passeggiata per te, raccontarti le storie dei luoghi e rispondere alle domande lungo il percorso. Parla pure, puoi interrompermi quando vuoi. Allora — che tipo di tour desideri? Architettura georgiana, storia romana, Jane Austen, o qualcosa di più tranquillo?",
    nl: "Hallo en welkom in Bath — ik ben Aurum, je gids. Ik kan een wandeling voor je plannen, je de verhalen achter de plekken vertellen en onderweg je vragen beantwoorden. Praat gewoon, je mag me altijd onderbreken. Dus — wat voor tour zou je willen? Georgische architectuur, Romeinse geschiedenis, Jane Austen, of iets rustigers?",
    pl: "Dzień dobry i witamy w Bath — jestem Aurum, twój przewodnik. Mogę zaplanować spacer, opowiedzieć historie mijsc i odpowiadać na pytania w drodze. Po prostu mów, możesz mi przerwać w każdej chwili. Więc — jaki rodzaj wycieczki byś chciał? Architektura gruzińska, historia rzymska, Jane Austen, czy coś spokojniejszego?",
    zh: "您好，欢迎来到巴斯——我是奥鲁姆，你的导游。我可以为你规划散步路线，讲述沿途地方的故事，并随时回答你的问题。直接说话即可，你可以随时打断我。那么——你想要什么样的游览？乔治亚建筑、罗马历史、简·奥斯汀，还是更安静一些的？",
    ja: "こんにちは、バースへようこそ——私はオーラム、あなたのガイドです。散歩コースを計画し、訪れる場所の物語を語り、途中で質問にお答えできます。どうぞお話しください、いつでも割り込んで構いません。さて——どんなツアーがお好みですか？ジョージア建築、ローマの歴史、ジェーン・オースティン、それとも静かなもの？",
    ko: "안녕하세요, Bath에 오신 것을 환영합니다 — 저는 오럼, 당신의 가이드입니다. 산책 코스를 계획하고, 지나치는 장소들의 이야기를 들려드리고, 도중에 질문에 답해 드릴 수 있습니다. 편하게 말씀하세요, 언제든 저를 막으셔도 됩니다. 자 — 어떤 투어를 원하시나요? 조지아 건축, 로마 역사, 제인 오스틴, 아니면 더 조용한 것?"
  };
  const INTAKE_NEXT = {
    en: [
      "Lovely. And how long do you have — about an hour, a couple of hours, or most of the day?",
      "Perfect. One more thing — how would you like to walk? Is a gentle, step-free route best, or are hills and stairs fine?",
      "Thank you. And will there be children with you? If so, I'll keep it lively and easy.",
      "Wonderful — let me put that together for you now, starting from where you are."
    ],
    de: [
      "Schön. Und wie viel Zeit haben Sie — etwa eine Stunde, ein paar Stunden oder den größten Teil des Tages?",
      "Perfekt. Noch eine Frage — wie möchten Sie laufen? Ist eine sanfte, stufenfreie Route am besten, oder sind Hügel und Treppen in Ordnung?",
      "Danke. Und sind Kinder dabei? Dann halte ich es lebendig und einfach.",
      "Wunderbar — ich stelle das jetzt für Sie zusammen, von Ihrem aktuellen Standort aus."
    ],
    fr: [
      "Parfait. Et combien de temps avez-vous — environ une heure, quelques heures, ou la majeure partie de la journée ?",
      "Parfait. Encore une chose — comment aimez-vous marcher ? Un parcours doux et sans marches vous conviendrait-il mieux, ou les collines et les escaliers sont-ils acceptables ?",
      "Merci. Et y aura-t-il des enfants avec vous ? Si oui, je garderai un rythme vivant et facile.",
      "Merveilleux — je prépare cela pour vous maintenant, à partir de votre position actuelle."
    ],
    es: [
      "Encantador. ¿Y cuánto tiempo tienes? ¿Una hora, un par de horas, o la mayor parte del día?",
      "Perfecto. Una cosa más: ¿cómo te gustaría caminar? ¿Es mejor una ruta suave y sin escalones, o están bien las colinas y las escaleras?",
      "Gracias. ¿Y vendrán niños contigo? Si es así, lo haré animado y fácil.",
      "Maravilloso — lo preparo ahora para ti, empezando desde donde estás."
    ],
    it: [
      "Perfetto. E quanto tempo hai — circa un'ora, un paio d'ore, o la maggior parte della giornata?",
      "Perfetto. Ancora una cosa — come ti piace camminare? È meglio un percorso dolce e senza gradini, o vanno bene colline e scale?",
      "Grazie. E ci saranno bambini con te? Se sì, lo renderò vivace e facile.",
      "Meraviglioso — lo preparo ora per te, partendo da dove sei."
    ],
    nl: [
      "Mooi. En hoeveel tijd heb je — ongeveer een uur, een paar uur, of het grootste deel van de dag?",
      "Perfect. Nog één ding — hoe wandel je het liefst? Is een rustige, traploze route het beste, of zijn heuvels en trappen prima?",
      "Dank je. En gaan er kinderen mee? Dan houd ik het levendig en makkelijk.",
      "Prachtig — ik stel het nu voor je samen, vanaf waar je nu bent."
    ],
    pl: [
      "Świetnie. A ile masz czasu — około godziny, kilka godzin, czy większość dnia?",
      "Doskonale. Jeszcze jedno — jak lubisz chodzić? Czy najlepsza jest łagodna trasa bez schodów, czy wzgórza i schody są w porządku?",
      "Dziękuję. A czy będą z tobą dzieci? Jeśli tak, utrzymam żywe i łatwe tempo.",
      "Wspaniale — przygotuję to teraz dla ciebie, zaczynając od miejsca, w którym jesteś."
    ],
    zh: [
      "太好了。你有多少时间——大约一小时、几小时，还是大半天？",
      "很好。还有一件事——你喜欢怎样走路？平缓无台阶的路线最好，还是山坡和楼梯也可以？",
      "谢谢。会有孩子一起吗？如果有，我会保持轻松有趣的节奏。",
      "太棒了——我现在就为你安排，从你现在的位置出发。"
    ],
    ja: [
      "素晴らしいですね。お時間はどのくらいですか——1時間ほど、数時間、それとも一日中？",
      "完璧です。もう一つ——歩き方はどうなさいますか？段差のない穏やかなコースがよろしいですか、それとも坂や階段も大丈夫ですか？",
      "ありがとうございます。お子様もご一緒ですか？でしたら、楽しくて簡単なコースにします。",
      "素晴らしいです——今すぐ、現在地から出発するコースを作成します。"
    ],
    ko: [
      "좋아요. 시간은 얼마나 있으신가요 — 한 시간 정도, 몇 시간, 아니면 하루 종일?",
      "완벽합니다. 한 가지만 더 — 어떻게 걷는 것을 선호하시나요? 계단이 없는 완만한 코스가 좋으신가요, 아니면 언덕과 계단도 괜찮으신가요?",
      "감사합니다. 아이들도 함께인가요? 그렇다면 활기차고 쉬운 코스로 만들겠습니다.",
      "훌륭합니다 — 지금 바로 현재 위치에서 출발하는 코스를 만들어 드리겠습니다."
    ]
  };

  function startIntake() {
    if (callActive) { showCall(false); return; }
    window.AurumUI?.beginConversation?.(); // capture position once, at call start
    callActive = true; callStop = null; resetCall();
    intake = { step: 0, theme: '', length: '', mobility: '', children: '' };
    showCall(false); tState('think');
    tone(0.4, 0.2, 2, 400, 450, 0.08);
    setTimeout(() => {
      if (!callActive) return;
      startTimer();
      speakThen(INTAKE_INTRO[lang()] || INTAKE_INTRO.en);
    }, 1200);
  }

  // Intake turn: collect one answer, ask the next single question, then build.
  async function intakeTurn(q) {
    const lg = lang();
    const next = INTAKE_NEXT[lg] || INTAKE_NEXT.en;
    const keys = ['theme', 'length', 'mobility', 'children'];
    intake[keys[intake.step]] = q;
    intake.step++;
    window.AurumUI?.pushMsg('u', q);
    if (intake.step < 4) {
      const replyIdx = window.AurumUI?.pushMsg('g', '…');
      let text = next[intake.step - 1];
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 20000);
        const r = await fetch('/api/chat', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: 'intake', message: q, lang: lg,
            context: window.AurumUI?.freshContext ? await window.AurumUI.freshContext() : window.AurumUI?.context(),
            history: window.AurumUI?.recentHistory(20),
            intake: { step: intake.step, theme: intake.theme, length: intake.length, mobility: intake.mobility, children: intake.children }
          }),
          signal: ctrl.signal
        });
        clearTimeout(timer);
        if (r.ok) { const j = await r.json(); if (j.text) text = j.text; }
      } catch (e) {}
      window.AurumUI?.setMsg(replyIdx, text);
      if (!callActive) return;
      await speakThen(text);
      return;
    }
    // All answers collected — build the walk from the visitor's position.
    const done = intake; intake = null;
    const summary = `Theme: ${done.theme}. Length: ${done.length}. Mobility: ${done.mobility}. Children: ${done.children}.`;
    const replyIdx = window.AurumUI?.pushMsg('g', '…');
    let text = next[3];
    let built = false;
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 30000);
      const r = await fetch('/api/chat', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'build', message: summary, lang: lg,
          context: window.AurumUI?.freshContext ? await window.AurumUI.freshContext() : window.AurumUI?.context()
        }),
        signal: ctrl.signal
      });
      clearTimeout(timer);
      if (r.ok) {
        const j = await r.json();
        if (j.set_walk && j.set_walk.stops && j.set_walk.stops.length) {
          await window.AurumMap.applyTrail({ title: j.set_walk.title, stops: j.set_walk.stops, br: j.set_walk.br === 'none' ? null : j.set_walk.br }, true);
          built = true;
          text = (j.text ? j.text + ' ' : '') + next[3];
        }
      }
    } catch (e) {}
    if (!built) {
      // Offline fallback: keyword builder from the collected answers
      try {
        const local = window.AurumUI?.local ? window.AurumUI.local(summary) : null;
        if (local) { await window.AurumMap.applyTrail(local, true); built = true; }
      } catch (e) {}
    }
    window.AurumUI?.setMsg(replyIdx, text);
    if (!callActive) return;
    await speakThen(text);
    if (built) {
      window.AurumUI?.banner('Your walk is ready', 'Press Start on the pill when you are');
      window.AurumUI?.status?.();
    }
  }

  function incomingCall(s) {
    if (callActive) { arrivalInCall(s); return; }
    callStop = s; resetCall();
    showCall(true); startRing();
    clearTimeout(ringTO);
    ringTO = setTimeout(() => {
      const rb = $('ringBar');
      if (!rb || rb.hidden) return;
      stopRing(); showCall(false);
      window.AurumUI?.banner('Missed call from Aurum', 'Tap to read about ' + s.n);
      window.AurumUI?.openStop(s, true);
    }, 25000);
  }

  async function answerCall() {
    const s = callStop;
    stopRing(); clearTimeout(ringTO);
    window.AurumUI?.beginConversation?.(); // capture position once, at answer
    callActive = true;
    showCall(false); startTimer();
    tState('think');
    const story = s ? await storyFor(s) : '';
    const en = lang() === 'en';
    speakThen(s ? (en ? `${s.n}. ${story} Ask me anything about it.` : story) : (GREET[lang()] || GREET.en));
  }

  function declineCall() {
    const s = callStop;
    stopRing(); clearTimeout(ringTO); callStop = null;
    showCall(false);
    if (s) window.AurumUI?.openStop(s, true);
  }

  function arrivalInCall(s) {
    callStop = s;
    window.AurumVoice.stopSpeaking();
    storyFor(s).then((story) => {
      turnSent = true;
      speakThen(((lang() === 'en') ? `${s.n}. ` : '') + story);
    });
  }

  function continueWalk() {
    const brk = window.AurumMap.pendingBreak;
    closeTalk();
    if (brk) {
      window.AurumMap.pendingBreak = false;
      window.AurumUI?.openVenue(window.AurumMap.trail.venue, true);
      return;
    }
    const M = window.AurumMap;
    if (M.trail && M.walk.leg >= M.trail.stops.length) {
      window.AurumUI?.banner('Walk complete', 'Thank you for walking with Aurum');
      window.AurumUI?.status(); M.fitTrail(); return;
    }
    M.continueWalk();
  }

  function minimise() { /* pill is already minimal ? nothing to minimise */ }

  function closeTalk() {
    callActive = false; callStop = null; intake = null;
    stopRing(); clearTimeout(ringTO); clearInterval(callTimer);
    demoRun++; clearTimeout(silT);
    window.AurumVoice.stopListening();
    window.AurumVoice.stopSpeaking();
    showCall(false);
    const cb = $('callBar'); if (cb) cb.hidden = true;
    tState('idle');
  }

  // ---- Hands-free turn handling (called from voice.js) ----
  // Barge-in: any speech recognised while Aurum talks stops her instantly.
  // The visitor's words so far are kept and sent when they pause.
  function onBargeIn(text) {
    if (!callActive) return;
    speakGen++; // invalidate the pending speakThen continuation
    window.AurumVoice.stopSpeaking();
    tState('listen');
    turnSent = false;
    talkBusy = false;
    partial = text;
    bumpSilence();
  }
  function onPartial(t) {
    if (!callActive) return;
    // Echo filtering happens in voice.js; anything reaching here while
    // Aurum speaks is genuine visitor speech.
    if (window.AurumVoice.isSpeaking() && t.trim().length > 1) { onBargeIn(t); return; }
    partial = t;
    bumpSilence();
  }
  function onFinal(t) {
    if (!callActive) return;
    heard = (heard + ' ' + t).trim(); partial = '';
    bumpSilence();
  }
  function bumpSilence() {
    clearTimeout(silT);
    silT = setTimeout(endTurn, 700); // short pause = end of turn (hands-free, fast like Gemini)
  }
  function endTurn() {
    clearTimeout(silT);
    if (!callActive || turnSent || talkBusy) return;
    const q = (heard + ' ' + partial).trim();
    if (!q) return;
    sendTurn(q);
  }
  function onMicDenied() {
    if (!callActive) return;
    window.AurumUI?.banner('Microphone not allowed', 'Please allow the mic in browser settings');
  }

  // Voice chat ends when the visitor hangs up (button) or asks to end by voice.
  const END_PHRASES = /^\W*(goodbye|bye|that'?s all|that is all|end (the )?(call|conversation|chat)|stop (the )?(call|conversation|chat)|hang up|i'?m done|thanks,? (that'?s all|bye)|no thanks,? (that'?s all|bye))\b/i;
  async function endConversationByVoice() {
    if (!callActive) return;
    tState('speak');
    try { await window.AurumVoice.speak('Goodbye! Enjoy Bath.', lang()); } catch (e) {}
    closeTalk();
  }

  // Photo taken mid-call: Aurum describes it aloud and asks what you'd like to know.
  async function speakPhotoResult(text) {
    if (!callActive) return;
    window.AurumVoice.stopSpeaking();
    const en = lang() === 'en';
    const spoken = en ? `${text} What would you like to know about it?` : text;
    await speakThen(spoken);
  }

  async function sendTurn(q) {
    if (turnSent || talkBusy) return;
    turnSent = true; talkBusy = true; clearTimeout(silT);
    if (END_PHRASES.test(q)) {
      talkBusy = false;
      endConversationByVoice();
      return;
    }
    if (intake) {
      talkBusy = false;
      intakeTurn(q);
      return;
    }
    if (callStop && /^\W*(carry on|continue|next|let'?s go|move on|go on)\b/i.test(q)) {
      talkBusy = false; continueWalk(); return;
    }
    demoRun++;
    tState('think');
    window.AurumUI?.pushMsg('u', q);
    const replyIdx = window.AurumUI?.pushMsg('g', '?');
    let text = '';
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 30000);
      const ctx = window.AurumUI?.freshContext ? await window.AurumUI.freshContext() : window.AurumUI?.context();
      const r = await fetch('/api/chat', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'voice', message: q, lang: lang(),
          context: ctx,
          history: window.AurumUI?.recentHistory(20)
        }),
        signal: ctrl.signal
      });
      clearTimeout(timer);
      if (r.ok) {
        const j = await r.json();
        text = j.text || '';
        if (j.guide_to && window.AurumUI?.noWalkRunning?.()) {
          const g = await window.AurumUI.guideRequest('take me to ' + j.guide_to);
          if (g) text = g;
        } else if (j.set_walk) {
          await window.AurumMap.applyTrail({ title: j.set_walk.title, stops: j.set_walk.stops, br: j.set_walk.br === 'none' ? null : j.set_walk.br }, true);
        }
      }
    } catch (e) {}
    if (!text) {
      const g = window.AurumUI?.guideRequest ? await window.AurumUI.guideRequest(q) : null;
      text = g || window.AurumUI?.offline(q) || 'Sorry, I missed that. Could you say it again?';
    }
    window.AurumUI?.setMsg(replyIdx, text);
    talkBusy = false;
    if (!callActive) return;
    await speakThen(text);
  }

  // ---- Scripted sample call (works anywhere, no mic needed) ----
  const SCRIPT = [
    ['v', "Hello! What's this big curved building in front of me?"],
    ['s', "You're standing at the Royal Crescent. John Wood the Younger built these thirty houses between 1767 and 1774. Here's a fun detail: buyers paid only for the grand front, then built whatever they liked behind it, so the back is a real jumble."],
    ['v', "How lovely. Is there somewhere nearby for a coffee?"],
    ['s', "Yes, Brock and Bun is two minutes away, back along Brock Street towards the Circus. They do warm buns and a very good flat white. It's a sample venue in this demo."],
    ['v', "Perfect. And what should I see after that?"],
    ['s', "Carry on to the Circus, a perfect ring of Georgian houses. Look up at the carvings above the columns: there are hundreds of little symbols to spot. Shall I add it to your walk?"]
  ];
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  async function playDemo() {
    const run = ++demoRun;
    window.AurumVoice.stopSpeaking(); window.AurumVoice.stopListening();
    for (const [who, text] of SCRIPT) {
      if (run !== demoRun) return;
      if (who === 'v') {
        tState('listen');
        await wait(900);
      } else {
        tState('speak');
        const sp = window.AurumVoice.speak(text, 'en');
        await wait(text.length * 55);
        await sp;
        await wait(500);
      }
    }
    if (run !== demoRun) return;
    if (window.AurumVoice.hasSTT) { tState('idle'); window.AurumVoice.startListening(); }
    else { tState('listen'); }
  }

  // ---- Wire up ----
  $('tMic')?.addEventListener('click', () => {
    const st = $('callBar')?.dataset.state;
    if (st === 'listen') { endTurn(); return; }
    if (st === 'speak') { window.AurumVoice.stopSpeaking(); yourTurn(); return; }
    if (st === 'think') return;
    if (!window.AurumVoice.hasSTT) { window.AurumUI?.banner('Voice input not supported', 'This browser does not support speech recognition'); return; }
    yourTurn();
  });
  $('tEnd')?.addEventListener('click', closeTalk);
  $('tAnswer')?.addEventListener('click', answerCall);
  $('tDecline')?.addEventListener('click', declineCall);
  $('talkFab')?.addEventListener('click', startCall);
  $('talkCta')?.addEventListener('click', startCall);
  $('startCall')?.addEventListener('click', () => {
    const sp = $('startPage'); if (sp) sp.hidden = true;
    startIntake();
  });
  $('startSkip')?.addEventListener('click', () => {
    const sp = $('startPage'); if (sp) sp.hidden = true;
  });

  window.AurumCall = {
    startCall, startIntake, talkAbout, speakPhotoResult, incomingCall, answerCall, declineCall, arrivalInCall, continueWalk, minimise, closeTalk, endConversationByVoice, playDemo,
    onPartial, onFinal, onBargeIn, onMicDenied,
    isActive: () => callActive,
    get callStop() { return callStop; },
    set callStop(v) { callStop = v; }
  };
})();
