import { buildSurveySubmission } from './mood-survey-data.mjs';

const firebaseConfig = {
  apiKey: 'AIzaSyAZeHHIF2uOS-K5s6kZEffx-itN6xyxFk8',
  authDomain: 'pleyz-dd9f8.firebaseapp.com',
  projectId: 'pleyz-dd9f8',
  storageBucket: 'pleyz-dd9f8.firebasestorage.app',
  messagingSenderId: '386766168723',
  appId: '1:386766168723:web:bffbdec0ad82394f64a366',
  measurementId: 'G-HT57V3EZPP'
};

const moods = [
  ['intense', 'Intense'],
  ['think', 'Make me think'],
  ['tired', 'Low-key'],
  ['challenge', 'Challenge me'],
  ['weird', 'Something weird'],
  ['quick', 'Quick play'],
  ['together', 'Play together']
];
const categories = [
  ['action', 'Action'],
  ['adventure', 'Adventure'],
  ['arcade', 'Arcade'],
  ['casual', 'Casual'],
  ['horror', 'Horror'],
  ['multiplayer', 'Multiplayer'],
  ['puzzle', 'Puzzle'],
  ['racing', 'Racing'],
  ['sports', 'Sports'],
  ['strategy', 'Strategy']
];
const fallbackGames = [
  { id: 95, name: 'Hazmob FPS: Online Shooter' },
  { id: 94, name: 'RIVALS FPS: Online Shooter' },
  { id: 6, name: 'GTA New York' },
  { id: 33, name: 'Fire Truck Simulator' },
  { id: 30, name: 'Minecraft' },
  { id: 1, name: 'Temple Run' },
  { id: 32, name: 'Rocket Goal' },
  { id: 2, name: 'Battle Dudes' },
  { id: 4, name: 'Subway Surfers' },
  { id: 104, name: 'Roblox Escape Prison Game' },
  { id: 15, name: 'Stock Car Hero' },
  { id: 100, name: 'Piece of Cake: Merge & Bake' },
  { id: 107, name: 'Ragdoll Crash-Test: Throw and Break!' },
  { id: 8, name: 'Color Line' },
  { id: 9, name: 'Moto Road Rash' },
  { id: 10, name: 'FireBoy And WaterGirl' },
  { id: 11, name: 'Pacman' },
  { id: 123, name: 'Sorcerers Refuge' },
  { id: 124, name: 'Imposter 3D online horror' },
  { id: 160, name: 'Moto X3M' },
  { id: 161, name: 'Snake 2077: Glitch War' },
  { id: 162, name: 'Dead Land: Survival' },
  { id: 163, name: 'Zynpavo: Rhythm Piano' },
  { id: 185, name: 'School Of Basketball' },
  { id: 186, name: 'Tiny Sports Empire Idle' },
  { id: 187, name: 'Basketball Rush' }
];
const draftStorageKey = 'pleyz_mood_survey_draft_v1';
const recentGameStorageKey = 'pleyz_recent_game_activity';
const dismissedStorageKey = 'pleyz_mood_survey_dismissed_at';
const rewardCooldownMs = 14 * 24 * 60 * 60 * 1000;
const minimumSurveyDurationMs = 60 * 1000;

function isFullscreen() {
  return Boolean(
    document.fullscreenElement
    || document.webkitFullscreenElement
    || document.mozFullScreenElement
    || document.msFullscreenElement
  );
}

function readStorage(key) {
  try {
    return localStorage.getItem(key);
  } catch (error) {
    console.warn('PleyZ mood survey could not read local storage:', error);
    return null;
  }
}

function writeStorage(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch (error) {
    console.warn('PleyZ mood survey could not save local storage:', error);
  }
}

function getSurveyErrorMessage(error) {
  const code = String(error?.code ?? '').split('/').pop();
  if (code === 'unauthenticated') return 'Your sign-in has expired. Sign in again to continue.';
  if (code === 'permission-denied') {
    return 'The survey is not ready yet. Please try again later.';
  }
  if (code === 'failed-precondition') {
    return 'The survey could not be completed yet. Please review your picks and try again.';
  }
  if (code === 'not-found') {
    return 'This survey session is no longer available. Start a new survey and try again.';
  }
  if (code === 'invalid-argument') {
    return 'Some answers could not be accepted. Review your picks and try again.';
  }
  if (code === 'unavailable' || code === 'network-request-failed' || code === 'deadline-exceeded') {
    return 'A connection issue stopped the survey. Check your connection and try again.';
  }
  return 'The survey is temporarily unavailable. Please try again later.';
}

