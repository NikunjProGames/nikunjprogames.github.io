import { isAllowedGifUrl, sanitizeCommunityText } from './community-content.mjs';

const firebaseConfig = {
  apiKey: 'AIzaSyAZeHHIF2uOS-K5s6kZEffx-itN6xyxFk8',
  authDomain: 'pleyz-dd9f8.firebaseapp.com',
  projectId: 'pleyz-dd9f8',
  storageBucket: 'pleyz-dd9f8.firebasestorage.app',
  messagingSenderId: '386766168723',
  appId: '1:386766168723:web:bffbdec0ad82394f64a366',
  measurementId: 'G-HT57V3EZPP'
};
const communityAppName = 'PleyZCommunity';
const firebaseVersion = '12.17.1';
const chatCooldownMs = 5000;
const maxChatMessages = 40;
const maxReviews = 10;

let servicesPromise;

function getServices() {
  if (!servicesPromise) {
    servicesPromise = Promise.all([
      import(`https://www.gstatic.com/firebasejs/${firebaseVersion}/firebase-app.js`),
      import(`https://www.gstatic.com/firebasejs/${firebaseVersion}/firebase-auth.js`),
      import(`https://www.gstatic.com/firebasejs/${firebaseVersion}/firebase-firestore.js`)
    ]).then(([appModule, authModule, firestoreModule]) => {
      const { getApps, initializeApp } = appModule;
      const app = getApps().find(item => item.name === communityAppName)
        || initializeApp(firebaseConfig, communityAppName);
      return {
        auth: authModule.getAuth(app),
        authModule,
        firestoreModule,
        db: firestoreModule.getFirestore(app)
      };
    }).catch(error => {
      servicesPromise = undefined;
      throw error;
    });
  }
  return servicesPromise;
}

async function ensureGuest(services) {
  const { auth, authModule } = services;
  await auth.authStateReady();
  if (!auth.currentUser) await authModule.signInAnonymously(auth);
  if (!auth.currentUser) throw new Error('Guest sign-in did not complete.');
  return auth.currentUser;
}

function communityAlias() {
  const storageKey = 'pleyz_community_alias';
  try {
    const existing = localStorage.getItem(storageKey);
    if (existing && /^[A-Za-z0-9][A-Za-z0-9 _.-]{0,23}$/.test(existing)) return existing;
    const alias = `Player-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    localStorage.setItem(storageKey, alias);
    return alias;
  } catch (error) {
    console.warn('Could not save the community display name:', error);
    return `Player-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  }
}

function readableError(error) {
  if (error?.code === 'auth/operation-not-allowed') {
    return 'Guest access is not enabled for this project yet. Please try again later.';
  }
  if (error?.code === 'permission-denied') {
    return 'This action is blocked by the current community settings.';
  }
  return 'Could not complete that action right now. Please try again.';
}

function createStars(rating, label = 'Player rating') {
  const stars = document.createElement('span');
  stars.className = 'community-stars';
  stars.setAttribute('role', 'img');
  stars.setAttribute('aria-label', `${label}: ${rating} out of 5 stars`);
  stars.textContent = `${'★'.repeat(rating)}${'☆'.repeat(5 - rating)}`;
  return stars;
}

function createReviewCard(data) {
  const card = document.createElement('article');
  card.className = 'community-review';

  const meta = document.createElement('div');
  meta.className = 'community-review-meta';
  const alias = document.createElement('strong');
  alias.textContent = data.alias;
  const date = document.createElement('time');
  const timestamp = data.createdAt?.toDate?.();
  if (timestamp) {
    date.dateTime = timestamp.toISOString();
    date.textContent = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(timestamp);
  }
  meta.append(alias, createStars(data.rating), date);
  card.appendChild(meta);

  if (data.comment) {
    const comment = document.createElement('p');
    comment.textContent = data.comment;
    card.appendChild(comment);
  }
  return card;
}

