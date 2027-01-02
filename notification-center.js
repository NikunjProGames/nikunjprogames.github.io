(() => {
  if (!document.body || document.getElementById('pleyz-notification-bell')) return;

  const FIREBASE_CONFIG = {
    apiKey: 'AIzaSyAZeHHIF2uOS-K5s6kZEffx-itN6xyxFk8',
    authDomain: 'pleyz-dd9f8.firebaseapp.com',
    projectId: 'pleyz-dd9f8',
    storageBucket: 'pleyz-dd9f8.firebasestorage.app',
    messagingSenderId: '386766168723',
    appId: '1:386766168723:web:bffbdec0ad82394f64a366'
  };
  const settings = {
    categories: { newGames: false, recommendations: false, reminders: false },
    pushEnabled: false,
    reminderDays: 7
  };
  let preferencesNeedSync = true;
  let communityNotifications = [];
  let managerNotifications = [];
  let verifiedUid = '';
  let authListenerAttached = false;
  let communityUnsubscribe;
  let managerUnsubscribe;
  let communityUid = '';
  let communityStartingUid = '';
  let communityListenGeneration = 0;
  let authPromise;
  let firebasePromise;

  function createElement(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
  }

  const style = document.createElement('style');
  style.textContent = `
    #notification-center-slot { position: relative; display: inline-flex; align-items: center; flex: 0 0 auto; }
    #pleyz-notification-bell { position: relative; z-index: 1505; display: grid; place-items: center; width: 40px; height: 40px; padding: 0; border: 1px solid rgba(0,191,255,.55); border-radius: 50%; background: #101525; color: #e8f8ff; box-shadow: 0 5px 20px #0008; cursor: pointer; }
    #pleyz-notification-bell:focus-visible, #pleyz-notification-panel button:focus-visible, #pleyz-notification-panel a:focus-visible { outline: 2px solid #00bfff; outline-offset: 2px; }
    #pleyz-notification-bell svg { width: 21px; height: 21px; }
    #pleyz-notification-count { position: absolute; top: -4px; right: -4px; display: grid; place-items: center; min-width: 18px; height: 18px; padding: 0 4px; border-radius: 99px; background: #ff5470; color: #fff; font: 700 11px Arial,sans-serif; }
    #pleyz-notification-count[hidden] { display: none; }
    #pleyz-notification-panel { position: absolute; z-index: 1506; top: calc(100% + 10px); right: 0; display: none; width: min(380px, calc(100vw - 28px)); max-height: min(76vh, 620px); overflow: auto; padding: 16px; border: 1px solid rgba(0,191,255,.35); border-radius: 14px; background: #0d1120; color: #eef2ff; box-shadow: 0 18px 55px #000b; font: 16px 'Rajdhani',sans-serif; }
    #pleyz-notification-bell[data-floating="true"] { position: fixed; top: calc(16px + env(safe-area-inset-top)); right: 16px; }
    #pleyz-notification-panel[data-floating="true"] { position: fixed; top: calc(66px + env(safe-area-inset-top)); right: 16px; }
    #pleyz-notification-panel[data-open="true"] { display: block; }
    .pleyz-notification-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 12px; }
    .pleyz-notification-head h2 { margin: 0; font: 700 1rem 'Orbitron',sans-serif; }
    #pleyz-notification-panel button { color: inherit; font: inherit; cursor: pointer; }
    .pleyz-notification-quiet { padding: 5px 8px; border: 1px solid #ffffff26; border-radius: 6px; background: transparent; font-size: .78rem!important; }
    .pleyz-notification-feed { display: grid; gap: 8px; }
    .pleyz-notification-item { display: block; padding: 10px 12px; border: 1px solid #ffffff15; border-radius: 9px; background: #ffffff08; color: inherit; text-decoration: none; }
    .pleyz-notification-item:hover { border-color: #00bfff88; background: #00bfff10; }
    .pleyz-notification-item small { display: block; margin-top: 3px; color: #adb6cb; line-height: 1.3; }
    .pleyz-notification-item.unread { border-left: 3px solid #00bfff; }
    .pleyz-notification-section { margin: 16px 0 7px; color: #92a1bd; font: 700 .68rem 'Orbitron',sans-serif; letter-spacing: .08em; text-transform: uppercase; }
    .pleyz-notification-empty, #pleyz-notification-status { color: #aeb6cb; font-size: .88rem; line-height: 1.4; }
    @media (max-width: 768px) { #pleyz-notification-bell[data-floating="true"] { top: calc(12px + env(safe-area-inset-top)); right: 12px; } #pleyz-notification-panel[data-floating="true"] { top: calc(60px + env(safe-area-inset-top)); right: 12px; } }
    @media (prefers-reduced-motion: reduce) { #pleyz-notification-panel, #pleyz-notification-bell { scroll-behavior: auto; } }
  `;
  document.head.appendChild(style);

  const bell = createElement('button');
  bell.id = 'pleyz-notification-bell';
  bell.type = 'button';
  bell.setAttribute('aria-label', 'Open PleyZ notifications');
  bell.setAttribute('aria-expanded', 'false');
  bell.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/><path d="M10 21h4"/></svg><span id="pleyz-notification-count" hidden></span>';
  const panel = createElement('section');
  panel.id = 'pleyz-notification-panel';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'false');
  panel.setAttribute('aria-label', 'PleyZ notifications');
  panel.dataset.open = 'false';
  const notificationSlot = document.getElementById('notification-center-slot');
  if (!notificationSlot) {
    bell.dataset.floating = 'true';
    panel.dataset.floating = 'true';
  }
  panel.innerHTML = `
    <div class="pleyz-notification-head"><h2>Notifications</h2><button class="pleyz-notification-quiet" type="button" data-close>Close</button></div>
    <div class="pleyz-notification-feed" id="pleyz-notification-feed"><p class="pleyz-notification-empty">Updates appear here when available.</p></div>
    <p id="pleyz-notification-status" role="status">Only friend requests and community activity appear here.</p>`;
  (notificationSlot || document.body).append(bell, panel);

  function renderBellCount() {
    const count = bell.querySelector('#pleyz-notification-count');
    const unreadCommunity = communityNotifications.filter(notification => !notification.readAt).length;
    const unreadManager = managerNotifications.filter(notification => !notification.readAt).length;
    const unread = unreadCommunity + unreadManager;
    count.textContent = unread > 9 ? '9+' : String(unread);
    count.hidden = unread === 0;
  }

  function renderFeed() {
    const feed = panel.querySelector('#pleyz-notification-feed');
    feed.replaceChildren();
    let visibleCount = 0;
    if (managerNotifications.length) {
      feed.appendChild(createElement('h3', 'pleyz-notification-section', 'Manager inbox'));
      managerNotifications.forEach(notification => {
        const link = createElement('a', `pleyz-notification-item${notification.readAt ? '' : ' unread'}`);
        link.href = '/manager.html';
        link.append(
          createElement('strong', '', notification.title || 'Manager notification'),
          createElement('small', '', notification.detail || 'Open the manager inbox.')
        );
        link.addEventListener('click', event => {
          event.preventDefault();
          void markManagerNotificationRead(notification).finally(() => location.assign('/manager.html'));
        });
        feed.appendChild(link);
        visibleCount += 1;
      });
    }
    if (communityNotifications.length) {
      feed.appendChild(createElement('h3', 'pleyz-notification-section', 'Community activity'));
      communityNotifications.forEach(notification => {
        const isFriendRequest = notification.type === 'friend-request';
        const isReply = notification.type === 'chat-reply';
        const isResolution = ['report-resolved', 'contact-resolved', 'social-post'].includes(notification.type);
        const href = isFriendRequest
          ? '/messages.html?tab=requests'
          : isResolution
            ? safeInternalHref(notification.gamePath) || '/account.html'
          : safeInternalHref(notification.gamePath) || '/';
        const link = createElement(
          'a',
          `pleyz-notification-item${notification.readAt ? '' : ' unread'}`
        );
        link.href = href;
        link.append(
          createElement('strong', '', isFriendRequest
            ? `${notification.actorAlias} sent you a friend request`
            : isReply
              ? `${notification.actorAlias} replied to your message`
              : isResolution
                ? notification.type === 'social-post'
                  ? 'Your social post was reviewed'
                  : notification.type === 'contact-resolved'
                    ? 'Your PleyZ message was resolved'
                    : 'Your community report was reviewed'
                : `${notification.actorAlias} liked your review`),
          createElement('small', '', isFriendRequest
            ? 'Open Messages to accept or decline.'
            : isResolution
              ? notification.detail || 'Open your account for details.'
              : 'Open the game page to see the conversation.')
        );
        link.addEventListener('click', event => {
          event.preventDefault();
          void markCommunityNotificationRead(notification).finally(() => location.assign(href));
        });
        feed.appendChild(link);
        visibleCount += 1;
      });
    }
    if (!visibleCount) {
      feed.appendChild(createElement('p', 'pleyz-notification-empty', 'Friend requests, review likes, and chat replies will appear here.'));
    }
    renderBellCount();
  }

  function safeInternalHref(value) {
    try {
      const url = new URL(value, location.origin);
      return url.origin === location.origin ? `${url.pathname}${url.search}${url.hash}` : '';
    } catch {
      return '';
    }
  }

  async function listenCommunityNotifications(uid) {
    if (!uid) {
      communityListenGeneration += 1;
      communityUnsubscribe?.();
      communityUnsubscribe = undefined;
      communityUid = '';
      communityStartingUid = '';
      communityNotifications = [];
      renderFeed();
      return;
    }
    if (communityUid === uid && (communityUnsubscribe || communityStartingUid === uid)) return;
    communityUnsubscribe?.();
    communityUnsubscribe = undefined;
    communityUid = uid;
    communityNotifications = [];
    communityStartingUid = uid;
    const generation = ++communityListenGeneration;
    renderFeed();
    try {
      const [sdk, firestoreSdk] = await Promise.all([
        loadAuth(),
        import('https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js')
      ]);
      if (generation !== communityListenGeneration || communityUid !== uid) return;
      communityStartingUid = '';
      const database = firestoreSdk.getFirestore(sdk.app);
      const notificationsQuery = firestoreSdk.query(
        firestoreSdk.collection(database, 'communityNotifications', uid, 'items'),
        firestoreSdk.orderBy('createdAt', 'desc'),
        firestoreSdk.limit(30)
      );
      communityUnsubscribe = firestoreSdk.onSnapshot(notificationsQuery, snapshot => {
        if (generation !== communityListenGeneration || communityUid !== uid) return;
        communityNotifications = snapshot.docs
          .map(document => ({ id: document.id, ownerUid: uid, ...document.data() }))
            .filter(notification => ['chat-reply', 'review-like', 'friend-request', 'report-resolved', 'contact-resolved', 'social-post'].includes(notification.type)
            && typeof notification.actorAlias === 'string'
            && (notification.type === 'friend-request'
              || typeof notification.gamePath === 'string'));
        renderFeed();
      }, error => {
        console.error('Could not load community notifications:', error);
        panel.querySelector('#pleyz-notification-status').textContent =
          'Community activity is temporarily unavailable.';
      });
    } catch (error) {
      if (generation !== communityListenGeneration) return;
      communityStartingUid = '';
      console.error('Could not subscribe to community notifications:', error);
      panel.querySelector('#pleyz-notification-status').textContent =
        'Community activity is temporarily unavailable.';
    }
  }

  async function listenManagerNotifications(user) {
    managerUnsubscribe?.();
    managerUnsubscribe = undefined;
    managerNotifications = [];
    const managerEmails = new Set([
      'nikunjlui@gmail.com',
      'nikunjprogames@gmail.com',
      'proestese@gmail.com',
      'nikunjhjjjlui@gmail.com',
      'nikunjhhjjj@gmail.com'
    ]);
    if (!user || !managerEmails.has(String(user.email || '').toLowerCase())) {
      renderFeed();
      return;
    }
    try {
      const [sdk, firestoreSdk] = await Promise.all([
        loadAuth(),
        import('https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js')
      ]);
      const database = firestoreSdk.getFirestore(sdk.app);
      const query = firestoreSdk.query(
        firestoreSdk.collection(database, 'managerNotifications'),
        firestoreSdk.orderBy('createdAt', 'desc'),
        firestoreSdk.limit(50)
      );
      managerUnsubscribe = firestoreSdk.onSnapshot(query, snapshot => {
        managerNotifications = snapshot.docs
          .map(document => ({ id: document.id, ...document.data() }))
          .filter(notification => notification.status !== 'resolved');
        renderFeed();
      }, error => {
        console.error('Could not load manager notifications:', error);
      });
    } catch (error) {
      console.error('Could not subscribe to manager notifications:', error);
    }
  }

  async function markManagerNotificationRead(notification) {
    if (notification.readAt) return;
    try {
      const [sdk, firestoreSdk] = await Promise.all([
        loadAuth(),
        import('https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js')
      ]);
      await firestoreSdk.updateDoc(
        firestoreSdk.doc(firestoreSdk.getFirestore(sdk.app), 'managerNotifications', notification.id),
        { readAt: firestoreSdk.serverTimestamp() }
      );
    } catch (error) {
      console.error('Could not mark manager notification as read:', error);
    }
  }

  const readingCommunityNotifications = new Set();
  async function markCommunityNotificationRead(notification) {
    if (notification.readAt || notification.ownerUid !== communityUid
      || readingCommunityNotifications.has(notification.id)) return;
    readingCommunityNotifications.add(notification.id);
    try {
      const [sdk, firestoreSdk] = await Promise.all([
        loadAuth(),
        import('https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js')
      ]);
      await firestoreSdk.updateDoc(
        firestoreSdk.doc(firestoreSdk.getFirestore(sdk.app),
          'communityNotifications', communityUid, 'items', notification.id),
        { readAt: firestoreSdk.serverTimestamp() }
      );
    } catch (error) {
      console.error('Could not mark a community notification as read:', error);
      panel.querySelector('#pleyz-notification-status').textContent =
        'This community notification could not be marked as read.';
    } finally {
      readingCommunityNotifications.delete(notification.id);
    }
  }

  async function loadFirebase() {
    if (!firebasePromise) {
      firebasePromise = loadAuth().then(async auth => {
        const functionsSdk = await import('https://www.gstatic.com/firebasejs/12.17.1/firebase-functions.js');
        return {
          ...auth,
          functions: functionsSdk.getFunctions(auth.app, 'asia-southeast1'),
          functionsSdk
        };
      });
    }
    return firebasePromise;
  }

  function loadAuth() {
    if (!authPromise) {
      authPromise = Promise.all([
        import('https://www.gstatic.com/firebasejs/12.17.1/firebase-app.js'),
        import('https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js')
      ]).then(([appSdk, authSdk]) => {
        const app = appSdk.getApps().length ? appSdk.getApp() : appSdk.initializeApp(FIREBASE_CONFIG);
        return {
          app,
          authSdk,
          auth: authSdk.getAuth(app)
        };
      });
    }
    return authPromise;
  }

  async function verifyRecommendationUser() {
    try {
      const sdk = await loadAuth();
      if (!authListenerAttached) {
        sdk.authSdk.onAuthStateChanged(sdk.auth, user => {
          verifiedUid = user?.uid || '';
          void listenCommunityNotifications(verifiedUid);
          void listenManagerNotifications(user);
          renderFeed();
          renderBellCount();
        }, error => {
          verifiedUid = '';
          void listenCommunityNotifications('');
          panel.querySelector('#pleyz-notification-status').textContent =
            'Community notifications are temporarily unavailable.';
          console.warn('PleyZ notification account could not be verified:', error);
          renderFeed();
        });
        authListenerAttached = true;
      }
      await sdk.auth.authStateReady();
      verifiedUid = sdk.auth.currentUser?.uid || '';
      await listenCommunityNotifications(verifiedUid);
      await listenManagerNotifications(sdk.auth.currentUser);
    } catch (error) {
      verifiedUid = '';
      panel.querySelector('#pleyz-notification-status').textContent =
        'Community notifications are temporarily unavailable.';
      console.warn('PleyZ notification account could not be verified:', error);
    }
  }

  async function getSignedInFirebase() {
    const sdk = await loadFirebase();
    await sdk.auth.authStateReady();
    if (!sdk.auth.currentUser) {
      await new Promise(resolve => {
        const unsubscribe = sdk.authSdk.onAuthStateChanged(sdk.auth, user => {
          unsubscribe();
          resolve(user);
        }, () => resolve(null));
      });
    }
    if (!sdk.auth.currentUser) throw new Error('Sign in to sync notification preferences.');
    return sdk;
  }

  async function syncSettings(sdk) {
    const save = sdk.functionsSdk.httpsCallable(sdk.functions, 'savePleyzNotificationPreferences');
    await save({
      categories: settings.categories,
      pushEnabled: settings.pushEnabled,
      reminderDays: settings.reminderDays
    });
  }

  bell.addEventListener('click', async () => {
    const open = panel.dataset.open !== 'true';
    panel.dataset.open = String(open);
    bell.setAttribute('aria-expanded', String(open));
    if (open) {
      await verifyRecommendationUser();
      if (preferencesNeedSync && verifiedUid) {
        try {
          await syncSettings(await getSignedInFirebase());
          preferencesNeedSync = false;
          panel.querySelector('#pleyz-notification-status').textContent =
            'Only friend requests and community activity appear here.';
        } catch (error) {
          panel.querySelector('#pleyz-notification-status').textContent =
            'Notification preferences could not be synced. Please try again later.';
          console.warn('PleyZ notification preferences could not be synchronized:', error);
        }
      }
      renderFeed();
      renderBellCount();
    }
  });
  panel.querySelector('[data-close]').addEventListener('click', () => {
    panel.dataset.open = 'false';
    bell.setAttribute('aria-expanded', 'false');
  });
  document.addEventListener('click', event => {
    if (panel.dataset.open === 'true' && !panel.contains(event.target) && !bell.contains(event.target)) {
      panel.dataset.open = 'false';
      bell.setAttribute('aria-expanded', 'false');
    }
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && panel.dataset.open === 'true') {
      panel.dataset.open = 'false';
      bell.setAttribute('aria-expanded', 'false');
      bell.focus();
    }
  });
  renderBellCount();
  void verifyRecommendationUser();
})();