function timestampMillis(value) {
  return typeof value?.toMillis === 'function' ? value.toMillis() : 0;
}

function safeScore(value) {
  const score = Number(value);
  return Number.isSafeInteger(score) && score >= 0 ? score : 0;
}

function createSurveySessionId() {
  const randomId = window.crypto?.randomUUID?.().replace(/-/g, '');
  if (randomId) return randomId;
  return Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join('');
}

function getUniqueGames(games) {
  const seen = new Set();
  return (Array.isArray(games) ? games : []).filter(game => {
    const id = String(game?.id || '').trim();
    const name = String(game?.name || '').trim();
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(id) || !name || seen.has(id)) return false;
    seen.add(id);
    return true;
  }).map(game => ({ id: String(game.id), name: String(game.name).trim().slice(0, 100) }));
}

function sampleGames(games) {
  const pool = [...games];
  for (let index = pool.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [pool[index], pool[swapIndex]] = [pool[swapIndex], pool[index]];
  }
  return pool.slice(0, 20);
}

function addStyles() {
  if (document.getElementById('pleyz-mood-survey-styles')) return;
  const style = document.createElement('style');
  style.id = 'pleyz-mood-survey-styles';
  style.textContent = `
    .pleyz-mood-survey-invite { position:fixed; right:18px; bottom:20px; z-index:2147482000; display:grid; grid-template-columns:1fr auto; align-items:center; gap:4px 18px; width:min(440px,calc(100vw - 28px)); padding:16px 18px; border:1px solid rgba(185,126,255,.55); border-radius:15px; background:linear-gradient(145deg,#17112c,#090f20 76%); color:#f5f0ff; box-shadow:0 16px 48px #0009,0 0 30px #8b00ff20; font:500 15px/1.35 Rajdhani,sans-serif; }
    .pleyz-mood-survey-invite[hidden] { display:none !important; }
    .pleyz-mood-survey-invite strong { display:block; font:700 14px Orbitron,sans-serif; letter-spacing:.02em; }
    .pleyz-mood-survey-invite p { grid-column:1; margin:4px 0 0; color:#c2bad3; }
    .pleyz-mood-survey-invite-actions { display:grid; grid-column:2; grid-row:1 / span 2; justify-items:end; gap:6px; }
    .pleyz-mood-survey-invite button { border:1px solid #d5aeff; border-radius:9px; padding:10px 13px; background:linear-gradient(140deg,#a84dff,#6722bd); color:#fff; font:700 14px Rajdhani,sans-serif; cursor:pointer; box-shadow:0 5px 0 #411879,0 0 16px #a84dff35; transition:transform 150ms ease,box-shadow 150ms ease; }
    .pleyz-mood-survey-invite [data-dismiss] { width:30px; min-height:30px; padding:0; border-color:#ffffff30; background:#ffffff0b; box-shadow:none; font-size:19px; line-height:1; }
    .pleyz-mood-survey-invite button:hover { transform:translateY(-2px); box-shadow:0 7px 0 #411879,0 0 20px #a84dff55; }
    .pleyz-mood-survey-invite button:focus-visible,.pleyz-mood-survey-dialog button:focus-visible { outline:2px solid #e6ceff; outline-offset:3px; }
    .pleyz-mood-survey-dialog { width:min(640px,calc(100vw - 22px)); max-width:640px; max-height:min(820px,92dvh); padding:0; border:1px solid #a34df077; border-radius:18px; background:#0b1020; color:#f1edfa; box-shadow:0 30px 100px #000b; font:500 16px/1.4 Rajdhani,sans-serif; }
    .pleyz-mood-survey-dialog::backdrop { background:#030610d9; backdrop-filter:blur(4px); }
    .pleyz-mood-survey-content { display:grid; gap:15px; max-height:min(820px,92dvh); overflow:auto; padding:clamp(18px,4vw,28px); }
    .pleyz-mood-survey-top { display:flex; align-items:center; justify-content:space-between; gap:14px; }
    .pleyz-mood-survey-kicker { color:#c99aff; font:700 11px Orbitron,sans-serif; letter-spacing:.14em; text-transform:uppercase; }
    .pleyz-mood-survey-close { border:1px solid #ffffff24; border-radius:8px; padding:6px 10px; background:#ffffff08; color:#eee7f8; font:600 14px Rajdhani,sans-serif; cursor:pointer; }
    .pleyz-mood-survey-content h2 { margin:0; font:700 clamp(19px,4vw,25px)/1.2 Orbitron,sans-serif; }
    .pleyz-mood-survey-game { margin:0; color:#d5c6e8; font-size:17px; }
    .pleyz-mood-survey-note { margin:0; color:#aeb8cb; font-size:14px; }
    .pleyz-mood-survey-progress { height:6px; overflow:hidden; border-radius:9px; background:#ffffff12; }
    .pleyz-mood-survey-progress span { display:block; height:100%; border-radius:inherit; background:linear-gradient(90deg,#8b42d1,#39caff); transition:width 180ms ease; }
    .pleyz-mood-survey-options { display:grid; gap:9px; }
    .pleyz-mood-survey-options h3 { margin:0 0 1px; color:#b7a8c9; font:700 11px Orbitron,sans-serif; letter-spacing:.1em; text-transform:uppercase; }
    .pleyz-mood-survey-option-grid { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:7px; }
    .pleyz-mood-survey-option { min-height:40px; border:1px solid #ffffff1b; border-radius:9px; padding:7px; background:#ffffff07; color:#eee7f8; font:600 14px Rajdhani,sans-serif; cursor:pointer; }
    .pleyz-mood-survey-option[aria-pressed=true] { border-color:#c58cff; background:#8b00ff2c; color:#fff; box-shadow:inset 0 0 0 1px #c58cff35; }
    .pleyz-mood-survey-controls { display:flex; align-items:center; justify-content:space-between; gap:10px; }
    .pleyz-mood-survey-controls button { border:1px solid #ffffff28; border-radius:8px; padding:9px 14px; background:#ffffff0b; color:#f3ecfc; font:700 14px Rajdhani,sans-serif; cursor:pointer; }
    .pleyz-mood-survey-controls button[data-next] { border-color:#c18aff; background:#7e31c4; }
    .pleyz-mood-survey-controls button:disabled { opacity:.42; cursor:not-allowed; }
    .pleyz-mood-survey-status { min-height:1.35em; margin:0; color:#b9c9de; }
    .pleyz-mood-survey-status[data-error=true] { color:#ffb5bd; }
    @media(max-width:520px) { .pleyz-mood-survey-invite { right:10px; bottom:calc(76px + env(safe-area-inset-bottom)); gap:4px 10px; padding:13px; } .pleyz-mood-survey-option-grid { grid-template-columns:repeat(2,minmax(0,1fr)); } }
    @media(prefers-reduced-motion:reduce) { .pleyz-mood-survey-invite button,.pleyz-mood-survey-progress span { transition:none; } }
  `;
  document.head.appendChild(style);
}