async function loadFeaturedReview(db, gameId, root) {
  const { collection, getDocs, limit, orderBy, query } = (await getServices()).firestoreModule;
  const reviewQuery = query(
    collection(db, 'gameReviews', gameId, 'entries'),
    orderBy('createdAt', 'desc'),
    limit(1)
  );
  const snapshot = await getDocs(reviewQuery);
  const featured = root.querySelector('[data-featured-review]');
  const readMore = root.querySelector('[data-read-reviews]');
  featured.replaceChildren();
  readMore.disabled = false;

  if (snapshot.empty) {
    const empty = document.createElement('p');
    empty.className = 'community-status';
    empty.textContent = 'Be the first to rate this game.';
    featured.appendChild(empty);
    readMore.hidden = true;
    return;
  }

  featured.appendChild(createReviewCard(snapshot.docs[0].data()));
  readMore.hidden = false;
}

async function loadMoreReviews(db, gameId, root, cursor) {
  const { collection, getDocs, limit, orderBy, query, startAfter } = (await getServices()).firestoreModule;
  const list = root.querySelector('[data-review-list]');
  const loadMore = root.querySelector('[data-load-more-reviews]');
  const constraints = [
    orderBy('createdAt', 'desc'),
    ...(cursor ? [startAfter(cursor)] : []),
    limit(maxReviews)
  ];
  const reviewQuery = query(collection(db, 'gameReviews', gameId, 'entries'), ...constraints);
  const snapshot = await getDocs(reviewQuery);
  snapshot.docs.forEach(review => list.appendChild(createReviewCard(review.data())));
  list.hidden = false;
  loadMore.hidden = snapshot.size < maxReviews;
  return snapshot.docs.at(-1) || cursor;
}

function createRulesDialog() {
  const dialog = document.createElement('dialog');
  dialog.className = 'community-rules-dialog';
  dialog.setAttribute('aria-labelledby', 'community-rules-title');
  dialog.innerHTML = `
    <div class="community-rules-dialog-body">
      <p class="community-kicker">Before you join</p>
      <h2 id="community-rules-title">Keep the game chat friendly</h2>
      <ul>
        <li>Be respectful. No threats, harassment, hate, sexual content, or spam.</li>
        <li>Selected profanity is masked before posting; filter evasion is not allowed.</li>
        <li>Never share personal details, passwords, contact information, or location.</li>
        <li>Use Report for rule-breaking content. Chat is public and not continuously monitored.</li>
      </ul>
      <p>Your messages and guest display name are public. GIFs load directly from Tenor or GIPHY.</p>
      <div class="community-actions">
        <button class="btn primary compact" type="button" value="accept" data-rules-accept>I understand</button>
        <button class="btn compact" type="button" value="cancel" data-rules-cancel>Not now</button>
      </div>
    </div>`;
  return dialog;
}

