import { getApps, initializeApp } from 'https://www.gstatic.com/firebasejs/12.17.1/firebase-app.js';
import { getAuth } from 'https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js';
import {
  collection, doc, getCountFromServer, getDoc, getFirestore, query, where
} from 'https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js';

const config = {
  apiKey: 'AIzaSyAZeHHIF2uOS-K5s6kZEffx-itN6xyxFk8',
  authDomain: 'pleyz-dd9f8.firebaseapp.com',
  projectId: 'pleyz-dd9f8',
  storageBucket: 'pleyz-dd9f8.firebasestorage.app',
  messagingSenderId: '386766168723',
  appId: '1:386766168723:web:bffbdec0ad82394f64a366'
};
const app = getApps().find(item => item.name === '[DEFAULT]') || initializeApp(config);
const auth = getAuth(app);
const db = getFirestore(app);
const params = new URLSearchParams(location.search);
const status = document.getElementById('profile-status');
const identity = document.getElementById('profile-identity');
const stats = document.getElementById('profile-stats');
const feedback = document.getElementById('profile-feedback');
const formatNumber = value => Math.max(0, Number(value) || 0).toLocaleString();

function initials(name) {
  return String(name || 'PZ').trim().slice(0, 2).toUpperCase() || 'PZ';
}

function showStatus(message, isError = false) {
  status.hidden = !message;
  status.textContent = message;
  status.dataset.state = isError ? 'error' : '';
}

function addAction(label, href) {
  const link = document.createElement('a');
  link.className = 'social-button';
  link.textContent = label;
  link.href = href;
  document.getElementById('profile-actions').appendChild(link);
}

function showBadgeAward(name, image, threshold, isOwn) {
  const dialog = document.getElementById('badge-award-dialog');
  if (!dialog) return;
  document.getElementById('badge-award-image').src = image;
  document.getElementById('badge-award-image').alt = `${name} badge`;
  document.getElementById('badge-award-title').textContent = name;
  document.getElementById('badge-award-copy').textContent =
    `${threshold.toLocaleString()} PleyZ Score badge`;
  const share = document.getElementById('badge-award-share');
  share.hidden = !isOwn;
  share.onclick = () => void shareBadge(name);
  if (!dialog.open) dialog.showModal();
}

function renderBadges(activityCount, isOwn) {
  const score = Math.max(0, Number(activityCount) || 0);
  const badges = [
    ['Rookie', '/rookie-badge.png', 50],
    ['Beginner', '/beginner-badge.png', 100],
    ['Experienced', '/experienced-badge.png', 200],
    ['Expert', '/expert-badge.png', 500],
    ['Master', '/master-badge.png', 1000],
    ['Mythic', '/mythic-badge.png', 1500],
    ['Top Player', '/top-player.jpg', 2000]
  ];
  const grid = document.getElementById('profile-badges-grid');
  grid.replaceChildren();
  badges.forEach(([name, image, threshold]) => {
    const earned = score >= threshold;
    const progress = earned ? 100 : Math.min(100, Math.floor(score / threshold * 100));
    const card = document.createElement('button');
    card.type = 'button';
    card.className = `profile-badge${earned ? '' : ' locked'}`;
    card.setAttribute('aria-label', `${earned ? (isOwn ? 'View and share' : 'View') : 'Locked'} ${name} badge`);
    const img = document.createElement('img');
    img.src = image;
    img.alt = `${name} badge`;
    img.loading = 'lazy';
    card.append(img, Object.assign(document.createElement('small'), {
      textContent: earned ? `${name} - ${threshold} PleyZ` : `${name} - ${threshold} PleyZ`
    }));
    const progressBar = document.createElement('span');
    progressBar.className = 'profile-badge-progress';
    progressBar.innerHTML = `<i style="width:${progress}%"></i>`;
    card.append(progressBar);
    card.addEventListener('click', () => {
      if (!earned) {
        setStatusText(`${name} unlocks at ${threshold} PleyZ Score.`);
        return;
      }
      showBadgeAward(name, image, threshold, isOwn);
    });
    grid.appendChild(card);
  });
  document.getElementById('profile-badges').hidden = false;
}