async function getFirebaseServices() {
  const [appModule, authModule, firestoreModule] = await Promise.all([
    import('https://www.gstatic.com/firebasejs/12.17.1/firebase-app.js'),
    import('https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js'),
    import('https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js')
  ]);
  const app = appModule.getApps().length
    ? appModule.getApp()
    : appModule.initializeApp(firebaseConfig);
  const auth = authModule.getAuth(app);
  await auth.authStateReady();
  return {
    auth,
    db: firestoreModule.getFirestore(app),
    firestore: firestoreModule
  };
}

export function initPleyzMoodSurvey({ games, context = 'home' } = {}) {
  if (window.__pleyzMoodSurveyInitialized || !document.body) return;
  window.__pleyzMoodSurveyInitialized = true;
  const providedGames = getUniqueGames(games);
  const catalogGames = getUniqueGames(window.PLEYZ_GAMES);
  const catalog = providedGames.length ? providedGames
    : catalogGames.length ? catalogGames
      : getUniqueGames(fallbackGames);
  if (catalog.length < 20) {
    window.__pleyzMoodSurveyInitialized = false;
    return;
  }

  addStyles();
  const invite = document.createElement('aside');
  invite.className = 'pleyz-mood-survey-invite';
  invite.setAttribute('role', 'status');
  invite.innerHTML = '<div><strong>Help shape PleyZ picks</strong><p data-invite-copy>Classify 20 games and earn up to 100 PleyZ Score.</p></div><div class="pleyz-mood-survey-invite-actions"><button type="button" data-start>Start survey</button><button type="button" data-dismiss aria-label="Close survey invitation" title="Close">×</button></div>';
  invite.hidden = true;
  document.body.appendChild(invite);

  const dialog = document.createElement('dialog');
  dialog.className = 'pleyz-mood-survey-dialog';
  dialog.setAttribute('aria-labelledby', 'pleyz-mood-survey-title');
  dialog.innerHTML = `
    <form class="pleyz-mood-survey-content">
      <div class="pleyz-mood-survey-top"><span class="pleyz-mood-survey-kicker">PleyZ game discovery</span><button type="button" class="pleyz-mood-survey-close" data-close aria-label="Save progress and close survey"><span aria-hidden="true">×</span> Save &amp; close</button></div>
      <h2 id="pleyz-mood-survey-title">What fits this game?</h2>
      <p class="pleyz-mood-survey-note">Earn 5 points per game. All 100 points are added only after all 20 answers are submitted.</p>
      <p class="pleyz-mood-survey-game" data-game></p>
      <div class="pleyz-mood-survey-progress" role="progressbar" aria-label="Survey progress" aria-valuemin="1" aria-valuemax="20"><span></span></div>
      <p data-progress></p>
      <div class="pleyz-mood-survey-options"><h3>Mood</h3><div class="pleyz-mood-survey-option-grid" data-moods></div><h3>Category</h3><div class="pleyz-mood-survey-option-grid" data-categories></div></div>
      <p class="pleyz-mood-survey-status" data-status role="status" aria-live="polite"></p>
      <div class="pleyz-mood-survey-controls"><button type="button" data-back>Back</button><button type="button" data-next>Next game</button></div>
    </form>`;
  document.body.appendChild(dialog);

  let session = null;
  let answers = {};
  let questionIndex = 0;
  let busy = false;
  let rewardUnavailable = false;
  let elapsedActiveMs = 0;
  let previousTick = performance.now();
  let inviteDue = false;
  let stopped = false;
  const recentGameAt = Number(readStorage(recentGameStorageKey)) || 0;
  const hasRecentGame = Date.now() - recentGameAt < 24 * 60 * 60 * 1000;
  const writeDraft = () => {
    if (!session) return;
    try {
      localStorage.setItem(draftStorageKey, JSON.stringify({
        sessionId: session.sessionId,
        answers,
        questionIndex
      }));
    } catch (error) {
      console.warn('PleyZ mood survey progress could not be saved:', error);
    }
  };
  const showInvite = ({ force = false } = {}) => {
    const dismissedAt = Number(readStorage(dismissedStorageKey)) || 0;
    if (stopped || isFullscreen() || (!force && Date.now() - dismissedAt < 24 * 60 * 60 * 1000)) return;
    invite.hidden = false;
  };
  if (new URLSearchParams(location.search).get('survey') === '1') {
    inviteDue = true;
    showInvite({ force: true });
  }
  const classify = (type, value) => {
    const game = session.games[questionIndex];
    const selected = answers[game.id] || { gameId: game.id, moods: [], categories: [] };
    const values = type === 'mood' ? selected.moods : selected.categories;
    const existingIndex = values.indexOf(value);
    if (existingIndex >= 0) values.splice(existingIndex, 1);
    else values.push(value);
    answers[game.id] = selected;
    invite.querySelector('[data-invite-copy]').textContent = 'Thanks for helping us improve game discovery.';
    renderQuestion();
    writeDraft();
  };
  const renderChoices = (container, options, type, selected) => {
    container.replaceChildren();
    options.forEach(([value, label]) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'pleyz-mood-survey-option';
      button.textContent = label;
      const values = type === 'mood' ? selected?.moods : selected?.categories;
      button.setAttribute('aria-pressed', String(Array.isArray(values) && values.includes(value)));
      button.addEventListener('click', () => classify(type, value));
      container.appendChild(button);
    });
  };
  const setStatus = (message, isError = false) => {
    const status = dialog.querySelector('[data-status]');
    status.textContent = message;
    status.dataset.error = String(isError);
  };
  const renderQuestion = () => {
    if (!session) return;
    const game = session.games[questionIndex];
    const selected = answers[game.id];
    dialog.querySelector('[data-game]').textContent = game.name;
    dialog.querySelector('[data-progress]').textContent = `Game ${questionIndex + 1} of 20`;
    const progress = dialog.querySelector('.pleyz-mood-survey-progress');
    progress.setAttribute('aria-valuenow', String(questionIndex + 1));
    progress.firstElementChild.style.width = `${((questionIndex + 1) / 20) * 100}%`;
    renderChoices(dialog.querySelector('[data-moods]'), moods, 'mood', selected);
    renderChoices(dialog.querySelector('[data-categories]'), categories, 'category', selected);
    dialog.querySelector('[data-back]').disabled = questionIndex === 0 || busy;
    const next = dialog.querySelector('[data-next]');
    next.textContent = questionIndex === 19 ? 'Submit & earn 100' : 'Next game';
    next.disabled = busy || !selected || !Array.isArray(selected.moods) || !selected.moods.length;
    setStatus('');
  };
  const startOrResumeSession = async services => {
    const user = services.auth.currentUser;
    const { db, firestore } = services;
    const userRef = firestore.doc(db, 'users', user.uid);
    const leaderboardRef = firestore.doc(db, 'leaderboard', user.uid);
    const sessionRef = firestore.doc(db, 'moodSurveyClientSessions', user.uid);
    return firestore.runTransaction(db, async transaction => {
      const [profileSnapshot, leaderboardSnapshot, sessionSnapshot] = await Promise.all([
        transaction.get(userRef),
        transaction.get(leaderboardRef),
        transaction.get(sessionRef)
      ]);
      const profile = profileSnapshot.data() || {};
      const leaderboard = leaderboardSnapshot.data() || {};
      const savedSession = sessionSnapshot.data() || {};
      const lastRewardAt = Math.max(
        timestampMillis(profile.moodSurveyRewardAt),
        timestampMillis(savedSession.completedAt)
      );
      if (lastRewardAt && Date.now() - lastRewardAt < rewardCooldownMs) {
        return { eligible: false, nextEligibleAt: lastRewardAt + rewardCooldownMs };
      }

      const profileScore = safeScore(profile.pleyzScore ?? leaderboard.pleyzScore);
      const gamesPlayed = safeScore(profile.gamesPlayed ?? leaderboard.gamesPlayed);
      const username = String(
        profile.username
        || leaderboard.username
        || user.displayName
        || user.email?.split('@')[0]
        || 'Player'
      ).trim().slice(0, 40) || 'Player';
      const now = firestore.serverTimestamp();
      if (!profileSnapshot.exists()) {
        transaction.set(userRef, {
          email: String(user.email || '').slice(0, 254),
          username,
          createdAt: now,
          pleyzScore: safeScore(leaderboard.pleyzScore),
          gamesPlayed: safeScore(leaderboard.gamesPlayed)
        });
      }
      if (!leaderboardSnapshot.exists()) {
        transaction.set(leaderboardRef, {
          uid: user.uid,
          username: profile.username || username,
          pleyzScore: profileSnapshot.exists() ? profileScore : 0,
          gamesPlayed: profileSnapshot.exists() ? gamesPlayed : 0,
          updatedAt: now
        });
      }

      if (savedSession.status === 'started') {
        const games = getUniqueGames((savedSession.gameIds || []).map((id, index) => ({
          id,
          name: savedSession.gameNames?.[index]
        })));
        if (games.length !== 20 || typeof savedSession.sessionId !== 'string') {
          throw Object.assign(new Error('The saved survey session is incomplete.'), { code: 'failed-precondition' });
        }
        return {
          eligible: true,
          sessionId: savedSession.sessionId,
          games,
          startedAt: timestampMillis(savedSession.startedAt) || Date.now()
        };
      }

      const games = sampleGames(catalog);
      const sessionId = createSurveySessionId();
      transaction.set(sessionRef, {
        uid: user.uid,
        sessionId,
        gameIds: games.map(game => game.id),
        gameNames: games.map(game => game.name),
        status: 'started',
        startedAt: now
      });
      return { eligible: true, sessionId, games, startedAt: Date.now() };
    });
  };
  const submitSurvey = async (services, currentSession, currentAnswers) => {
    const { db, firestore } = services;
    const user = services.auth.currentUser;
    const userRef = firestore.doc(db, 'users', user.uid);
    const leaderboardRef = firestore.doc(db, 'leaderboard', user.uid);
    const sessionRef = firestore.doc(db, 'moodSurveyClientSessions', user.uid);
    const submission = buildSurveySubmission(currentSession.games, currentAnswers);
    return firestore.runTransaction(db, async transaction => {
      const [profileSnapshot, leaderboardSnapshot, sessionSnapshot] = await Promise.all([
        transaction.get(userRef),
        transaction.get(leaderboardRef),
        transaction.get(sessionRef)
      ]);
      const profile = profileSnapshot.data();
      const leaderboard = leaderboardSnapshot.data();
      const savedSession = sessionSnapshot.data();
      if (!profile || !leaderboard || !savedSession
        || savedSession.status !== 'started'
        || savedSession.sessionId !== currentSession.sessionId
        || Date.now() - currentSession.startedAt < minimumSurveyDurationMs) {
        throw Object.assign(new Error('The survey is not complete yet.'), { code: 'failed-precondition' });
      }
      const previousRewardAt = Math.max(
        timestampMillis(profile.moodSurveyRewardAt),
        timestampMillis(savedSession.completedAt)
      );
      if (previousRewardAt && Date.now() - previousRewardAt < rewardCooldownMs) {
        throw Object.assign(new Error('The reward is not available yet.'), { code: 'failed-precondition' });
      }
      if (savedSession.gameIds.join(',') !== submission.gameIds.join(',')) {
        throw Object.assign(new Error('The saved survey or player score has changed.'), { code: 'failed-precondition' });
      }
      const newScore = Math.max(safeScore(profile.pleyzScore), safeScore(leaderboard.pleyzScore)) + 100;
      const newGamesPlayed = Math.max(
        safeScore(profile.gamesPlayed),
        safeScore(leaderboard.gamesPlayed)
      );
      if (!Number.isSafeInteger(newScore)) {
        throw Object.assign(new Error('The player score cannot be updated.'), { code: 'failed-precondition' });
      }
      const completedAt = firestore.serverTimestamp();
      transaction.update(sessionRef, {
        status: 'completed',
        classifications: submission.classifications,
        pointsAwarded: 100,
        completedAt
      });
      transaction.update(userRef, {
        pleyzScore: newScore,
        gamesPlayed: newGamesPlayed,
        moodSurveyRewardAt: completedAt
      });
      transaction.update(leaderboardRef, {
        username: profile.username,
        pleyzScore: newScore,
        gamesPlayed: newGamesPlayed,
        updatedAt: completedAt
      });
      return { awarded: true, pointsAwarded: 100, pleyzScore: newScore };
    });
  };
  const loadSession = async () => {
    if (!catalog.length) throw new Error('The game list is unavailable. Please try again later.');
    const services = await getFirebaseServices();
    if (!services.auth.currentUser) {
      window.location.assign('/?signin=1&signup=1');
      return;
    }
    const result = await startOrResumeSession(services);
    if (result.eligible !== true) {
      rewardUnavailable = true;
      const availableAt = Number(result.nextEligibleAt) || 0;
      const days = Math.max(1, Math.ceil((availableAt - Date.now()) / 86_400_000));
      invite.querySelector('[data-invite-copy]').textContent = `Your next survey reward is available in about ${days} day${days === 1 ? '' : 's'}.`;
      invite.querySelector('[data-start]').disabled = true;
      window.setTimeout(() => { invite.hidden = true; }, 7000);
      return;
    }
    session = {
      sessionId: result.sessionId,
      games: result.games,
      startedAt: result.startedAt
    };
    answers = {};
    questionIndex = 0;
    const saved = readStorage(draftStorageKey);
    if (saved) {
      try {
        const draft = JSON.parse(saved);
        if (draft.sessionId === session.sessionId && draft.answers && typeof draft.answers === 'object') {
          answers = draft.answers;
          questionIndex = Math.max(0, Math.min(19, Number(draft.questionIndex) || 0));
        }
      } catch (error) {
        console.warn('PleyZ mood survey found unreadable saved progress:', error);
      }
    }
    busy = false;
    renderQuestion();
    dialog.showModal();
  };
  invite.querySelector('[data-start]').addEventListener('click', async () => {
    if (busy) return;
    busy = true;
    const button = invite.querySelector('[data-start]');
    button.disabled = true;
    button.textContent = 'Loading...';
    try {
      await loadSession();
    } catch (error) {
      console.warn('PleyZ mood survey could not start:', error);
      invite.querySelector('[data-invite-copy]').textContent = getSurveyErrorMessage(error);
    } finally {
      busy = false;
      button.disabled = rewardUnavailable;
      button.textContent = 'Start survey';
    }
  });
  invite.querySelector('[data-dismiss]').addEventListener('click', () => {
    invite.hidden = true;
    writeStorage(dismissedStorageKey, String(Date.now()));
  });
  dialog.querySelector('[data-close]').addEventListener('click', () => dialog.close());
  dialog.querySelector('[data-back]').addEventListener('click', () => {
    if (questionIndex > 0 && !busy) {
      questionIndex -= 1;
      renderQuestion();
      writeDraft();
    }
  });
  dialog.querySelector('[data-next]').addEventListener('click', async () => {
    if (busy || !session || !answers[session.games[questionIndex].id]) return;
    if (questionIndex < 19) {
      questionIndex += 1;
      renderQuestion();
      writeDraft();
      return;
    }
    busy = true;
    renderQuestion();
    setStatus('Saving all 20 picks and adding your score...');
    try {
      const services = await getFirebaseServices();
      if (!services.auth.currentUser) {
        setStatus('Your sign-in has expired. Sign in again to continue.', true);
        return;
      }
      if (Date.now() - session.startedAt < minimumSurveyDurationMs) {
        const seconds = Math.ceil((minimumSurveyDurationMs - (Date.now() - session.startedAt)) / 1000);
        setStatus(`Take another look at your picks. You can submit in ${seconds} seconds.`);
        return;
      }
      const result = await submitSurvey(services, session, answers);
      if (result.awarded) {
        writeStorage(dismissedStorageKey, String(Date.now()));
        try {
          localStorage.removeItem(draftStorageKey);
        } catch (error) {
          console.warn('PleyZ mood survey could not clear saved progress:', error);
        }
        dialog.close();
        invite.querySelector('[data-invite-copy]').textContent = 'Survey complete — 100 PleyZ Score added to your account.';
        invite.hidden = false;
        window.setTimeout(() => { invite.hidden = true; }, 7000);
        session = null;
      } else {
        setStatus('This survey was already completed and its reward was claimed.');
        window.setTimeout(() => dialog.close(), 2200);
      }
    } catch (error) {
      console.warn('PleyZ mood survey could not submit:', error);
      setStatus(`${getSurveyErrorMessage(error)} Your progress is saved.`, true);
    } finally {
      busy = false;
      dialog.querySelector('[data-back]').disabled = questionIndex === 0;
      dialog.querySelector('[data-next]').disabled = !answers[session?.games[questionIndex]?.id];
    }
  });
  dialog.addEventListener('close', () => {
    writeDraft();
    if (session) {
      invite.hidden = false;
      invite.querySelector('[data-invite-copy]').textContent = 'Your survey progress is saved. Continue whenever you are ready.';
    }
  });
  ['fullscreenchange', 'webkitfullscreenchange', 'mozfullscreenchange', 'MSFullscreenChange']
    .forEach(eventName => document.addEventListener(eventName, () => {
      if (isFullscreen()) {
        invite.hidden = true;
        return;
      }
      if (inviteDue) showInvite();
    }));

  const timer = window.setInterval(() => {
    const now = performance.now();
    if (!document.hidden) elapsedActiveMs += Math.max(0, now - previousTick);
    previousTick = now;
    if (stopped || inviteDue) return;

    const threshold = context === 'game' ? 2 * 60 * 1000 : 10 * 60 * 1000;
    if ((context === 'home' && hasRecentGame) || elapsedActiveMs >= threshold) {
      inviteDue = true;
      if (context === 'game') writeStorage(recentGameStorageKey, String(Date.now()));
      showInvite();
    }
  }, 1000);
  window.addEventListener('pagehide', () => {
    stopped = true;
    window.clearInterval(timer);
  }, { once: true });
}

if (location.pathname === '/' || location.pathname === '/index.html') {
  const initialize = () => initPleyzMoodSurvey({ games: window.PLEYZ_GAMES, context: 'home' });
  if (Array.isArray(window.PLEYZ_GAMES)) initialize();
  else window.addEventListener('pleyz-home-critical-ready', initialize, { once: true });
}
