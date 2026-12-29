import {
  communityGameId,
  isValidCommunityAlias,
  communityErrorMessage,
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
      const app = getApps().find(item => item.name === '[DEFAULT]')
        || initializeApp(firebaseConfig);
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

async function ensureGuest(services) {
  const { auth, authModule } = services;
  await auth.authStateReady();
  if (!auth.currentUser) await authModule.signInAnonymously(auth);
  if (!auth.currentUser) throw new Error('Guest sign-in did not complete.');
  return auth.currentUser;
}

function communityIdentityKeys(gameId) {
  return {
    game: `pleyz_community_identity_${gameId}`,
    default: 'pleyz_community_identity_default'
  };
}

function getCommunityIdentityMode(gameId) {
  const keys = communityIdentityKeys(gameId);
  try {
    const gameMode = localStorage.getItem(keys.game);
    if (gameMode === 'anonymous' || gameMode === 'account') return gameMode;
    const defaultMode = localStorage.getItem(keys.default);
    if (defaultMode === 'anonymous' || defaultMode === 'account') return defaultMode;
  } catch (error) {
    console.warn('Could not read the community identity preference:', error);
  }
  return 'anonymous';
}

async function getAccountCommunityName(services, user) {
  if (!user || user.isAnonymous) return '';
  const { doc, getDoc } = services.firestoreModule;
  let username = '';
  try {
    const profile = await getDoc(doc(services.db, 'users', user.uid));
    username = profile.data()?.username || '';
  } catch (error) {
    if (error?.code !== 'permission-denied') throw error;
    console.warn('Could not read the PleyZ profile; attempting to sync it:', error);
  }
  if (isValidCommunityAlias(username)) return username.trim();

  let cachedUsername = '';
  try {
    cachedUsername = localStorage.getItem('nikunj_current_username') || '';
  } catch (error) {
    console.warn('Could not read the cached PleyZ username:', error);
  }
  const accountUsername = [cachedUsername, user.displayName]
    .find(candidate => isValidCommunityAlias(candidate));
  if (!accountUsername) return '';

  const functionsModule = await import(`https://www.gstatic.com/firebasejs/${firebaseVersion}/firebase-functions.js`);
  const functions = functionsModule.getFunctions(services.app, 'asia-southeast1');
  const ensurePlayerProfile = functionsModule.httpsCallable(functions, 'ensurePlayerProfile');
  await ensurePlayerProfile({ username: accountUsername.trim() });
  return accountUsername.trim();
}

async function getCommunityAlias(services, user, identityMode) {
  if (identityMode === 'anonymous') return 'Anonymous';
  const username = await getAccountCommunityName(services, user);
  if (!username) {
    throw new Error('Sign in to your PleyZ account to use your username in the community.');
  }
  return username;
}

function readableError(error, operation) {
  return communityErrorMessage(error, operation);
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

function makeReviewCard(data, reviewUid) {
  const card = document.createElement('article');
  card.className = 'pleyz-community-review';
  card.dataset.reviewUid = reviewUid;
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
  const likeButton = makeButton('Like', 'pleyz-community-review-like');
  likeButton.dataset.reviewLike = '';
  likeButton.setAttribute('aria-pressed', 'false');
  likeButton.setAttribute('aria-label', 'Like this review');
  const likeCount = document.createElement('span');
  likeCount.dataset.reviewLikeCount = '';
  likeCount.textContent = '0';
  likeButton.append(' ', likeCount);
  card.appendChild(likeButton);
  return card;
}

async function loadFeaturedReview(services, gameId, root, identityFieldset) {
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
  featured.appendChild(makeReviewCard(snapshot.docs[0].data(), snapshot.docs[0].id));
  void initializeReviewLike(
    featured.querySelector('[data-review-like]'),
    services,
    gameId,
    snapshot.docs[0].id,
    identityFieldset
  );
  readMore.hidden = false;
}

async function loadMoreReviews(services, gameId, root, cursor, identityFieldset) {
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
  snapshot.docs.forEach(review => {
    const card = makeReviewCard(review.data(), review.id);
    list.appendChild(card);
    void initializeReviewLike(card.querySelector('[data-review-like]'), services, gameId, review.id, identityFieldset);
  });
  list.hidden = false;
  loadMore.hidden = snapshot.size < maxReviews;
  return snapshot.docs.at(-1) || cursor;
}

function updateReviewLikeButton(button, count, liked) {
  const countElement = button.querySelector('[data-review-like-count]');
  countElement.textContent = count > 999 ? '999+' : String(count);
  button.firstChild.textContent = liked ? 'Unlike ' : 'Like ';
  button.setAttribute('aria-pressed', String(liked));
  button.setAttribute('aria-label', `${liked ? 'Unlike' : 'Like'} this review, ${count} likes`);
}

async function initializeReviewLike(button, services, gameId, reviewUid, identityFieldset) {
  const { collection, doc, getDoc, runTransaction, serverTimestamp } = services.firestoreModule;
  const db = services.db;
  const countRef = doc(db, 'communityReviewLikeCounts', gameId, 'entries', reviewUid);
  const likeRefFor = uid => doc(db, 'gameReviews', gameId, 'entries', reviewUid, 'likes', uid);
  let likeCount = 0;
  let liked = false;
  let isOwnReview = false;

  const refresh = async user => {
    const countSnapshot = await getDoc(countRef);
    likeCount = Math.max(0, Number(countSnapshot.data()?.count) || 0);
    if (user) {
      const likeSnapshot = await getDoc(likeRefFor(user.uid));
      liked = likeSnapshot.exists();
      if (user.uid === reviewUid) {
        isOwnReview = true;
        button.disabled = true;
        button.title = 'You cannot like your own review.';
      }
    }
    updateReviewLikeButton(button, likeCount, liked);
  };

  try {
    await services.auth.authStateReady();
    await refresh(services.auth.currentUser);
  } catch (error) {
    console.warn('Could not load review likes:', error);
    button.disabled = true;
    button.title = 'Review likes are temporarily unavailable.';
  }

  button.addEventListener('click', async () => {
    if (button.disabled) return;
    button.disabled = true;
    try {
      const user = await ensureGuest(services);
      if (user.uid === reviewUid) {
        button.title = 'You cannot like your own review.';
        return;
      }
      const mode = identityFieldset.querySelector('input[name="pleyz-community-identity"]:checked')?.value || 'anonymous';
      const actorAlias = await getCommunityAlias(services, user, mode);
      const likeRef = likeRefFor(user.uid);
      const notificationRef = doc(collection(db, 'communityNotifications', reviewUid, 'items'));
      const notificationId = notificationRef.id;

      liked = await runTransaction(db, async transaction => {
        const [likeSnapshot, countSnapshot] = await Promise.all([
          transaction.get(likeRef),
          transaction.get(countRef)
        ]);
        const count = Math.max(0, Number(countSnapshot.data()?.count) || 0);
        if (likeSnapshot.exists()) {
          if (!countSnapshot.exists() || count < 1) {
            throw new Error('Review like count is unavailable. Please try again later.');
          }
          transaction.delete(likeRef);
          transaction.update(countRef, { count: count - 1, updatedAt: serverTimestamp() });
          return false;
        }

        const newNotificationRef = doc(db, 'communityNotifications', reviewUid, 'items', notificationId);
        transaction.set(likeRef, {
          alias: actorAlias,
          identityMode: mode,
          notificationId,
          createdAt: serverTimestamp()
        });
        transaction.set(countRef, { count: count + 1, updatedAt: serverTimestamp() });
        transaction.set(newNotificationRef, {
          type: 'review-like',
          actorUid: user.uid,
          actorAlias,
          gameId,
          gamePath: location.pathname,
          messageId: '',
          reviewUid,
          createdAt: serverTimestamp(),
          readAt: null
        });
        return true;
      });
      await refresh(user);
    } catch (error) {
      console.error('Could not update a review like:', error);
      button.title = readableError(error, 'update the review like');
      updateReviewLikeButton(button, likeCount, liked);
    } finally {
      button.disabled = isOwnReview;
    }
  });
}

function createRulesDialog(root) {
  const dialog = document.createElement('dialog');
  dialog.className = 'pleyz-community-rules-dialog';
  dialog.innerHTML = `
    <div class="pleyz-community-dialog-body">
      <p class="pleyz-community-eyebrow">Before you join</p>
      <h2>Keep the game chat friendly</h2>
      <ul>
        <li>Be respectful. No threats, harassment, hate, adult content, or spam.</li>
        <li>Selected profanity is masked before posting; filter evasion is not allowed.</li>
        <li>Never share personal details, passwords, contact information, or location.</li>
        <li>Use Report for rule-breaking content. Chat is public and not continuously monitored.</li>
      </ul>
      <p>Your messages and chosen display name are public. Anonymous mode hides your name from other players, but your Firebase account identity is still used privately for safety and moderation.</p>
      <div class="pleyz-community-dialog-actions">
        <button class="pleyz-community-send" type="button" data-rules-accept>I understand</button>
        <button class="pleyz-community-secondary" type="button" data-rules-cancel>Not now</button>
      </div>
    </div>`;
  const host = root.nodeType === Node.DOCUMENT_NODE ? root.body : root;
  host.appendChild(dialog);
  return dialog;
}

function mountMarkup(root, actionBar, contentRoot, gameId) {
  const style = document.createElement('link');
  style.rel = 'stylesheet';
  style.href = '/game-community.css?v=20261229';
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
    <fieldset class="pleyz-community-identity">
      <legend>How should your name appear on this game?</legend>
      <label><input type="radio" name="pleyz-community-identity" value="anonymous"> Anonymous (default)</label>
      <label><input type="radio" name="pleyz-community-identity" value="account"> Show my PleyZ username</label>
      <label class="pleyz-community-identity-default"><input type="checkbox" data-identity-default> Make this my default for all games</label>
      <p data-identity-status>Anonymous is the public display name; a pseudonymous Firebase ID is still stored with your posts.</p>
    </fieldset>
    <div class="pleyz-community-featured" data-featured-review>
      <p class="pleyz-community-status" data-review-status role="status" aria-live="polite">Loading player reviews…</p>
    </div>
    <button class="pleyz-community-secondary" type="button" data-read-reviews hidden>Read more reviews</button>
    <form class="pleyz-community-review-form" data-review-form hidden>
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
    <section class="pleyz-community-interest" aria-labelledby="pleyz-community-interest-heading">
      <div>
        <p class="pleyz-community-eyebrow">EXPERIMENTAL FEATURE</p>
        <h3 id="pleyz-community-interest-heading">Would you use private chats with friends?</h3>
        <p>Tell us whether private messages and play-together invites would be useful. Your answer helps us decide what to build next.</p>
      </div>
      <div class="pleyz-community-interest-actions" role="group" aria-label="Private chat interest">
        <button class="pleyz-community-secondary" type="button" data-feature-vote="yes">Yes, I'd use it</button>
        <button class="pleyz-community-secondary" type="button" data-feature-vote="no">Not for me</button>
      </div>
      <p class="pleyz-community-status" data-feature-vote-status role="status" aria-live="polite">One response per account or guest session; you can change your answer.</p>
    </section>
    <details class="pleyz-community-rules" open>
      <summary>Chat rules &amp; safety</summary>
      <p>Keep it friendly. No harassment, hate, adult content, spam, or personal information. Selected profanity is filtered, but chat is not continuously monitored. Use Report or Block if needed.</p>
    </details>
    <div class="pleyz-community-conversation" data-chat-messages aria-live="polite" aria-label="Game chat messages"></div>
    <form class="pleyz-community-composer" data-chat-form>
      <div class="pleyz-community-reply-preview" data-reply-preview hidden>
        <span data-reply-preview-text></span>
        <button class="pleyz-community-icon-button" type="button" data-cancel-reply aria-label="Cancel reply">×</button>
      </div>
      <label class="pleyz-community-sr-only" for="pleyz-community-message">Write a message</label>
      <textarea id="pleyz-community-message" name="message" maxlength="280" rows="2" placeholder="Send a friendly message…" autocomplete="off"></textarea>
      <button class="pleyz-community-send pleyz-community-send-message" type="submit">
        <span>Send message</span><span aria-hidden="true">↗</span>
      </button>
      <p class="pleyz-community-status" data-chat-status role="status" aria-live="polite"></p>
    </form>`;

  const identityFieldset = reviews.querySelector('.pleyz-community-identity');
  identityFieldset.dataset.gameId = gameId;
  actionBar.dataset.pleyzCommunityMounted = 'true';
  const gameContent = contentRoot
    || root.querySelector('#pleyz-standard-game .game-primary')
    || root.querySelector('.game-primary')
    || root.querySelector('.game-shell')
    || actionBar.parentElement;
  gameContent.append(reviews, chat);
  return { chat, chatButton, reviews, identityFieldset };
}

function createReportDialog(root) {
  const dialog = document.createElement('dialog');
  dialog.className = 'pleyz-community-rules-dialog pleyz-community-report-dialog';
  dialog.innerHTML = `
    <div class="pleyz-community-dialog-body">
      <p class="pleyz-community-eyebrow">MESSAGE REPORT</p>
      <h2>Tell us what seems wrong</h2>
      <label class="pleyz-community-report-field">Reason
        <select data-report-reason>
          <option value="harassment">Harassment or bullying</option>
          <option value="hate">Hate or threats</option>
          <option value="sexual-content">Sexual or adult content</option>
          <option value="spam">Spam or repeated messages</option>
          <option value="personal-information">Personal information</option>
          <option value="other">Something else</option>
        </select>
      </label>
      <label class="pleyz-community-report-field">Optional context
        <textarea data-report-detail maxlength="240" rows="3" placeholder="Briefly explain the concern"></textarea>
      </label>
      <div class="pleyz-community-dialog-actions">
        <button class="pleyz-community-send" type="button" data-submit-report>Submit report</button>
        <button class="pleyz-community-secondary" type="button" data-cancel-report>Cancel</button>
      </div>
    </div>`;
  const host = root.nodeType === Node.DOCUMENT_NODE ? root.body : root;
  host.appendChild(dialog);
  return dialog;
}

function renderChatMessages(snapshot, container, currentUid, gameId, services, status, firstRender, onReply) {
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
    .filter(message => !blockedUids.includes(message.data().uid)
      && message.data().moderationStatus !== 'hiddenPendingReview')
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
    if (data.replyToMessageId) {
      const quote = document.createElement('p');
      quote.className = 'pleyz-community-reply-quote';
      quote.textContent = `Replying to ${data.replyToAlias || 'Anonymous'}${data.replyToText ? `: ${data.replyToText}` : ''}`;
      bubble.appendChild(quote);
    }
    if (data.text) {
      const text = document.createElement('p');
      text.textContent = data.text;
      bubble.appendChild(text);
    } else if (data.gifPath || data.gifUrl) {
      const attachmentNote = document.createElement('p');
      attachmentNote.className = 'pleyz-community-attachment-removed';
      attachmentNote.textContent = 'A previously shared GIF is no longer available.';
      bubble.appendChild(attachmentNote);
    }
    item.appendChild(bubble);
    container.appendChild(item);

    if (data.uid !== currentUid) {
      const controls = document.createElement('div');
      controls.className = 'pleyz-community-message-controls';
      if (data.text) {
        const reply = makeButton('Reply');
        reply.addEventListener('click', () => onReply({
          id: message.id,
          uid: data.uid,
          alias: data.alias,
          text: data.text
        }));
        controls.appendChild(reply);
      }
      const report = makeButton('Report');
      report.addEventListener('click', async () => {
        const user = services.auth.currentUser;
        if (!user || user.isAnonymous) {
          setStatus(status, 'Sign in to report a community message.');
          return;
        }
        const dialog = createReportDialog(document);
        const closeDialog = new Promise(resolve => {
          dialog.addEventListener('close', () => {
            resolve(dialog.returnValue === 'submit'
              ? {
                reason: dialog.querySelector('[data-report-reason]').value,
                detail: sanitizeCommunityText(dialog.querySelector('[data-report-detail]').value.trim()).slice(0, 240)
              }
              : null);
          }, { once: true });
        });
        dialog.querySelector('[data-submit-report]').addEventListener('click', () => dialog.close('submit'));
        dialog.querySelector('[data-cancel-report]').addEventListener('click', () => dialog.close('cancel'));
        dialog.showModal();
        const reportDetails = await closeDialog;
        dialog.remove();
        if (!reportDetails) return;
        report.disabled = true;
        try {
          const { doc, runTransaction, serverTimestamp } = services.firestoreModule;
          const messageRef = doc(services.db, 'gameChats', gameId, 'messages', message.id);
          const reportRef = doc(services.db, 'gameCommunityReports', `${currentUid}_${message.id}`);
          const hidden = await runTransaction(services.db, async transaction => {
            const [messageSnapshot, reportSnapshot] = await Promise.all([
              transaction.get(messageRef),
              transaction.get(reportRef)
            ]);
            if (!messageSnapshot.exists()) throw new Error('This message is no longer available.');
            if (reportSnapshot.exists()) throw new Error('You have already reported this message.');
            const currentData = messageSnapshot.data();
            if (currentData.uid !== data.uid) throw new Error('The message changed before your report was saved.');
            if (currentData.moderationStatus === 'hiddenPendingReview') {
              throw new Error('This message is already hidden pending review.');
            }
            const reportCount = Math.max(0, Number(currentData.reportCount) || 0) + 1;
            transaction.set(reportRef, {
              reporterUid: currentUid,
              targetUid: data.uid,
              gameId,
              messageId: message.id,
              reason: reportDetails.reason,
              detail: reportDetails.detail,
              createdAt: serverTimestamp()
            });
            transaction.update(messageRef, {
              reportCount,
              moderationStatus: reportCount >= 4 ? 'hiddenPendingReview' : 'visible'
            });
            return reportCount >= 4;
          });
          setStatus(status, hidden
            ? 'This message has been hidden after reports from multiple signed-in players.'
            : 'Report recorded. The message will be hidden after reports from four distinct signed-in players.');
        } catch (error) {
          report.disabled = false;
          console.error('Could not report this community message:', error);
          const knownMessage = ['You have already reported this message.', 'This message is already hidden pending review.'];
          setStatus(status, knownMessage.includes(error?.message)
            ? error.message
            : readableError(error, 'submit the report'), 'error');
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
  const { identityFieldset } = elements;
  const reviewStatus = root.querySelector('[data-review-status]');
  const formStatus = root.querySelector('[data-review-form-status]');
  const chatStatus = root.querySelector('[data-chat-status]');
  const reviewForm = root.querySelector('[data-review-form]');
  const reviewText = reviewForm.elements.comment;
  const ratingButtons = root.querySelector('[data-rating-stars]');
  const chatForm = root.querySelector('[data-chat-form]');
  const chatText = chatForm.elements.message;
  const conversation = root.querySelector('[data-chat-messages]');
  const reviewList = root.querySelector('[data-review-list]');
  const loadMoreButton = root.querySelector('[data-load-more-reviews]');
  const replyPreview = root.querySelector('[data-reply-preview]');
  const replyPreviewText = root.querySelector('[data-reply-preview-text]');
  const featureVoteStatus = root.querySelector('[data-feature-vote-status]');
  const identityDefault = identityFieldset.querySelector('[data-identity-default]');
  const identityStatus = identityFieldset.querySelector('[data-identity-status]');
  const identityRadios = [...identityFieldset.querySelectorAll('input[name="pleyz-community-identity"]')];
  const keys = communityIdentityKeys(gameId);
  let services;
  let activeUser;
  let unsubscribeMessages;
  let reviewCursor;
  let selectedRating = 0;
  let replyTarget;
  let identitySyncGeneration = 0;
  let openingChat = false;
  let chatStartPromise;
  let chatOpen = false;
  let chatGeneration = 0;
  let firstChatSnapshot = true;

  const selectedIdentityMode = () => (
    identityFieldset.querySelector('input[name="pleyz-community-identity"]:checked')?.value || 'anonymous'
  );
  const saveIdentityPreference = (mode, applyGlobally = identityDefault.checked) => {
    try {
      localStorage.setItem(keys.game, mode);
      if (applyGlobally) localStorage.setItem(keys.default, mode);
    } catch (error) {
      console.warn('Could not save the community identity preference:', error);
      setStatus(identityStatus, 'This choice could not be saved on this device.');
    }
  };
  identityRadios.find(radio => radio.value === getCommunityIdentityMode(gameId)).checked = true;
  try {
    identityDefault.checked = !localStorage.getItem(keys.game)
      && localStorage.getItem(keys.default) === selectedIdentityMode();
  } catch (error) {
    console.warn('Could not restore the community identity preference:', error);
  }
  identityRadios.forEach(radio => {
    radio.addEventListener('change', () => {
      if (radio.checked) saveIdentityPreference(radio.value);
    });
  });
  identityDefault.addEventListener('change', () => {
    try {
      if (identityDefault.checked) saveIdentityPreference(selectedIdentityMode(), true);
      else localStorage.removeItem(keys.default);
    } catch (error) {
      console.warn('Could not update the default community identity preference:', error);
      setStatus(identityStatus, 'This choice could not be saved on this device.');
    }
  });
  const syncIdentityControls = async user => {
    const generation = ++identitySyncGeneration;
    const accountChoice = identityRadios.find(radio => radio.value === 'account');
    let accountName = '';
    let lookupFailed = false;
    if (user && !user.isAnonymous) {
      try {
        accountName = await getAccountCommunityName(await getCurrentServices(), user);
      } catch (error) {
        console.warn('Could not load the PleyZ username for community display:', error);
        lookupFailed = true;
      }
    }
    if (generation !== identitySyncGeneration) return;
    accountChoice.disabled = !accountName;
    if (!accountName && selectedIdentityMode() === 'account') {
      identityRadios.find(radio => radio.value === 'anonymous').checked = true;
    }
    if (accountName) {
      setStatus(identityStatus, 'Anonymous is shown by default. You can choose your PleyZ account username instead; your email is not shown.');
    } else if (lookupFailed) {
      setStatus(identityStatus, 'Could not verify your PleyZ username. Refresh the page or sign in again, then try once more.', 'error');
    } else if (user?.isAnonymous) {
      setStatus(identityStatus, 'Sign in to your PleyZ account to use your account username. Anonymous is shown publicly by default.');
    } else if (user) {
      setStatus(identityStatus, 'This account does not have a valid PleyZ username yet. Sign in again or contact support.');
    } else {
      setStatus(identityStatus, 'Anonymous is shown publicly. A pseudonymous Firebase ID is still stored with your posts.');
    }
  };
  const showError = (element, error, operation) => {
    console.error(`Could not ${operation}:`, error);
    setStatus(element, readableError(error, operation), 'error');
  };
  const getCurrentServices = async () => {
    services ||= await getServices();
    return services;
  };
  void getCurrentServices().then(async activeServices => {
    await activeServices.auth.authStateReady();
    const unsubscribe = activeServices.authModule.onAuthStateChanged(activeServices.auth, user => {
      activeUser = user || undefined;
      void syncIdentityControls(user);
    }, error => {
      console.error('Could not observe the community sign-in state:', error);
      setStatus(identityStatus, readableError(error, 'check your sign-in state'), 'error');
    });
    window.addEventListener('pagehide', unsubscribe, { once: true });
  }).catch(error => {
    console.error('Could not check the community sign-in state:', error);
    setStatus(identityStatus, readableError(error, 'check your sign-in state'), 'error');
  });
  const loadPreview = async () => {
    setStatus(reviewStatus, 'Loading player reviews…');
    try {
      await loadFeaturedReview(await getCurrentServices(), gameId, root, identityFieldset);
      reviewStatus.textContent = '';
    } catch (error) {
      showError(reviewStatus, error, 'load player reviews');
    }
  };
  const featureVoteButtons = [...root.querySelectorAll('[data-feature-vote]')];
  const updateFeatureVote = vote => {
    featureVoteButtons.forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.featureVote === vote));
    });
    setStatus(featureVoteStatus, vote
      ? `Your current answer is “${vote === 'yes' ? 'Yes, I’d use it' : 'Not for me'}.” You can change it anytime.`
      : 'One response per account or guest session; you can change your answer.');
  };
  const loadFeatureVote = async user => {
    const activeServices = await getCurrentServices();
    const { doc, getDoc } = activeServices.firestoreModule;
    const voteRef = doc(activeServices.db, 'communityFeaturePolls', 'private-chat', 'votes', user.uid);
    const snapshot = await getDoc(voteRef);
    updateFeatureVote(snapshot.data()?.vote || '');
  };
  featureVoteButtons.forEach(button => {
    button.addEventListener('click', async () => {
      featureVoteButtons.forEach(voteButton => { voteButton.disabled = true; });
      try {
        const activeServices = await getCurrentServices();
        const user = await ensureGuest(activeServices);
        const { doc, runTransaction, serverTimestamp } = activeServices.firestoreModule;
        const voteRef = doc(activeServices.db, 'communityFeaturePolls', 'private-chat', 'votes', user.uid);
        const vote = button.dataset.featureVote;
        await runTransaction(activeServices.db, async transaction => {
          const previous = await transaction.get(voteRef);
          transaction.set(voteRef, {
            vote,
            createdAt: previous.data()?.createdAt || serverTimestamp(),
            updatedAt: serverTimestamp()
          });
        });
        updateFeatureVote(vote);
      } catch (error) {
        showError(featureVoteStatus, error, 'save your feature feedback');
      } finally {
        featureVoteButtons.forEach(voteButton => { voteButton.disabled = false; });
      }
    });
  });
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
  const setReplyTarget = target => {
    replyTarget = target;
    if (!target) {
      replyPreview.hidden = true;
      replyPreviewText.textContent = '';
      return;
    }
    const excerpt = sanitizeCommunityText(target.text).slice(0, 100);
    replyPreviewText.textContent = `Replying to ${target.alias || 'Anonymous'}${excerpt ? `: ${excerpt}` : ''}`;
    replyPreview.hidden = false;
    chatText.focus();
  };
  root.querySelector('[data-cancel-reply]').addEventListener('click', () => setReplyTarget(undefined));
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
        await syncIdentityControls(user);
        try {
          await loadFeatureVote(user);
        } catch (error) {
          showError(featureVoteStatus, error, 'load your feature feedback');
        }
        if (!chatOpen || generation !== chatGeneration) return;
        firstChatSnapshot = true;
        const { collection, limit, onSnapshot, orderBy, query } = activeServices.firestoreModule;
        const messagesQuery = query(
          collection(activeServices.db, 'gameChats', gameId, 'messages'),
          orderBy('createdAt', 'desc'),
          limit(maxChatMessages)
        );
        unsubscribeMessages = onSnapshot(messagesQuery, snapshot => {
          if (!chatOpen || generation !== chatGeneration) return;
          renderChatMessages(
            snapshot,
            conversation,
            activeUser.uid,
            gameId,
            activeServices,
            chatStatus,
            firstChatSnapshot,
            setReplyTarget
          );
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
      reviewText.value = data?.comment || '';
      selectedRating = data?.rating || 0;
      [...ratingButtons.children].forEach((button, index) => {
        button.setAttribute('aria-pressed', String(index + 1 === selectedRating));
      });
      reviewForm.hidden = false;
      reviewText.focus();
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
      reviewCursor = await loadMoreReviews(await getCurrentServices(), gameId, root, undefined, identityFieldset);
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
      reviewCursor = await loadMoreReviews(await getCurrentServices(), gameId, root, reviewCursor, identityFieldset);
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
      const identityMode = selectedIdentityMode();
      const alias = await getCommunityAlias(activeServices, activeUser, identityMode);
      const comment = sanitizeCommunityText(reviewText.value.trim()).slice(0, 500);
      if (!selectedRating) throw new Error('Choose a star rating before posting.');
      await setDoc(reviewRef, {
        alias,
        identityMode,
        rating: selectedRating,
        comment,
        createdAt: previous.exists() ? previous.data().createdAt : serverTimestamp(),
        updatedAt: serverTimestamp()
      });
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

  chatForm.addEventListener('submit', async event => {
    event.preventDefault();
    const text = sanitizeCommunityText(chatText.value.trim()).slice(0, 280);
    if (!text) {
      setStatus(chatStatus, 'Write a message before sending.');
      return;
    }

    const submitButton = chatForm.querySelector('[type="submit"]');
    submitButton.disabled = true;
    try {
      const activeServices = await getCurrentServices();
      activeUser = await ensureGuest(activeServices);
      const { collection, doc, runTransaction, serverTimestamp } = activeServices.firestoreModule;
      const messageRef = doc(collection(activeServices.db, 'gameChats', gameId, 'messages'));
      const rateRef = doc(activeServices.db, 'communityRateLimits', activeUser.uid);
      const replyTo = replyTarget;
      const replyRef = replyTo
        ? doc(activeServices.db, 'gameChats', gameId, 'messages', replyTo.id)
        : undefined;
      const identityMode = selectedIdentityMode();
      const alias = await getCommunityAlias(activeServices, activeUser, identityMode);
      const replyNotificationRef = replyTo && replyTo.uid !== activeUser.uid
        ? doc(activeServices.db, 'communityNotifications', replyTo.uid, 'items', messageRef.id)
        : undefined;
      await runTransaction(activeServices.db, async transaction => {
        const rateSnapshot = await transaction.get(rateRef);
        const replySnapshot = replyRef ? await transaction.get(replyRef) : undefined;
        const previousTime = rateSnapshot.data()?.updatedAt?.toMillis?.() || 0;
        if (Date.now() - previousTime < chatCooldownMs) {
          throw new Error('Please wait a few seconds before sending another message.');
        }
        if (replyTo && (!replySnapshot?.exists()
          || replySnapshot.data().uid !== replyTo.uid
          || replySnapshot.data().moderationStatus === 'hiddenPendingReview')) {
          throw new Error('That message can no longer be replied to.');
        }
        transaction.set(messageRef, {
          uid: activeUser.uid,
          alias,
          identityMode,
          text,
          replyToMessageId: replyTo?.id || '',
          replyToUid: replyTo?.uid || '',
          replyToAlias: replyTo?.alias || '',
          replyToText: replyTo ? sanitizeCommunityText(replyTo.text).slice(0, 100) : '',
          reportCount: 0,
          moderationStatus: 'visible',
          createdAt: serverTimestamp()
        });
        transaction.set(rateRef, {
          gameId,
          messageId: messageRef.id,
          updatedAt: serverTimestamp()
        });
        if (replyNotificationRef && replyTo) {
          transaction.set(replyNotificationRef, {
            type: 'chat-reply',
            actorUid: activeUser.uid,
            actorAlias: alias,
            gameId,
            gamePath: location.pathname,
            messageId: messageRef.id,
            reviewUid: '',
            createdAt: serverTimestamp(),
            readAt: null
          });
        }
      });
      chatText.value = '';
      setReplyTarget(undefined);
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
  const elements = mountMarkup(root, targetActionBar, contentRoot, safeGameId);
  initializeCommunity({ root, gameId: safeGameId, actionBar: targetActionBar, elements });
  return true;
}
