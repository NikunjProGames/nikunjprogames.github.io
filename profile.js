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
  const snapshot = await getDoc(profileRef);
  if (!snapshot.exists()) {
    showStatus('This player profile is not available yet.');
    return;
  }
  const profile = snapshot.data();
  const publicName = profile.profileVisibility === 'public' || isOwn;
  let name = publicName ? profile.username : 'Private player';
  if (isOwn && !profile.username) {
    const ownProfile = await getDoc(doc(db, 'users', targetUid));
    name = ownProfile.data()?.username || 'PleyZ player';
  }
  document.title = `${name} | PleyZ`;
  document.getElementById('profile-name').textContent = name;
  document.getElementById('profile-avatar').textContent = initials(name);
  const joined = profile.joinedAt?.toDate?.();
  document.getElementById('profile-joined').textContent = joined
    ? `PleyZ player since ${new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(joined)}`
    : 'PleyZ player';
  document.getElementById('profile-score').textContent = formatNumber(profile.pleyzScore);
  document.getElementById('profile-games').textContent = formatNumber(profile.gamesPlayed);
  identity.hidden = false;
  stats.hidden = false;
  showStatus('');

  try {
    const higherScores = await getCountFromServer(query(
      collection(db, 'leaderboard'),
      where('pleyzScore', '>', Math.max(0, Number(profile.pleyzScore) || 0))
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

showProfile().catch(error => {
  console.error('Could not load player profile:', error);
  showStatus(error?.code === 'permission-denied'
    ? 'This profile is private or unavailable to your account.'
    : 'The player profile could not be loaded. Please try again later.', true);
});