async function shareBadge(name) {
  const text = `I earned the ${name} badge on PleyZ Games!`;
  try {
    if (navigator.share) {
      await navigator.share({ title: `${name} badge`, text, url: location.href });
    } else if (navigator.clipboard) {
      await navigator.clipboard.writeText(`${text} ${location.href}`);
      setStatusText('Badge share text copied to your clipboard.');
    } else {
      setStatusText(text);
    }
  } catch (error) {
    if (error?.name !== 'AbortError') setStatusText('Badge sharing is unavailable in this browser.');
  }
}

function renderTier(score) {
  const activity = Math.max(0, Number(score) || 0);
  const tier = activity >= 2000 ? 'Top Player'
    : activity >= 1500 ? 'Mythic'
    : activity >= 1000 ? 'Master'
    : activity >= 500 ? 'Expert'
    : activity >= 200 ? 'Experienced'
    : activity >= 100 ? 'Beginner'
    : 'Rookie';
  document.getElementById('profile-tier').textContent = tier;
}

function renderRecentGames(name) {
  const grid = document.getElementById('profile-recent-grid');
  let recent = [];
  try {
    recent = JSON.parse(localStorage.getItem(`nikunj_recent_games_${name}`) || '[]');
  } catch (error) {
    console.warn('Could not read recent PleyZ games:', error);
  }
  if (!Array.isArray(recent) || !recent.length) {
    recent = [];
  }
  grid.replaceChildren();
  document.getElementById('profile-recent').hidden = recent.length === 0;
  recent.slice(0, 8).forEach(game => {
    const link = document.createElement('a');
    link.className = 'profile-recent-card';
    link.href = typeof game.iframeUrl === 'string' && game.iframeUrl
      ? game.iframeUrl
      : '/';
    const image = document.createElement('img');
    image.src = game.imageUrl || '/favicon-96x96.png';
    image.alt = '';
    image.loading = 'lazy';
    link.append(image);
    const copy = document.createElement('span');
    copy.append(
      Object.assign(document.createElement('strong'), { textContent: game.name || 'PleyZ game' }),
      Object.assign(document.createElement('small'), { textContent: 'Recently played' })
    );
    link.append(copy);
    grid.appendChild(link);
  });
}