function renderChatMessages(snapshot, container, currentUid, gameId, db, status) {
  let blockedUids = [];
  try {
    blockedUids = JSON.parse(localStorage.getItem(`pleyz_chat_blocked_${currentUid}`) || '[]');
    if (!Array.isArray(blockedUids)) blockedUids = [];
  } catch (error) {
    console.warn('Could not load blocked chat users:', error);
  }

  container.replaceChildren();
  const messages = snapshot.docs
    .filter(message => !blockedUids.includes(message.data().uid))
    .reverse();

  for (const message of messages) {
    const data = message.data();
    const item = document.createElement('article');
    item.className = 'community-chat-message';
    const header = document.createElement('div');
    header.className = 'community-chat-message-meta';
    const alias = document.createElement('strong');
    alias.textContent = data.alias;
    const timestamp = document.createElement('time');
    const date = data.createdAt?.toDate?.();
    if (date) {
      timestamp.dateTime = date.toISOString();
      timestamp.textContent = new Intl.DateTimeFormat(undefined, {
        hour: 'numeric',
        minute: '2-digit'
      }).format(date);
    }
    header.append(alias, timestamp);
    item.appendChild(header);

    if (data.text) {
      const text = document.createElement('p');
      text.textContent = data.text;
      item.appendChild(text);
    }
    if (data.gifUrl && isAllowedGifUrl(data.gifUrl)) {
      const image = document.createElement('img');
      image.className = 'community-chat-gif-preview';
      image.src = data.gifUrl;
      image.alt = 'Animated GIF';
      image.loading = 'lazy';
      image.decoding = 'async';
      image.referrerPolicy = 'no-referrer';
      item.appendChild(image);
    }

    const controls = document.createElement('div');
    controls.className = 'community-chat-message-controls';
    if (data.uid !== currentUid) {
      const report = document.createElement('button');
      report.type = 'button';
      report.textContent = 'Report';
      report.addEventListener('click', async () => {
        report.disabled = true;
        try {
          const { doc, serverTimestamp, setDoc } = (await getServices()).firestoreModule;
          const reportRef = doc(db, 'gameCommunityReports', `${currentUid}_${message.id}`);
          await setDoc(reportRef, {
            reporterUid: currentUid,
            targetUid: data.uid,
            gameId,
            messageId: message.id,
            reason: 'community-guidelines',
            createdAt: serverTimestamp()
          });
          status.textContent = 'Report recorded for review.';
        } catch (error) {
          report.disabled = false;
          console.error('Could not report this community message:', error);
          status.textContent = readableError(error);
        }
      });
      controls.appendChild(report);

      const block = document.createElement('button');
      block.type = 'button';
      block.textContent = 'Block';
      block.addEventListener('click', () => {
        try {
          const nextBlocked = [...new Set([...blockedUids, data.uid])];
          localStorage.setItem(`pleyz_chat_blocked_${currentUid}`, JSON.stringify(nextBlocked));
          blockedUids = nextBlocked;
          item.remove();
          status.textContent = `${data.alias} is hidden on this device.`;
        } catch (error) {
          console.error('Could not save the blocked chat user:', error);
          status.textContent = 'Could not save the block on this device.';
        }
      });
      controls.appendChild(block);
    }
    item.appendChild(controls);
    container.appendChild(item);
  }
  container.scrollTop = container.scrollHeight;
}

