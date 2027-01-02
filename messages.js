import { getApps, initializeApp } from 'https://www.gstatic.com/firebasejs/12.17.1/firebase-app.js';
import { getAuth } from 'https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js';
import { getFunctions, httpsCallable } from 'https://www.gstatic.com/firebasejs/12.17.1/firebase-functions.js';
import {
  collection, deleteDoc, doc, getDoc, getDocs, limit, onSnapshot, orderBy, query,
  runTransaction, serverTimestamp, setDoc, updateDoc, where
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
const { getFirestore, writeBatch } = await import('https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js');
const db = getFirestore(app);
const params = new URLSearchParams(location.search);
const status = document.getElementById('messages-status');
const list = document.getElementById('messages-list');
const sidebar = document.getElementById('messages-sidebar');
const main = document.getElementById('message-main');
const messageHead = document.getElementById('message-active-head');
const thread = document.getElementById('message-thread');
const messageForm = document.getElementById('message-form');
const messageText = document.getElementById('message-text');
const messageSend = document.getElementById('message-send');
const messageStatus = document.getElementById('message-status');
const requestStatus = document.getElementById('friend-search-status');
const gameList = document.getElementById('game-mention-list');
const gamePreview = document.getElementById('game-share-preview');
const friends = new Map();
let activeUser;
let accountUsername = '';
let selectedFriend;
let selectedConversationId = '';
let selectedGame;
let friendsUnsubscribe;
let requestsUnsubscribe;
let messagesUnsubscribe;
const tabParam = new URLSearchParams(location.search).get('tab');
let currentTab = ['chats', 'search', 'requests'].includes(tabParam) ? tabParam : 'chats';

function setStatus(element, text, isError = false) {
  element.textContent = text;
  element.dataset.state = isError ? 'error' : '';
}

function make(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function avatarFor(name, large = false) {
  const avatar = make('span', `social-avatar${large ? ' large' : ''}`);
  avatar.textContent = String(name || 'PZ').trim().slice(0, 2).toUpperCase() || 'PZ';
  avatar.setAttribute('aria-hidden', 'true');
  return avatar;
}

function profileHref(uid) {
  return `/profile.html?uid=${encodeURIComponent(uid)}`;
}

function safeGameImage(game) {
  try {
    const url = new URL(game.imageUrl || '', location.origin);
    return ['http:', 'https:'].includes(url.protocol) ? url.href : '';
  } catch {
    return '';
  }
}

function findGame(gameId) {
  return (window.PLEYZ_GAMES || []).find(game => String(game.id) === String(gameId));
}

function renderGameCard(gameId) {
  const game = findGame(gameId);
  if (!game) return null;
  const href = new URL(game.iframeUrl || '', location.origin);
  if (href.origin !== location.origin) return null;
  const link = make('a', 'private-game-card');
  link.href = `${href.pathname}${href.search}${href.hash}`;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  const image = document.createElement('img');
  image.src = safeGameImage(game);
  image.alt = '';
  image.loading = 'lazy';
  image.referrerPolicy = 'no-referrer';
  link.append(image, make('strong', '', game.name));
  return link;
}

function renderFriends() {
  const values = [...friends.values()].sort((first, second) =>
    first.friendUsername.localeCompare(second.friendUsername)
  );
  list.replaceChildren();
  if (!values.length) {
    list.appendChild(make('p', 'social-empty', 'No friends yet. Find someone by their exact username to send a request.'));
    return;
  }
  values.forEach(friend => {
    const button = make('button', 'message-person');
    button.type = 'button';
    button.setAttribute('aria-current', String(selectedFriend?.uid === friend.friendUid));
    button.append(
      avatarFor(friend.friendUsername),
      Object.assign(make('span', 'message-person-copy'), {
        innerHTML: `<strong></strong><small>Open private chat</small>`
      })
    );
    button.querySelector('strong').textContent = friend.friendUsername;
    button.addEventListener('click', () => void openConversation(friend));
    list.appendChild(button);
  });
}

function renderRequests(snapshot) {
  list.replaceChildren();
  const requests = snapshot.docs
    .map(item => ({ id: item.id, ...item.data() }))
    .filter(item => item.status === 'pending');
  if (!requests.length) {
    list.appendChild(make('p', 'social-empty', 'No pending friend requests.'));
    return;
  }
  requests.forEach(request => {
    const card = make('article', 'request-card');
    const identity = make('a', 'message-person-copy');
    identity.href = profileHref(request.senderUid);
    identity.append(make('strong', '', request.senderUsername), make('small', '', 'View player profile'));
    const accept = make('button', '', 'Accept');
    const decline = make('button', '', 'Decline');
    accept.type = decline.type = 'button';
    const actions = make('div', 'request-actions');
    actions.append(accept, decline);
    card.append(avatarFor(request.senderUsername), identity, actions);
    accept.addEventListener('click', () => void acceptRequest(request));
    decline.addEventListener('click', () => void declineRequest(request));
    list.appendChild(card);
  });
}

function subscribeFriends() {
  friendsUnsubscribe?.();
  const friendQuery = query(
    collection(db, 'communityFriends', activeUser.uid, 'items'),
    orderBy('friendUsername'),
    limit(100)
  );
  friendsUnsubscribe = onSnapshot(friendQuery, snapshot => {
    friends.clear();
    snapshot.docs.forEach(item => friends.set(item.id, { uid: item.id, ...item.data() }));
    if (currentTab === 'chats') renderFriends();
    const urlFriend = new URLSearchParams(location.search).get('friend');
    const friend = valuesFriend(urlFriend);
    if (friend && !selectedFriend) void openConversation(friend);
  }, error => {
    console.error('Could not load PleyZ friends:', error);
    setStatus(status, 'Your friend list could not be loaded. Check your connection and try again.', true);
  });
}

function valuesFriend(uid) {
  return uid ? friends.get(uid) : undefined;
}

function subscribeRequests() {
  requestsUnsubscribe?.();
  const incomingQuery = query(
    collection(db, 'communityFriendRequests', activeUser.uid, 'items'),
    orderBy('createdAt', 'desc'),
    limit(50)
  );
  requestsUnsubscribe = onSnapshot(incomingQuery, snapshot => {
    snapshot.docs
      .map(item => ({ id: item.id, ...item.data() }))
      .filter(item => item.status === 'accepted')
      .forEach(item => {
        const senderFriendRef = doc(db, 'communityFriends', item.senderUid, 'items', activeUser.uid);
        const recipientFriendRef = doc(db, 'communityFriends', activeUser.uid, 'items', item.senderUid);
        void Promise.all([
          setDoc(senderFriendRef, {
            friendUid: activeUser.uid,
            friendUsername: accountUsername,
            requestId: item.senderUid,
            createdAt: serverTimestamp()
          }, { merge: true }),
          setDoc(recipientFriendRef, {
            friendUid: item.senderUid,
            friendUsername: item.senderUsername,
            requestId: item.senderUid,
            createdAt: serverTimestamp()
          }, { merge: true })
        ]).catch(error => console.warn('Could not repair legacy PleyZ friendship:', error));
      });
    if (currentTab === 'requests') renderRequests(snapshot);
  }, error => {
    console.error('Could not load friend requests:', error);
    setStatus(status, 'Friend requests could not be loaded. Please try again later.', true);
  });
}


function selectTab(tab) {
  currentTab = tab;
  document.querySelectorAll('[data-list-tab]').forEach(button => {
    button.setAttribute('aria-selected', String(button.dataset.listTab === tab));
  });
  if (tab === 'chats') {
    requestsUnsubscribe?.();
    requestsUnsubscribe = undefined;
    renderFriends();
  } else if (tab === 'search') {
    requestsUnsubscribe?.();
    requestsUnsubscribe = undefined;
    list.replaceChildren(make('p', 'social-empty', 'Search for an exact PleyZ username above. Select a result to send a friend request.'));
  } else if (!requestsUnsubscribe) subscribeRequests();
}

async function sendFriendRequest(event) {
  try {
    event?.preventDefault();
    const username = document.getElementById('friend-username').value.trim();
    const requestedUid = new URLSearchParams(location.search).get('uid');
    if (!requestedUid && !/^[A-Za-z0-9][A-Za-z0-9 _.-]{0,39}$/.test(username)) {
      setStatus(requestStatus, 'Enter a valid exact PleyZ username.', true);
      return;
    }
    const senderRef = doc(db, 'users', activeUser.uid);
    const senderSnapshot = await getDoc(senderRef);
    accountUsername = senderSnapshot.data()?.username || accountUsername;
    if (!accountUsername) {
      setStatus(requestStatus, 'Your PleyZ profile is still syncing. Refresh and try again.', true);
      return;
    }
    const targetRef = requestedUid
      ? doc(db, 'communityProfiles', requestedUid)
      : doc(db, 'communityUsernameLookup', username.toLocaleLowerCase('en-US'));
    let targetSnapshot;
    try {
      targetSnapshot = await getDoc(targetRef);
    } catch (lookupError) {
      console.warn('PleyZ username lookup document is unavailable:', lookupError);
      targetSnapshot = { exists: () => false, data: () => ({}) };
    }
    if (!targetSnapshot.exists() && !requestedUid) {
      try {
        const legacyMatches = await getDocs(query(
          collection(db, 'leaderboard'),
          where('username', '==', username),
          limit(1)
        ));
        if (!legacyMatches.empty) {
          const legacy = legacyMatches.docs[0];
          let allowFriendRequests = true;
          try {
            const publicProfile = await getDoc(doc(db, 'communityProfiles', legacy.id));
            allowFriendRequests = publicProfile.exists()
              ? publicProfile.data().allowFriendRequests !== false
              : true;
          } catch (profileError) {
            console.warn('Could not read PleyZ friend-request preference:', profileError);
          }
          targetSnapshot = {
            exists: () => true,
            data: () => ({
              uid: legacy.id,
              username,
              allowFriendRequests
            })
          };
        }
      } catch (legacyError) {
        console.error('Could not search legacy PleyZ leaderboard profiles:', legacyError);
        setStatus(requestStatus, 'Username search is unavailable right now. Please try again shortly.', true);
        return;
      }
    }
    if (!targetSnapshot.exists()) {
      setStatus(requestStatus, requestedUid
        ? 'This player profile is not available.'
        : 'No PleyZ account was found with that exact username.', true);
      return;
    }
    const recipientUid = requestedUid || targetSnapshot.data().uid;
    if (recipientUid === activeUser.uid) {
      setStatus(requestStatus, 'That is your own username.');
      return;
    }
    if (targetSnapshot.data().allowFriendRequests !== true) {
      setStatus(requestStatus, 'That player is not accepting friend requests right now.');
      return;
    }
    const requestRef = doc(db, 'communityFriendRequests', recipientUid, 'items', activeUser.uid);
    const notificationRef = doc(db, 'communityNotifications', recipientUid, 'items', activeUser.uid);
    const friendshipRef = doc(db, 'communityFriends', activeUser.uid, 'items', recipientUid);
    await runTransaction(db, async transaction => {
      const [existingRequest, existingFriendship, targetProfile] = await Promise.all([
        transaction.get(requestRef),
        transaction.get(friendshipRef),
        transaction.get(targetRef)
      ]);
      if (!targetProfile.exists() || targetProfile.data().allowFriendRequests !== true) {
        throw new Error('That player is not accepting friend requests right now.');
      }
      if (existingFriendship.exists()) throw new Error('You are already friends.');
      if (existingRequest.exists()) {
        if (existingRequest.data().status === 'pending') throw new Error('Your friend request is already waiting.');
        throw new Error('A previous request to this player is still recorded.');
      }
      transaction.set(requestRef, {
        senderUid: activeUser.uid,
        senderUsername: accountUsername,
        recipientUid,
        requestId: activeUser.uid,
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      transaction.set(notificationRef, {
        type: 'friend-request',
        actorUid: activeUser.uid,
        actorAlias: accountUsername,
        gameId: 'social',
        gamePath: '/messages.html?tab=requests',
        messageId: activeUser.uid,
        reviewUid: '',
        createdAt: serverTimestamp(),
        readAt: null
      });
    });
    document.getElementById('friend-username').value = '';
    setStatus(requestStatus, `Friend request sent to ${targetSnapshot.data().username || username || 'player'}.`);
    if (requestedUid) history.replaceState(null, '', '/messages.html');
  } catch (error) {
    console.error('Could not send friend request:', error);
    setStatus(requestStatus, error.message || 'The friend request could not be sent.', true);
  }
}

async function acceptRequest(request) {
  const requestRef = doc(db, 'communityFriendRequests', activeUser.uid, 'items', request.id);
  const requesterFriendRef = doc(db, 'communityFriends', request.senderUid, 'items', activeUser.uid);
  const recipientFriendRef = doc(db, 'communityFriends', activeUser.uid, 'items', request.senderUid);
  const notificationRef = doc(db, 'communityNotifications', activeUser.uid, 'items', request.senderUid);
  try {
    await runTransaction(db, async transaction => {
      const [current, notification] = await Promise.all([
        transaction.get(requestRef),
        transaction.get(notificationRef)
      ]);
      if (!current.exists() || current.data().status !== 'pending') {
        throw new Error('This request is no longer waiting for a response.');
      }
      transaction.update(requestRef, { status: 'accepted', updatedAt: serverTimestamp() });
      if (notification.exists()) transaction.delete(notificationRef);
      transaction.set(requesterFriendRef, {
        friendUid: activeUser.uid,
        friendUsername: accountUsername,
        requestId: request.senderUid,
        createdAt: serverTimestamp()
      });
      transaction.set(recipientFriendRef, {
        friendUid: request.senderUid,
        friendUsername: request.senderUsername,
        requestId: request.senderUid,
        createdAt: serverTimestamp()
      });
    });
    setStatus(requestStatus, `You and ${request.senderUsername} are now friends.`);
  } catch (error) {
    console.error('Could not accept friend request:', error);
    setStatus(requestStatus, error.message || 'That friend request could not be accepted.', true);
  }
}

async function declineRequest(request) {
  const batch = writeBatch(db);
  batch.delete(doc(db, 'communityFriendRequests', activeUser.uid, 'items', request.id));
  batch.delete(doc(db, 'communityNotifications', activeUser.uid, 'items', request.senderUid));
  try {
    await batch.commit();
    setStatus(requestStatus, 'Friend request declined.');
  } catch (error) {
    console.error('Could not decline friend request:', error);
    setStatus(requestStatus, 'That friend request could not be declined.', true);
  }
}

function conversationIdFor(uid) {
  const participants = [activeUser.uid, uid].sort();
  return { id: participants.join('_'), participants };
}

async function openConversation(friend) {
  if (friend.friendUid === activeUser.uid) return;
  messagesUnsubscribe?.();
  selectedFriend = { uid: friend.friendUid, username: friend.friendUsername };
  const conversation = conversationIdFor(friend.friendUid);
  selectedConversationId = conversation.id;
  sidebar.dataset.hidden = 'true';
  main.dataset.hidden = 'false';
  renderFriends();
  messageHead.replaceChildren();
  const identityLink = make('a', '', friend.friendUsername);
  identityLink.href = profileHref(friend.friendUid);
  const identityCopy = make('div');
  identityCopy.append(identityLink, make('small', '', 'Private chat with an accepted friend'));
  const blockRef = doc(db, 'communityBlocks', activeUser.uid, 'items', friend.friendUid);
  let isBlocked = false;
  const blockButton = make('button', '', 'Block');
  blockButton.type = 'button';
  blockButton.addEventListener('click', async () => {
    blockButton.disabled = true;
    try {
      if (isBlocked) {
        await deleteDoc(blockRef);
      } else {
        await setDoc(blockRef, {
          blockedUid: friend.friendUid,
          createdAt: serverTimestamp()
        });
      }
      await openConversation(friend);
    } catch (error) {
      console.error('Could not update private-chat block settings:', error);
      setStatus(messageStatus, 'This conversation is unavailable.', true);
      blockButton.disabled = false;
    }
  });
  const backButton = make('button', 'message-back', 'Friends');
  backButton.type = 'button';
  backButton.addEventListener('click', event => {
    event.stopPropagation();
    sidebar.dataset.hidden = 'false';
    main.dataset.hidden = 'true';
  });
  messageHead.append(avatarFor(friend.friendUsername), identityCopy, blockButton, backButton);
  thread.replaceChildren(make('p', 'social-empty', 'Loading messages…'));
  messageText.disabled = true;
  messageSend.disabled = true;
  setStatus(messageStatus, '');
  try {
    const blockSnapshot = await getDoc(blockRef);
    isBlocked = blockSnapshot.exists();
    blockButton.textContent = isBlocked ? 'Unblock' : 'Block';
    if (isBlocked) {
      selectedConversationId = '';
      thread.replaceChildren(make('p', 'social-empty', 'This conversation is unavailable.'));
      return;
    }
    const conversationRef = doc(db, 'privateConversations', conversation.id);
    const existing = await getDoc(conversationRef);
    try {
      const ownFriendRef = doc(db, 'communityFriends', activeUser.uid, 'items', friend.friendUid);
      const reciprocalFriendRef = doc(db, 'communityFriends', friend.friendUid, 'items', activeUser.uid);
      const [ownFriendSnapshot, reciprocalFriendSnapshot] = await Promise.all([
        getDoc(ownFriendRef),
        getDoc(reciprocalFriendRef)
      ]);
      if (!ownFriendSnapshot.exists()) {
        await setDoc(ownFriendRef, {
          friendUid: friend.friendUid,
          friendUsername: friend.friendUsername,
          requestId: friend.friendUid,
          createdAt: serverTimestamp()
        });
      }
      if (!reciprocalFriendSnapshot.exists()) {
        await setDoc(reciprocalFriendRef, {
          friendUid: activeUser.uid,
          friendUsername: accountUsername,
          requestId: friend.friendUid,
          createdAt: serverTimestamp()
        });
      }
    } catch (repairError) {
      console.warn('Legacy PleyZ friendship repair will continue in the background:', repairError);
    }
    if (!existing.exists()) {
      await setDoc(conversationRef, {
        participants: conversation.participants,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
    }
    messageText.disabled = false;
    messageSend.disabled = false;
    const messagesQuery = query(
      collection(conversationRef, 'messages'),
      orderBy('createdAt', 'desc'),
      limit(50)
    );
    messagesUnsubscribe = onSnapshot(messagesQuery, snapshot => {
      if (selectedConversationId !== conversation.id) return;
      thread.replaceChildren();
      const messages = [...snapshot.docs].reverse();
      if (!messages.length) thread.appendChild(make('p', 'social-empty', 'Say hello and share a game to get started.'));
      messages.forEach(item => {
        const data = item.data();
        if (data.senderUid !== activeUser.uid
          && (!Array.isArray(data.seenBy) || !data.seenBy.includes(activeUser.uid))) {
          void updateDoc(item.ref, {
            seenBy: [...(Array.isArray(data.seenBy) ? data.seenBy : []), activeUser.uid]
          }).catch(error => console.warn('Could not mark PleyZ message as seen:', error));
        }
        const wrapper = make('article', `private-message${data.senderUid === activeUser.uid ? ' mine' : ''}`);
        const bubble = make('div', 'private-message-bubble');
        if (data.gameId) {
          const card = renderGameCard(data.gameId);
          if (card) bubble.appendChild(card);
        }
        bubble.appendChild(make('div', '', data.text));
        const date = data.createdAt?.toDate?.();
        if (date) {
          const time = make('time', '', new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(date));
          time.dateTime = date.toISOString();
          bubble.appendChild(time);
        }
        if (data.senderUid === activeUser.uid) {
          const seen = Array.isArray(data.seenBy) && data.seenBy.includes(friend.friendUid);
          bubble.appendChild(make('time', '', seen ? 'Seen' : 'Not seen'));
        }
        wrapper.appendChild(bubble);
        thread.appendChild(wrapper);
      });
      thread.scrollTop = thread.scrollHeight;
    }, error => {
      console.error('Could not load private messages:', error);
      setStatus(messageStatus, 'Messages are unavailable. Check your connection and friendship status.', true);
    });
    history.replaceState(null, '', `/messages.html?friend=${encodeURIComponent(friend.friendUid)}`);
  } catch (error) {
    console.error('Could not open private conversation:', error);
    selectedConversationId = '';
    thread.replaceChildren(make('p', 'social-empty', 'This conversation is unavailable.'));
    setStatus(messageStatus, 'Friendship is still syncing. Close this chat and reopen it in a moment.', true);
  }
}

function showGameSuggestions() {
  const match = messageText.value.match(/(?:^|\s)@([^\n]*)$/);
  if (!match) {
    gameList.hidden = true;
    gameList.replaceChildren();
    return;
  }
  const term = match[1].trim().toLocaleLowerCase();
  const matches = (window.PLEYZ_GAMES || [])
    .filter(game => String(game.name).toLocaleLowerCase().includes(term))
    .slice(0, 6);
  gameList.replaceChildren();
  if (!matches.length) {
    gameList.hidden = true;
    return;
  }
  matches.forEach(game => {
    const button = make('button', 'game-mention-option');
    button.type = 'button';
    const image = document.createElement('img');
    image.src = safeGameImage(game);
    image.alt = '';
    image.loading = 'lazy';
    button.append(image, make('span', '', game.name));
    button.addEventListener('click', () => {
      messageText.value = messageText.value.replace(/(?:^|\s)@[^\n]*$/, match[0].startsWith(' ') ? ` @${game.name}` : `@${game.name}`);
      selectedGame = game;
      renderGamePreview();
      gameList.hidden = true;
      messageText.focus();
    });
    gameList.appendChild(button);
  });
  gameList.hidden = false;
}

function renderGamePreview() {
  gamePreview.replaceChildren();
  if (!selectedGame) {
    gamePreview.hidden = true;
    return;
  }
  gamePreview.hidden = false;
  const image = document.createElement('img');
  image.src = safeGameImage(selectedGame);
  image.alt = '';
  image.loading = 'lazy';
  gamePreview.append(image, make('strong', '', `Game card: ${selectedGame.name}`));
  const remove = make('button', '', 'Remove');
  remove.type = 'button';
  remove.addEventListener('click', () => {
    selectedGame = undefined;
    renderGamePreview();
  });
  gamePreview.appendChild(remove);
}

async function sendMessage(event) {
  event.preventDefault();
  const text = messageText.value.trim();
  if (!text || !selectedConversationId || !selectedFriend) return;
  messageSend.disabled = true;
  try {
    const messageRef = doc(collection(db, 'privateConversations', selectedConversationId, 'messages'));
    await setDoc(messageRef, {
      senderUid: activeUser.uid,
      text,
      gameId: selectedGame ? String(selectedGame.id) : '',
      seenBy: [activeUser.uid],
      createdAt: serverTimestamp()
    });
    messageText.value = '';
    selectedGame = undefined;
    renderGamePreview();
    setStatus(messageStatus, 'Message sent.');
  } catch (error) {
    console.error('Could not send private message:', error);
    setStatus(messageStatus, 'Message could not be sent. Check your connection and friendship status.', true);
  } finally {
    messageSend.disabled = false;
  }
}

document.getElementById('friend-search-form').addEventListener('submit', event => {
  void sendFriendRequest(event);
});
document.querySelectorAll('[data-list-tab]').forEach(button => {
  button.addEventListener('click', () => selectTab(button.dataset.listTab));
});
messageText.addEventListener('input', showGameSuggestions);
messageForm.addEventListener('submit', event => { void sendMessage(event); });
document.getElementById('messages-tour-close').addEventListener('click', () => {
  document.getElementById('messages-tour').close();
  try { localStorage.setItem('pleyz_messages_tour_v1', 'seen'); } catch (error) {
    console.warn('Could not save messaging tour preference:', error);
  }
});
messageHead.addEventListener('click', event => {
  if (event.target.closest('a')) return;
  if (matchMedia('(max-width: 680px)').matches) {
    sidebar.dataset.hidden = 'false';
    main.dataset.hidden = 'true';
  }
});

try {
  await auth.authStateReady();
  activeUser = auth.currentUser;
  if (!activeUser || activeUser.isAnonymous) {
    setStatus(status, 'Sign in to use friends and private messages.', true);
    list.replaceChildren(make('a', 'social-button', 'Sign in to PleyZ'));
    list.querySelector('a').href = '/?signin=1';
  } else {
    const userRef = doc(db, 'users', activeUser.uid);
    let userSnapshot = await getDoc(userRef);
    const profile = userSnapshot.data() || {};
    const fallbackUsername = localStorage.getItem('nikunj_current_username')
      || activeUser.displayName
      || activeUser.email?.split('@')[0]
      || 'Player';
    try {
      await httpsCallable(
        getFunctions(app, 'asia-southeast1'), 'ensurePlayerProfile'
      )({
        username: profile.username || fallbackUsername,
        profileVisibility: profile.profileVisibility || 'public',
        allowFriendRequests: typeof profile.allowFriendRequests === 'boolean'
          ? profile.allowFriendRequests
          : (profile.profileVisibility || 'public') === 'public'
      });
    } catch (syncError) {
      console.warn('PleyZ profile sync will continue from existing account data:', syncError);
    }
    userSnapshot = await getDoc(userRef);
    accountUsername = userSnapshot.data()?.username || fallbackUsername;
    if (!accountUsername) throw new Error('Your PleyZ account username could not be resolved. Sign out and in again.');
    setStatus(status, `Signed in as ${accountUsername}. Friend requests are private to you.`);
    subscribeFriends();
    selectTab(currentTab);
    const requestedUsername = params.get('username');
    if (requestedUsername) document.getElementById('friend-username').value = requestedUsername;
    if (params.get('uid')) {
      document.getElementById('friend-username').disabled = true;
      document.getElementById('friend-username').placeholder = 'Private profile';
      document.querySelector('#friend-search-form button').textContent = 'Send request';
    }
    if (!localStorage.getItem('pleyz_messages_tour_v1')) {
      document.getElementById('messages-tour').showModal();
    }
    const friendUid = new URLSearchParams(location.search).get('friend');
    if (friendUid) {
      const friendSnapshot = await getDoc(doc(db, 'communityFriends', activeUser.uid, 'items', friendUid));
      if (friendSnapshot.exists()) void openConversation({ friendUid, ...friendSnapshot.data() });
    }
  }
} catch (error) {
  console.error('Could not initialize PleyZ messaging:', error);
  setStatus(status, error.message || 'Messaging could not be loaded. Please try again later.', true);
}

window.addEventListener('pagehide', () => {
  friendsUnsubscribe?.();
  requestsUnsubscribe?.();
  messagesUnsubscribe?.();
});