async function showProfile() {
  await auth.authStateReady();
  const viewer = auth.currentUser;
  const targetUid = params.get('uid') || viewer?.uid || '';
  if (!targetUid) {
    showStatus('Sign in to view your own PleyZ profile, or open a player profile link.', true);
    addAction('Sign in', '/?signin=1');
    return;
  }
  const isOwn = viewer?.uid === targetUid;
  const profileRef = doc(db, 'communityProfiles', targetUid);
  let snapshot = await getDoc(profileRef);
  let profile = snapshot.exists() ? snapshot.data() : null;
  let leaderboardSnapshot = await getDoc(doc(db, 'leaderboard', targetUid));
  let userSnapshot = { exists: () => false, data: () => ({}) };
  if (isOwn) {
    try {
      userSnapshot = await getDoc(doc(db, 'users', targetUid));
    } catch (error) {
      console.warn('Could not read the owner-only PleyZ user document:', error);
    }
  }
  if (isOwn) {
    const existingUser = userSnapshot.exists() ? userSnapshot.data() : null;
    const existingLeaderboard = leaderboardSnapshot.exists() ? leaderboardSnapshot.data() : null;
    const savedUsername = existingUser?.username
      || existingLeaderboard?.username
      || localStorage.getItem('nikunj_current_username')
      || viewer?.displayName
      || viewer?.email?.split('@')[0]
      || 'Player';
    try {
      const profileVisibility = existingUser?.profileVisibility
        || localStorage.getItem(`pleyz_profile_visibility_${targetUid}`)
        || 'public';
      const allowFriendRequests = typeof existingUser?.allowFriendRequests === 'boolean'
        ? existingUser.allowFriendRequests
        : localStorage.getItem(`pleyz_friend_requests_${targetUid}`) === 'true';
      const batchProfile = {
        uid: targetUid,
        username: profileVisibility === 'public' ? savedUsername : '',
        profileVisibility,
        allowFriendRequests,
        pleyzScore: Math.max(0,
          Number(existingUser?.pleyzScore) || 0,
          Number(existingUser?.score) || 0,
          Number(existingLeaderboard?.pleyzScore) || 0),
        gamesPlayed: Math.max(0,
          Number(existingUser?.gamesPlayed) || 0,
          Number(existingUser?.games) || 0,
          Number(existingLeaderboard?.gamesPlayed) || 0),
        joinedAt: existingUser?.createdAt || existingLeaderboard?.createdAt || null,
        updatedAt: null
      };
      Object.keys(batchProfile).forEach(key => {
        if (batchProfile[key] === null) delete batchProfile[key];
      });
      if (batchProfile.joinedAt === undefined) delete batchProfile.joinedAt;
      try {
        await import('https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js').then(firestore => {
          const data = { ...batchProfile, updatedAt: firestore.serverTimestamp() };
          return firestore.setDoc(doc(db, 'communityProfiles', targetUid), data, { merge: true });
        });
        snapshot = await getDoc(profileRef);
        profile = snapshot.exists() ? snapshot.data() : null;
      } catch (repairError) {
        console.warn('Could not repair PleyZ community profile:', repairError);
      }
    } catch (syncError) {
      console.warn('Could not sync PleyZ own profile:', syncError);
    }
  }
  if (!profile) {
    const legacy = userSnapshot.exists()
      ? userSnapshot.data()
      : leaderboardSnapshot.exists()
        ? leaderboardSnapshot.data()
        : null;
    if (!legacy) {
      if (isOwn) {
        const localUsername = String(
          localStorage.getItem('nikunj_current_username')
          || viewer?.displayName
          || viewer?.email?.split('@')[0]
          || 'Player'
        ).trim().slice(0, 40);
        const localScore = Number(localStorage.getItem(`nikunj_pleyz_${localUsername}`) || 0);
        const localGames = Number(localStorage.getItem(`nikunj_games_${localUsername}`) || 0);
        const visibility = localStorage.getItem(`pleyz_profile_visibility_${targetUid}`) || 'public';
        const localRequests = localStorage.getItem(`pleyz_friend_requests_${targetUid}`) === 'true';
        profile = {
          uid: targetUid,
          username: localUsername,
          profileVisibility: visibility,
          allowFriendRequests: localRequests,
          pleyzScore: localScore,
          gamesPlayed: localGames,
          joinedAt: null
        };
      } else {
        showStatus('This player profile is not available yet.');
        return;
      }
    } else {
      profile = {
        uid: targetUid,
        username: legacy.username || legacy.displayName || legacy.name || '',
        profileVisibility: legacy.profileVisibility || (isOwn ? 'public' : 'public'),
        allowFriendRequests: legacy.allowFriendRequests === true,
        pleyzScore: legacy.pleyzScore ?? legacy.score ?? legacy.points ?? 0,
        gamesPlayed: legacy.gamesPlayed ?? legacy.games ?? 0,
        joinedAt: legacy.createdAt || null
      };
    }
  }
  let score = Math.max(0, Number(profile.pleyzScore) || 0);
  let games = Math.max(0, Number(profile.gamesPlayed) || 0);
  try {
    if (userSnapshot.exists()) {
      const user = userSnapshot.data();
      score = Math.max(score, Number(user.pleyzScore) || 0, Number(user.score) || 0, Number(user.points) || 0);
      games = Math.max(games, Number(user.gamesPlayed) || 0, Number(user.games) || 0);
    }
    if (leaderboardSnapshot.exists()) {
      const entry = leaderboardSnapshot.data();
      score = Math.max(score, Number(entry.pleyzScore) || 0, Number(entry.score) || 0, Number(entry.points) || 0);
      games = Math.max(games, Number(entry.gamesPlayed) || 0, Number(entry.games) || 0);
    }
  } catch (error) {
    console.warn('Could not resolve complete PleyZ profile stats:', error);
  }
  const publicName = profile.profileVisibility === 'public' || isOwn;
  let name = publicName ? profile.username : 'Private player';
  if (!name || name === 'Private player') {
    const legacyName = userSnapshot.exists()
      ? userSnapshot.data()?.username
      : leaderboardSnapshot.exists()
        ? leaderboardSnapshot.data()?.username
        : '';
    name = isOwn
      ? (legacyName || viewer?.displayName || viewer?.email?.split('@')[0] || 'PleyZ player')
      : (publicName ? (legacyName || 'PleyZ player') : 'Private player');
  }
  document.title = `${name} | PleyZ`;
  document.getElementById('profile-name').textContent = name;
  document.getElementById('profile-avatar').textContent = initials(name);
  const joined = profile.joinedAt?.toDate?.()
    || (userSnapshot.exists() ? userSnapshot.data()?.createdAt?.toDate?.() : null)
    || (leaderboardSnapshot.exists() ? leaderboardSnapshot.data()?.createdAt?.toDate?.() : null);
  document.getElementById('profile-joined').textContent = joined
    ? `PleyZ player since ${new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(joined)}`
    : 'PleyZ player';
  document.getElementById('profile-score').textContent = formatNumber(score);
  document.getElementById('profile-games').textContent = formatNumber(games);
  identity.hidden = false;
  stats.hidden = false;
  renderTier(score);
  renderBadges(score, isOwn);
  renderRecentGames(name);
  showStatus('');
  if (isOwn) {
    const earned = [
      ['Rookie', '/rookie-badge.png', 50],
      ['Beginner', '/beginner-badge.png', 100],
      ['Experienced', '/experienced-badge.png', 200],
      ['Expert', '/expert-badge.png', 500],
      ['Master', '/master-badge.png', 1000],
      ['Mythic', '/mythic-badge.png', 1500],
      ['Top Player', '/top-player.jpg', 2000]
    ].filter(([, , threshold]) => score >= threshold);
    const previousKey = `pleyz_seen_badges_${targetUid}`;
    let seen = [];
    try { seen = JSON.parse(localStorage.getItem(previousKey) || '[]'); } catch {}
    const unseen = earned.find(([badgeName]) => !seen.includes(badgeName));
    if (unseen) {
      showBadgeAward(unseen[0], unseen[1], unseen[2], true);
      const nextSeen = [...new Set([...seen, ...earned.map(([badgeName]) => badgeName)])];
      localStorage.setItem(previousKey, JSON.stringify(nextSeen));
    }
  }

  try {
    const higherScores = await getCountFromServer(query(
      collection(db, 'leaderboard'),
      where('pleyzScore', '>', score)
    ));
    document.getElementById('profile-rank').textContent =
      `#${(higherScores.data().count + 1).toLocaleString()}`;
  } catch (error) {
    console.warn('Could not calculate public profile rank:', error);
    document.getElementById('profile-rank').textContent = 'Unavailable';
  }

  const actions = document.getElementById('profile-actions');
  if (isOwn) {
    addAction('Edit profile settings', '/account.html');
    addAction('Open messages', '/messages.html');
    return;
  }
  if (viewer && !viewer.isAnonymous) {
    const [existingFriend, incomingRequest, outgoingRequest] = await Promise.all([
      getDoc(doc(db, 'communityFriends', viewer.uid, 'items', targetUid)),
      getDoc(doc(db, 'communityFriendRequests', viewer.uid, 'items', targetUid)),
      getDoc(doc(db, 'communityFriendRequests', targetUid, 'items', viewer.uid))
    ]);
    if (existingFriend.exists()) {
      addAction('Message friend', `/messages.html?friend=${encodeURIComponent(targetUid)}`);
      return;
    }
    if (incomingRequest.exists() && incomingRequest.data().status === 'pending') {
      addAction('Review friend request', '/messages.html?tab=requests');
      return;
    }
    if (outgoingRequest.exists() && outgoingRequest.data().status === 'pending') {
      setStatusText('Your friend request is waiting for a response.');
      return;
    }
    const requestTarget = publicName && profile.username
      ? `username=${encodeURIComponent(profile.username)}`
      : `uid=${encodeURIComponent(targetUid)}`;
    if (profile.allowFriendRequests) {
      addAction('Send friend request', `/messages.html?${requestTarget}`);
    } else if (!profile.allowFriendRequests) {
      setStatusText('This player is not accepting friend requests right now.');
    }
  } else {
    addAction('Sign in to add friends', '/?signin=1');
  }
}

function setStatusText(message) {
  feedback.textContent = message;
}

document.getElementById('badge-award-close')?.addEventListener('click', () => {
  document.getElementById('badge-award-dialog')?.close();
});

showProfile().catch(error => {
  console.error('Could not load player profile:', error);
  showStatus(error?.code === 'permission-denied'
    ? 'This profile is private or unavailable to your account.'
    : 'The player profile could not be loaded. Please try again later.', true);
});
