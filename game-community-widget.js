import {
  communityGameId,
  isAllowedGifFile,
  isAllowedGifUrl,
  isValidCommunityAlias,
  sanitizeCommunityText
} from './community-content.mjs';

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
const gifUrls = new Map();
let servicesPromise;
let storageModulePromise;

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
        app,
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

async function getStorageServices(services) {
  storageModulePromise ||= Promise.all([
    import(`https://www.gstatic.com/firebasejs/${firebaseVersion}/firebase-storage.js`),
    services
  ]).then(([storageModule, activeServices]) => ({
    storageModule,
    storage: storageModule.getStorage(activeServices.app)
  })).catch(error => {
    storageModulePromise = undefined;
    throw error;
  });
  return storageModulePromise;
}

async function ensureGuest(services) {
  const { auth, authModule } = services;
  await auth.authStateReady();
  if (!auth.currentUser) await authModule.signInAnonymously(auth);
  if (!auth.currentUser) throw new Error('Guest sign-in did not complete.');
  return auth.currentUser;
}

function communityAlias() {
  try {
    const alias = localStorage.getItem('pleyz_community_alias');
    if (isValidCommunityAlias(alias)) return alias.trim();
  } catch (error) {
    console.warn('Could not read the community display name:', error);
  }
  return `Player-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
}

function readableError(error, operation) {
  const code = error?.code || 'unknown';
  const detail = error?.message ? ` (${error.message})` : '';
  if (code === 'auth/operation-not-allowed' || code === 'auth/admin-restricted-operation') {
    return 'Guest sign-in is disabled in Firebase Authentication. Enable Anonymous sign-in in the Firebase Console.';
  }
  if (code === 'permission-denied') {
    return `Firestore denied this ${operation}. Publish the updated Firestore rules for PleyZ, then try again.${detail}`;
  }
  if (code === 'storage/unauthorized') {
    return 'Firebase Storage denied the GIF. Enable Storage and publish its rules for PleyZ.';
  }
  if (code === 'storage/bucket-not-found') {
    return 'GIF uploads are not configured yet. Create the Firebase Storage bucket, then publish its rules.';
  }
  if (code === 'failed-precondition') {
    return `Firebase requires a configuration change before it can ${operation}. Check the browser console for details.${detail}`;
  }
  if (code === 'storage/object-not-found') {
    return 'That GIF upload could not be found. Choose it again and resend.';
  }
  if (code === 'unavailable' || code === 'auth/network-request-failed') {
    return `A network problem stopped Firebase from completing this ${operation}. Check your connection and retry.${detail}`;
  }
  return `Could not ${operation}. Firebase returned ${code}${detail}`;
}

function setStatus(element, message, kind = '') {
  element.textContent = message;
  element.dataset.state = kind;
}

function makeButton(label, className = '') {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.textContent = label;
  return button;
}

function makeReviewCard(data) {
  const card = document.createElement('article');
  card.className = 'pleyz-community-review';
  const meta = document.createElement('div');
  meta.className = 'pleyz-community-review-meta';
  const alias = document.createElement('strong');
  alias.textContent = data.alias;
  const rating = document.createElement('span');
  rating.className = 'pleyz-community-stars';
  rating.setAttribute('role', 'img');
  rating.setAttribute('aria-label', `${data.rating} out of 5 stars`);
  rating.textContent = `${'★'.repeat(data.rating)}${'☆'.repeat(5 - data.rating)}`;
  const time = document.createElement('time');
  const createdAt = data.createdAt?.toDate?.();
  if (createdAt) {
    time.dateTime = createdAt.toISOString();
    time.textContent = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(createdAt);
  }
  meta.append(alias, rating, time);
  card.appendChild(meta);
  if (data.comment) {
    const comment = document.createElement('p');
    comment.textContent = data.comment;
    card.appendChild(comment);
  }
  return card;
}

async function loadFeaturedReview(services, gameId, root) {
  const { collection, getDocs, limit, orderBy, query } = services.firestoreModule;
  const reviewQuery = query(
    collection(services.db, 'gameReviews', gameId, 'entries'),
    orderBy('createdAt', 'desc'),
    limit(1)
  );
  const snapshot = await getDocs(reviewQuery);
  const featured = root.querySelector('[data-featured-review]');
  const readMore = root.querySelector('[data-read-reviews]');
  featured.replaceChildren();
  if (snapshot.empty) {
    const empty = document.createElement('p');
    empty.className = 'pleyz-community-empty';
    empty.textContent = 'Be the first to rate this game.';
    featured.appendChild(empty);
    readMore.hidden = true;
    return;
  }
  featured.appendChild(makeReviewCard(snapshot.docs[0].data()));
  readMore.hidden = false;
}

async function loadMoreReviews(services, gameId, root, cursor) {
  const { collection, getDocs, limit, orderBy, query, startAfter } = services.firestoreModule;
  const list = root.querySelector('[data-review-list]');
  const loadMore = root.querySelector('[data-load-more-reviews]');
  const constraints = [
    orderBy('createdAt', 'desc'),
    ...(cursor ? [startAfter(cursor)] : []),
    limit(maxReviews)
  ];
  const snapshot = await getDocs(query(
    collection(services.db, 'gameReviews', gameId, 'entries'),
    ...constraints
  ));
  snapshot.docs.forEach(review => list.appendChild(makeReviewCard(review.data())));
  list.hidden = false;
  loadMore.hidden = snapshot.size < maxReviews;
  return snapshot.docs.at(-1) || cursor;
}

function createRulesDialog(root) {
  const dialog = document.createElement('dialog');
  dialog.className = 'pleyz-community-rules-dialog';
  dialog.innerHTML = `
    <div class="pleyz-community-dialog-body">
      <p class="pleyz-community-eyebrow">Before you join</p>
      <h2>Keep the game chat friendly</h2>
      <ul>
        <li>Be respectful. No threats, harassment, hate, sexual content, or spam.</li>
        <li>Selected profanity is masked before posting; filter evasion is not allowed.</li>
        <li>Never share personal details, passwords, contact information, or location.</li>
        <li>Use Report for rule-breaking content. Chat is public and not continuously monitored.</li>
      </ul>
      <p>Your display name and messages are public. GIFs you attach are uploaded to PleyZ's Firebase Storage.</p>
      <div class="pleyz-community-dialog-actions">
        <button class="pleyz-community-send" type="button" data-rules-accept>I understand</button>
        <button class="pleyz-community-secondary" type="button" data-rules-cancel>Not now</button>
      </div>
    </div>`;
  const host = root.nodeType === Node.DOCUMENT_NODE ? root.body : root;
  host.appendChild(dialog);
  return dialog;
}

function mountMarkup(root, actionBar, contentRoot) {
  const style = document.createElement('link');
  style.rel = 'stylesheet';
  style.href = '/game-community.css?v=20261129';
  document.head.appendChild(style);

  const chatButton = makeButton('Game chat', 'pleyz-community-open');
  chatButton.setAttribute('aria-label', 'Jump to the game chat below');
  chatButton.setAttribute('aria-controls', 'pleyz-community-chat');
  const fullscreen = [...actionBar.querySelectorAll('button, a')].find(button => (
    button.matches('[data-fullscreen]')
    || /full\s*screen/i.test(button.textContent)
    || /toggleGameFullscreen/.test(button.getAttribute('onclick') || '')
  ));
  if (fullscreen) fullscreen.insertAdjacentElement('afterend', chatButton);
  else actionBar.appendChild(chatButton);

  const reviews = document.createElement('section');
  reviews.className = 'pleyz-community-card';
  reviews.setAttribute('aria-labelledby', 'pleyz-community-reviews-heading');
  reviews.innerHTML = `
    <header class="pleyz-community-card-heading">
      <div>
        <p class="pleyz-community-eyebrow">PLAYERS’ CORNER</p>
        <h2 id="pleyz-community-reviews-heading">Ratings &amp; reviews</h2>
        <p>Share a quick rating and help the next player decide.</p>
      </div>
      <button class="pleyz-community-secondary" type="button" data-write-review>Write a review</button>
    </header>
    <div class="pleyz-community-featured" data-featured-review>
      <p class="pleyz-community-status" data-review-status role="status" aria-live="polite">Loading player reviews…</p>
    </div>
    <button class="pleyz-community-secondary" type="button" data-read-reviews hidden>Read more reviews</button>
    <form class="pleyz-community-review-form" data-review-form hidden>
      <label>Display name<input name="alias" maxlength="24" autocomplete="nickname" required></label>
      <fieldset>
        <legend>Your rating</legend>
        <div class="pleyz-community-rating" data-rating-stars role="group" aria-label="Choose one to five stars"></div>
      </fieldset>
      <label>Your comment <span>(optional, up to 500 characters)</span><textarea name="comment" maxlength="500" rows="3" placeholder="What did you enjoy?"></textarea></label>
      <div class="pleyz-community-form-actions">
        <button class="pleyz-community-send" type="submit">Post review</button>
        <button class="pleyz-community-secondary" type="button" data-cancel-review>Cancel</button>
      </div>
      <p class="pleyz-community-status" data-review-form-status role="status" aria-live="polite"></p>
    </form>
    <div class="pleyz-community-review-list" data-review-list hidden></div>
    <button class="pleyz-community-secondary" type="button" data-load-more-reviews hidden>Load more</button>`;

  const chat = document.createElement('section');
  chat.className = 'pleyz-community-card pleyz-community-chat';
  chat.id = 'pleyz-community-chat';
  chat.setAttribute('aria-labelledby', 'pleyz-community-chat-heading');
  chat.innerHTML = `
    <header class="pleyz-community-chat-heading">
      <div class="pleyz-community-chat-title">
        <span class="pleyz-community-chat-mark" aria-hidden="true">✦</span>
        <div>
          <p class="pleyz-community-eyebrow">PLAY TOGETHER</p>
          <h2 id="pleyz-community-chat-heading">Game chat</h2>
          <p>This room is public. Be kind to each other.</p>
        </div>
      </div>
    </header>
    <details class="pleyz-community-rules" open>
      <summary>Chat rules &amp; safety</summary>
      <p>Keep it friendly. No harassment, hate, sexual content, spam, or personal information. Selected profanity is filtered, but chat is not continuously monitored. Use Report or Block if needed.</p>
    </details>
    <div class="pleyz-community-conversation" data-chat-messages aria-live="polite" aria-label="Game chat messages"></div>
    <form class="pleyz-community-composer" data-chat-form>
      <label class="pleyz-community-sr-only" for="pleyz-community-message">Write a message</label>
      <textarea id="pleyz-community-message" name="message" maxlength="280" rows="2" placeholder="Send a friendly message…" autocomplete="off"></textarea>
      <div class="pleyz-community-gif-preview" data-gif-preview hidden>
        <img alt="Selected GIF preview">
        <button class="pleyz-community-icon-button" type="button" data-remove-gif aria-label="Remove selected GIF">×</button>
      </div>
      <div class="pleyz-community-compose-tools">
        <label class="pleyz-community-gif-picker">
          <input type="file" name="gif" accept="image/gif,.gif" data-gif-input>
          <span aria-hidden="true">GIF</span>
          <span>Add a GIF</span>
        </label>
        <span class="pleyz-community-compose-note">GIF up to 5 MB</span>
      </div>
      <button class="pleyz-community-send pleyz-community-send-message" type="submit">
        <span>Send message</span><span aria-hidden="true">↗</span>
      </button>
      <p class="pleyz-community-status" data-chat-status role="status" aria-live="polite"></p>
    </form>`;

  actionBar.dataset.pleyzCommunityMounted = 'true';
  const gameContent = contentRoot
    || root.querySelector('#pleyz-standard-game .game-primary')
    || root.querySelector('.game-primary')
    || root.querySelector('.game-shell')
    || actionBar.parentElement;
  gameContent.append(reviews, chat);
  return { chat, chatButton, reviews };
}

function renderChatMessages(snapshot, container, currentUid, gameId, services, status, firstRender) {
  let blockedUids = [];
  try {
    blockedUids = JSON.parse(localStorage.getItem(`pleyz_chat_blocked_${currentUid}`) || '[]');
    if (!Array.isArray(blockedUids)) blockedUids = [];
  } catch (error) {
    console.warn('Could not load blocked chat users:', error);
  }

  const wasNearBottom = container.scrollHeight - container.scrollTop - container.clientHeight < 72;
  container.replaceChildren();
  const messages = snapshot.docs
    .filter(message => !blockedUids.includes(message.data().uid))
    .reverse();

  if (messages.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'pleyz-community-chat-empty';
    empty.textContent = snapshot.empty ? 'You’re first here. Say hello!' : 'No messages from this room are showing.';
    container.appendChild(empty);
  }

  for (const message of messages) {
    const data = message.data();
    const item = document.createElement('article');
    item.className = `pleyz-community-message${data.uid === currentUid ? ' is-own' : ''}`;
    const bubble = document.createElement('div');
    bubble.className = 'pleyz-community-message-bubble';
    const header = document.createElement('div');
    header.className = 'pleyz-community-message-meta';
    const alias = document.createElement('strong');
    alias.textContent = data.uid === currentUid ? 'You' : data.alias;
    const timestamp = document.createElement('time');
    const date = data.createdAt?.toDate?.();
    if (date) {
      timestamp.dateTime = date.toISOString();
      timestamp.textContent = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(date);
    }
    header.append(alias, timestamp);
    bubble.appendChild(header);
    if (data.text) {
      const text = document.createElement('p');
      text.textContent = data.text;
      bubble.appendChild(text);
    }
    item.appendChild(bubble);
    container.appendChild(item);

    const gifPath = data.gifPath;
    const oldGifUrl = isAllowedGifUrl(data.gifUrl) ? data.gifUrl : '';
    if (gifPath || oldGifUrl) {
      const image = document.createElement('img');
      image.className = 'pleyz-community-message-gif';
      image.alt = 'GIF shared in chat';
      image.loading = 'lazy';
      image.decoding = 'async';
      image.referrerPolicy = 'no-referrer';
      item.appendChild(image);
      const loadImage = gifPath
        ? (async () => {
          if (!gifUrls.has(gifPath)) {
            const { storage, storageModule } = await getStorageServices(services);
            gifUrls.set(gifPath, await storageModule.getDownloadURL(storageModule.ref(storage, gifPath)));
          }
          return gifUrls.get(gifPath);
        })()
        : Promise.resolve(oldGifUrl);
      loadImage.then(url => {
        if (item.isConnected && url) image.src = url;
      }).catch(error => {
        console.warn('Could not load a community GIF:', error);
        image.remove();
      });
    }

    if (data.uid !== currentUid) {
      const controls = document.createElement('div');
      controls.className = 'pleyz-community-message-controls';
      const report = makeButton('Report');
      report.addEventListener('click', async () => {
        report.disabled = true;
        try {
          const { doc, serverTimestamp, setDoc } = services.firestoreModule;
          await setDoc(doc(services.db, 'gameCommunityReports', `${currentUid}_${message.id}`), {
            reporterUid: currentUid,
            targetUid: data.uid,
            gameId,
            messageId: message.id,
            reason: 'community-guidelines',
            createdAt: serverTimestamp()
          });
          setStatus(status, 'Report recorded for moderation.');
        } catch (error) {
          report.disabled = false;
          console.error('Could not report this community message:', error);
          setStatus(status, readableError(error, 'report'), 'error');
        }
      });
      const block = makeButton('Block');
      block.addEventListener('click', () => {
        try {
          blockedUids = [...new Set([...blockedUids, data.uid])];
          localStorage.setItem(`pleyz_chat_blocked_${currentUid}`, JSON.stringify(blockedUids));
          item.remove();
          setStatus(status, `${data.alias} is hidden on this device.`);
        } catch (error) {
          console.error('Could not save the blocked chat user:', error);
          setStatus(status, 'Could not save the block on this device.', 'error');
        }
      });
      controls.append(report, block);
      item.appendChild(controls);
    }
  }
  if (firstRender || wasNearBottom) container.scrollTop = container.scrollHeight;
}

function initializeCommunity({ root, gameId, actionBar, elements }) {
  const { chat, chatButton, reviews } = elements;
  const reviewStatus = root.querySelector('[data-review-status]');
  const formStatus = root.querySelector('[data-review-form-status]');
  const chatStatus = root.querySelector('[data-chat-status]');
  const reviewForm = root.querySelector('[data-review-form]');
  const reviewText = reviewForm.elements.comment;
  const reviewAlias = reviewForm.elements.alias;
  const ratingButtons = root.querySelector('[data-rating-stars]');
  const chatForm = root.querySelector('[data-chat-form]');
  const chatText = chatForm.elements.message;
  const gifInput = chatForm.elements.gif;
  const gifPreview = root.querySelector('[data-gif-preview]');
  const gifPreviewImage = gifPreview.querySelector('img');
  const conversation = root.querySelector('[data-chat-messages]');
  const reviewList = root.querySelector('[data-review-list]');
  const loadMoreButton = root.querySelector('[data-load-more-reviews]');
  let services;
  let activeUser;
  let unsubscribeMessages;
  let reviewCursor;
  let selectedRating = 0;
  let openingChat = false;
  let chatStartPromise;
  let chatOpen = false;
  let chatGeneration = 0;
  let firstChatSnapshot = true;
  let selectedGif;
  let selectedGifUrl;

  const showError = (element, error, operation) => {
    console.error(`Could not ${operation}:`, error);
    setStatus(element, readableError(error, operation), 'error');
  };
  const getCurrentServices = async () => {
    services ||= await getServices();
    return services;
  };
  const loadPreview = async () => {
    setStatus(reviewStatus, 'Loading player reviews…');
    try {
      await loadFeaturedReview(await getCurrentServices(), gameId, root);
      reviewStatus.textContent = '';
    } catch (error) {
      showError(reviewStatus, error, 'load player reviews');
    }
  };
  const openRules = () => new Promise(resolve => {
    const dialog = createRulesDialog(root);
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

  const stopChat = () => {
    chatOpen = false;
    chatGeneration += 1;
    unsubscribeMessages?.();
    unsubscribeMessages = undefined;
    chatStartPromise = null;
  };
  const startChat = () => {
    chatOpen = true;
    if (unsubscribeMessages) return Promise.resolve();
    if (chatStartPromise) return chatStartPromise;
    const generation = ++chatGeneration;
    let pending;
    pending = (async () => {
      setStatus(chatStatus, 'Connecting to the room…');
      try {
        const activeServices = await getCurrentServices();
        const user = await ensureGuest(activeServices);
        if (!chatOpen || generation !== chatGeneration) return;
        activeUser = user;
        firstChatSnapshot = true;
        const { collection, limit, onSnapshot, orderBy, query } = activeServices.firestoreModule;
        const messagesQuery = query(
          collection(activeServices.db, 'gameChats', gameId, 'messages'),
          orderBy('createdAt', 'desc'),
          limit(maxChatMessages)
        );
        unsubscribeMessages = onSnapshot(messagesQuery, snapshot => {
          if (!chatOpen || generation !== chatGeneration) return;
          renderChatMessages(snapshot, conversation, activeUser.uid, gameId, activeServices, chatStatus, firstChatSnapshot);
          firstChatSnapshot = false;
          if (snapshot.empty) setStatus(chatStatus, 'You’re first here. Say hello!');
          else if (chatStatus.dataset.state !== 'error') setStatus(chatStatus, '');
        }, error => {
          showError(chatStatus, error, 'load chat messages');
          stopChat();
        });
      } catch (error) {
        if (chatOpen && generation === chatGeneration) showError(chatStatus, error, 'open chat');
      }
    })().finally(() => {
      if (chatStartPromise === pending) chatStartPromise = null;
      if (chatOpen && generation !== chatGeneration && !unsubscribeMessages && !chatStartPromise) void startChat();
    });
    chatStartPromise = pending;
    return pending;
  };

  const rulesAccepted = () => {
    try {
      return localStorage.getItem('pleyz_community_rules_v1') === 'accepted';
    } catch (error) {
      console.warn('Could not read community rules acknowledgement:', error);
      return false;
    }
  };
  const acceptRulesIfNeeded = async () => {
    if (rulesAccepted()) return true;
    const accepted = await openRules();
    return accepted;
  };
  const joinChat = async () => {
    if (openingChat) return;
    openingChat = true;
    try {
      if (await acceptRulesIfNeeded()) await startChat();
      else setStatus(chatStatus, 'Accept the chat rules before joining.');
    } finally {
      openingChat = false;
    }
  };
  chatButton.addEventListener('click', () => {
    chat.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'nearest' });
  });
  chatText.addEventListener('focus', () => { void joinChat(); });
  window.addEventListener('pagehide', stopChat);
  if ('IntersectionObserver' in window) {
    const chatObserver = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting) && rulesAccepted()) void startChat();
      else if (!entries.some(entry => entry.isIntersecting)) stopChat();
    }, { rootMargin: '180px' });
    chatObserver.observe(chat);
  }
  if ('IntersectionObserver' in window) {
    const reviewObserver = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      reviewObserver.disconnect();
      void loadPreview();
    }, { rootMargin: '240px' });
    reviewObserver.observe(reviews);
  } else {
    void loadPreview();
  }

  root.querySelector('[data-write-review]').addEventListener('click', async () => {
    setStatus(formStatus, '');
    try {
      const activeServices = await getCurrentServices();
      activeUser = await ensureGuest(activeServices);
      const { doc, getDoc } = activeServices.firestoreModule;
      const reviewRef = doc(activeServices.db, 'gameReviews', gameId, 'entries', activeUser.uid);
      const existing = await getDoc(reviewRef);
      const data = existing.data();
      reviewAlias.value = data?.alias || communityAlias();
      reviewText.value = data?.comment || '';
      selectedRating = data?.rating || 0;
      [...ratingButtons.children].forEach((button, index) => {
        button.setAttribute('aria-pressed', String(index + 1 === selectedRating));
      });
      reviewForm.hidden = false;
      reviewAlias.focus();
    } catch (error) {
      showError(formStatus, error, 'open the review form');
    }
  });
  root.querySelector('[data-cancel-review]').addEventListener('click', () => {
    reviewForm.hidden = true;
  });
  for (let rating = 1; rating <= 5; rating += 1) {
    const button = makeButton('★');
    button.setAttribute('aria-label', `Rate ${rating} out of 5 stars`);
    button.setAttribute('aria-pressed', 'false');
    button.addEventListener('click', () => {
      selectedRating = rating;
      [...ratingButtons.children].forEach((star, index) => {
        star.setAttribute('aria-pressed', String(index + 1 === rating));
      });
    });
    ratingButtons.appendChild(button);
  }
  root.querySelector('[data-read-reviews]').addEventListener('click', async event => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      reviewList.replaceChildren();
      reviewCursor = await loadMoreReviews(await getCurrentServices(), gameId, root);
      button.hidden = true;
    } catch (error) {
      showError(reviewStatus, error, 'load more reviews');
    } finally {
      button.disabled = false;
    }
  });
  loadMoreButton.addEventListener('click', async () => {
    loadMoreButton.disabled = true;
    try {
      reviewCursor = await loadMoreReviews(await getCurrentServices(), gameId, root, reviewCursor);
    } catch (error) {
      showError(reviewStatus, error, 'load more reviews');
    } finally {
      loadMoreButton.disabled = false;
    }
  });
  reviewForm.addEventListener('submit', async event => {
    event.preventDefault();
    setStatus(formStatus, 'Posting your review…');
    try {
      const activeServices = await getCurrentServices();
      activeUser = await ensureGuest(activeServices);
      const { doc, getDoc, serverTimestamp, setDoc } = activeServices.firestoreModule;
      const reviewRef = doc(activeServices.db, 'gameReviews', gameId, 'entries', activeUser.uid);
      const previous = await getDoc(reviewRef);
      const alias = reviewAlias.value.trim();
      const comment = sanitizeCommunityText(reviewText.value.trim()).slice(0, 500);
      if (!isValidCommunityAlias(alias)) {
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
      setStatus(formStatus, 'Your review is public. Thanks for sharing!');
      reviewForm.hidden = true;
      reviewList.hidden = true;
      reviewList.replaceChildren();
      reviewCursor = undefined;
      loadMoreButton.hidden = true;
      const readMore = root.querySelector('[data-read-reviews]');
      readMore.textContent = 'Read more reviews';
      readMore.disabled = false;
      await loadPreview();
    } catch (error) {
      if (error?.message?.startsWith('Use ') || error?.message?.startsWith('Choose ')) {
        setStatus(formStatus, error.message, 'error');
      } else {
        showError(formStatus, error, 'post your review');
      }
    }
  });

  const clearSelectedGif = () => {
    if (selectedGifUrl) URL.revokeObjectURL(selectedGifUrl);
    selectedGif = undefined;
    selectedGifUrl = undefined;
    gifInput.value = '';
    gifPreview.hidden = true;
    gifPreviewImage.removeAttribute('src');
  };
  gifInput.addEventListener('change', () => {
    const file = gifInput.files?.[0];
    if (!file) return;
    if (!isAllowedGifFile(file)) {
      clearSelectedGif();
      setStatus(chatStatus, 'Choose a GIF image that is 5 MB or smaller.', 'error');
      return;
    }
    clearSelectedGif();
    selectedGif = file;
    selectedGifUrl = URL.createObjectURL(file);
    gifPreviewImage.src = selectedGifUrl;
    gifPreview.hidden = false;
    setStatus(chatStatus, '');
  });
  root.querySelector('[data-remove-gif]').addEventListener('click', clearSelectedGif);
  chatForm.addEventListener('submit', async event => {
    event.preventDefault();
    const text = sanitizeCommunityText(chatText.value.trim()).slice(0, 280);
    const gif = selectedGif;
    if (!text && !gif) {
      setStatus(chatStatus, 'Write a message or attach a GIF.');
      return;
    }
    if (gif && !isAllowedGifFile(gif)) {
      setStatus(chatStatus, 'Choose a GIF image that is 5 MB or smaller.', 'error');
      return;
    }

    const submitButton = chatForm.querySelector('[type="submit"]');
    submitButton.disabled = true;
    try {
      const activeServices = await getCurrentServices();
      activeUser = await ensureGuest(activeServices);
      let gifPath = '';
      if (gif) {
        const { storage, storageModule } = await getStorageServices(activeServices);
        const { ref, uploadBytesResumable } = storageModule;
        const fileName = `${crypto.randomUUID()}.gif`;
        gifPath = `community-gifs/${gameId}/${activeUser.uid}/${fileName}`;
        const upload = uploadBytesResumable(ref(storage, gifPath), gif, {
          contentType: 'image/gif',
          cacheControl: 'public,max-age=31536000,immutable'
        });
        await new Promise((resolve, reject) => {
          upload.on('state_changed', snapshot => {
            const percent = Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100);
            setStatus(chatStatus, `Uploading GIF… ${percent}%`);
          }, reject, resolve);
        });
      }

      const { collection, doc, runTransaction, serverTimestamp } = activeServices.firestoreModule;
      const messageRef = doc(collection(activeServices.db, 'gameChats', gameId, 'messages'));
      const rateRef = doc(activeServices.db, 'communityRateLimits', activeUser.uid);
      await runTransaction(activeServices.db, async transaction => {
        const rateSnapshot = await transaction.get(rateRef);
        const previousTime = rateSnapshot.data()?.updatedAt?.toMillis?.() || 0;
        if (Date.now() - previousTime < chatCooldownMs) {
          throw new Error('Please wait a few seconds before sending another message.');
        }
        transaction.set(messageRef, {
          uid: activeUser.uid,
          alias: communityAlias(),
          text,
          gifPath,
          createdAt: serverTimestamp()
        });
        transaction.set(rateRef, {
          gameId,
          messageId: messageRef.id,
          updatedAt: serverTimestamp()
        });
      });
      chatText.value = '';
      clearSelectedGif();
      setStatus(chatStatus, 'Message sent.');
    } catch (error) {
      if (error?.message?.startsWith('Please wait ')) {
        setStatus(chatStatus, error.message);
      } else {
        showError(chatStatus, error, 'send your message');
      }
    } finally {
      submitButton.disabled = false;
    }
  });

  root.dispatchEvent(new CustomEvent('pleyz:community-ready', { detail: { gameId, actionBar } }));
}

export function mountGameCommunityWidget({ root = document, gameId, actionBar, contentRoot } = {}) {
  const targetActionBar = actionBar || root.querySelector('.game-action-bar');
  if (!targetActionBar || targetActionBar.dataset.pleyzCommunityMounted === 'true') return false;
  const safeGameId = communityGameId(gameId || location.pathname);
  const elements = mountMarkup(root, targetActionBar, contentRoot);
  initializeCommunity({ root, gameId: safeGameId, actionBar: targetActionBar, elements });
  return true;
}