export function initializeGameCommunity({ root, gameId }) {
  const reviewStatus = root.querySelector('[data-review-status]');
  const formStatus = root.querySelector('[data-review-form-status]');
  const chatStatus = root.querySelector('[data-chat-status]');
  let services;
  let activeUser;
  let unsubscribeMessages;
  let reviewCursor;
  let selectedRating = 0;
  let chatStartPromise;
  let openingChat = false;
  let chatOpen = false;
  let chatGeneration = 0;
  const reviewForm = root.querySelector('[data-review-form]');
  const chat = root.querySelector('[data-game-chat]');
  const chatButton = root.querySelector('[data-open-game-chat]');
  const chatText = root.querySelector('[data-chat-form]').elements.message;
  const chatGif = root.querySelector('[data-chat-form]').elements.gif;
  const reviewText = reviewForm.elements.comment;
  const reviewAlias = reviewForm.elements.alias;
  const ratingButtons = root.querySelector('[data-rating-stars]');

  const showError = (element, error) => {
    console.error('Game community operation failed:', error);
    element.textContent = readableError(error);
  };

  const openRules = () => new Promise(resolve => {
    const dialog = createRulesDialog();
    root.appendChild(dialog);
    dialog.querySelector('[data-rules-accept]').addEventListener('click', () => {
      try {
        localStorage.setItem('pleyz_community_rules_v1', 'accepted');
      } catch (error) {
        console.warn('Could not save community rules acknowledgement:', error);
      }
      dialog.close('accept');
    });
    dialog.querySelector('[data-rules-cancel]').addEventListener('click', () => dialog.close('cancel'));
    dialog.addEventListener('close', () => {
      const accepted = dialog.returnValue === 'accept';
      dialog.remove();
      resolve(accepted);
    }, { once: true });
    dialog.showModal();
  });

  const startChat = () => {
    chatOpen = true;
    if (unsubscribeMessages) return Promise.resolve();
    if (chatStartPromise) return chatStartPromise;
    const generation = ++chatGeneration;
    let pending;
    pending = (async () => {
      chatStatus.textContent = 'Connecting to the public room…';
      try {
        services ||= await getServices();
        const user = await ensureGuest(services);
        if (!chatOpen || generation !== chatGeneration) return;
        activeUser = user;
        const { collection, limit, onSnapshot, orderBy, query } = services.firestoreModule;
        const messagesQuery = query(
          collection(services.db, 'gameChats', gameId, 'messages'),
          orderBy('createdAt', 'desc'),
          limit(maxChatMessages)
        );
        unsubscribeMessages = onSnapshot(messagesQuery, snapshot => {
          if (!chatOpen || generation !== chatGeneration) return;
          renderChatMessages(
            snapshot,
            root.querySelector('[data-chat-messages]'),
            activeUser.uid,
            gameId,
            services.db,
            chatStatus
          );
          chatStatus.textContent = snapshot.empty ? 'You’re first here. Say hello!' : '';
        }, error => {
          showError(chatStatus, error);
          stopChat();
        });
      } catch (error) {
        if (chatOpen && generation === chatGeneration) showError(chatStatus, error);
      }
    })().finally(() => {
      if (chatStartPromise === pending) chatStartPromise = null;
      if (chatOpen && generation !== chatGeneration && !unsubscribeMessages && !chatStartPromise) {
        void startChat();
      }
    });
    chatStartPromise = pending;
    return pending;
  };

  function stopChat() {
    chatOpen = false;
    chatGeneration += 1;
    unsubscribeMessages?.();
    unsubscribeMessages = undefined;
    chatStartPromise = null;
  }

  const openChat = async () => {
    if (chat.hidden || openingChat) return;
    openingChat = true;
    try {
      let accepted = false;
      try {
        accepted = localStorage.getItem('pleyz_community_rules_v1') === 'accepted';
      } catch (error) {
        console.warn('Could not read community rules acknowledgement:', error);
      }
      if (!accepted && !(await openRules())) {
        chat.hidden = true;
        chatButton.setAttribute('aria-expanded', 'false');
        return;
      }
      if (chat.hidden) return;
      await startChat();
    } finally {
      openingChat = false;
    }
  };

  root.addEventListener('pleyz:open-game-chat', openChat);
  root.addEventListener('pleyz:close-game-chat', stopChat);
  window.addEventListener('pagehide', stopChat, { once: true });

  const loadPreview = async () => {
    reviewStatus.textContent = 'Loading the latest review…';
    try {
      services ||= await getServices();
      await loadFeaturedReview(services.db, gameId, root);
    } catch (error) {
      showError(reviewStatus, error);
    }
  };
  loadPreview();

  root.addEventListener('pleyz:write-review', async () => {
    try {
      services ||= await getServices();
      activeUser = await ensureGuest(services);
      const { doc, getDoc } = services.firestoreModule;
      const reviewRef = doc(services.db, 'gameReviews', gameId, 'entries', activeUser.uid);
      const existing = await getDoc(reviewRef);
      const data = existing.data();
      reviewAlias.value = data?.alias || communityAlias();
      reviewText.value = data?.comment || '';
      selectedRating = data?.rating || 0;
      [...ratingButtons.children].forEach((button, index) => {
        button.setAttribute('aria-pressed', String(index + 1 === selectedRating));
      });
      formStatus.textContent = '';
      reviewForm.hidden = false;
      reviewAlias.focus();
    } catch (error) {
      showError(formStatus, error);
    }
  });

  root.querySelector('[data-cancel-review]').addEventListener('click', () => {
    reviewForm.hidden = true;
  });

  for (let rating = 1; rating <= 5; rating += 1) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = '★';
    button.setAttribute('aria-label', `Rate ${rating} out of 5 stars`);
    button.setAttribute('aria-pressed', 'false');
    button.addEventListener('click', () => {
      selectedRating = rating;
      [...ratingButtons.children].forEach((star, index) => {
        star.setAttribute('aria-pressed', String(index + 1 === selectedRating));
      });
    });
    ratingButtons.appendChild(button);
  }

  root.addEventListener('pleyz:read-reviews', async () => {
    const button = root.querySelector('[data-read-reviews]');
    button.disabled = true;
    try {
      services ||= await getServices();
      const list = root.querySelector('[data-review-list]');
      list.replaceChildren();
      reviewCursor = await loadMoreReviews(services.db, gameId, root);
      button.hidden = true;
    } catch (error) {
      showError(reviewStatus, error);
    } finally {
      button.disabled = false;
    }
  });

  root.addEventListener('pleyz:load-more-reviews', async () => {
    const button = root.querySelector('[data-load-more-reviews]');
    button.disabled = true;
    try {
      services ||= await getServices();
      reviewCursor = await loadMoreReviews(services.db, gameId, root, reviewCursor);
    } catch (error) {
      showError(reviewStatus, error);
    } finally {
      button.disabled = false;
    }
  });

  reviewForm.addEventListener('submit', async event => {
    event.preventDefault();
    formStatus.textContent = 'Posting your review…';
    try {
      services ||= await getServices();
      activeUser = await ensureGuest(services);
      const { doc, getDoc, serverTimestamp, setDoc } = services.firestoreModule;
      const reviewRef = doc(services.db, 'gameReviews', gameId, 'entries', activeUser.uid);
      const previous = await getDoc(reviewRef);
      const alias = reviewAlias.value.trim();
      const comment = sanitizeCommunityText(reviewText.value.trim()).slice(0, 500);
      if (!/^[A-Za-z0-9][A-Za-z0-9 _.-]{0,23}$/.test(alias)) {
        throw new Error('Use 1–24 letters, numbers, spaces, dots, dashes, or underscores for your display name.');
      }
      if (!selectedRating) throw new Error('Choose a star rating before posting.');
      await setDoc(reviewRef, {
        alias,
        rating: selectedRating,
        comment,
        createdAt: previous.exists() ? previous.data().createdAt : serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      try {
        localStorage.setItem('pleyz_community_alias', alias);
      } catch (error) {
        console.warn('Could not save the community display name:', error);
      }
      formStatus.textContent = 'Your review is public. Thanks for sharing!';
      reviewForm.hidden = true;
      const list = root.querySelector('[data-review-list]');
      list.hidden = true;
      list.replaceChildren();
      reviewCursor = undefined;
      root.querySelector('[data-load-more-reviews]').hidden = true;
      const readMore = root.querySelector('[data-read-reviews]');
      readMore.textContent = 'Read more';
      readMore.disabled = false;
      await loadPreview();
    } catch (error) {
      if (error?.message?.startsWith('Use ') || error?.message?.startsWith('Choose ')) {
        formStatus.textContent = error.message;
      } else {
        showError(formStatus, error);
      }
    }
  });

  root.querySelector('[data-chat-form]').addEventListener('submit', async event => {
    event.preventDefault();
    chatStatus.textContent = 'Sending…';
    const message = sanitizeCommunityText(chatText.value.trim());
    const gifUrl = chatGif.value.trim();
    if (!message && !gifUrl) {
      chatStatus.textContent = 'Write a message or add a GIF link.';
      return;
    }
    if (gifUrl && !isAllowedGifUrl(gifUrl)) {
      chatStatus.textContent = 'Use a direct HTTPS GIF URL from Tenor or GIPHY.';
      return;
    }

    try {
      services ||= await getServices();
      activeUser = await ensureGuest(services);
      const { collection, doc, runTransaction, serverTimestamp } = services.firestoreModule;
      const messageRef = doc(collection(services.db, 'gameChats', gameId, 'messages'));
      const rateRef = doc(services.db, 'communityRateLimits', activeUser.uid);
      await runTransaction(services.db, async transaction => {
        const rateSnapshot = await transaction.get(rateRef);
        const previousTime = rateSnapshot.data()?.updatedAt?.toMillis?.() || 0;
        if (Date.now() - previousTime < chatCooldownMs) {
          throw new Error('Please wait a few seconds before sending another message.');
        }
        transaction.set(messageRef, {
          uid: activeUser.uid,
          alias: communityAlias(),
          text: message,
          gifUrl,
          createdAt: serverTimestamp()
        });
        transaction.set(rateRef, {
          gameId,
          messageId: messageRef.id,
          updatedAt: serverTimestamp()
        });
      });
      chatText.value = '';
      chatGif.value = '';
      chatStatus.textContent = 'Message sent.';
    } catch (error) {
      if (error?.message?.startsWith('Please wait ')) {
        chatStatus.textContent = error.message;
      } else {
        showError(chatStatus, error);
      }
    }
  });
}
