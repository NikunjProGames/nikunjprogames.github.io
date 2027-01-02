(() => {
  const lowPowerDevice = navigator.connection?.saveData === true
    || (navigator.hardwareConcurrency > 0 && navigator.hardwareConcurrency <= 4)
    || (navigator.deviceMemory > 0 && navigator.deviceMemory <= 4);
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (lowPowerDevice) document.documentElement.classList.add('low-power-device');
  if (!document.body) return;

  const isHomepage = location.pathname === '/' || location.pathname === '/index.html';
  const addStylesheet = (id, href) => {
    if (document.getElementById(id)) return;
    const stylesheet = document.createElement('link');
    stylesheet.id = id;
    stylesheet.rel = 'stylesheet';
    stylesheet.href = href;
    document.head.appendChild(stylesheet);
  };
  const addScript = (src, { async = true, type } = {}) => {
    if (document.querySelector(`script[src="${src}"]`)) return;
    const script = document.createElement('script');
    script.src = src;
    script.async = async;
    if (type) script.type = type;
    document.head.appendChild(script);
  };

  addStylesheet('pleyz-redesign-stylesheet', '/pleyz-redesign.css?v=20261210b');

  if (!lowPowerDevice && !reducedMotion && !document.getElementById('pleyz-cosmic-scene')) {
    const scene = document.createElement('div');
    scene.id = 'pleyz-cosmic-scene';
    scene.setAttribute('aria-hidden', 'true');
    [
      ['ship2.png', 'ship ship-one'],
      ['ship3.png', 'ship ship-two'],
      ['line3.png', 'comet comet-one'],
      ['line7.png', 'comet comet-two'],
      ['man1.png', 'silhouette silhouette-one'],
      ['man2.png', 'silhouette silhouette-two'],
      ['Robot.png', 'robot']
    ].forEach(([src, className]) => {
      const sprite = document.createElement('img');
      sprite.src = `/${src}`;
      sprite.alt = '';
      sprite.decoding = 'async';
      sprite.loading = 'lazy';
      sprite.className = `pleyz-cosmic-sprite ${className}`;
      scene.appendChild(sprite);
    });
    document.body.prepend(scene);
  }

  if (isHomepage) return;
  if (document.getElementById('pleyz-site-nav')) return;

  const categories = [
    ['Action', '/action-games/'],
    ['Adventure', '/adventure-games/'],
    ['Arcade', '/arcade-games/'],
    ['Casual', '/casual-games/'],
    ['Horror', '/scary-games/'],
    ['Multiplayer', '/multiplayer-games/'],
    ['Puzzle', '/puzzle-games/'],
    ['Racing', '/racing-games/'],
    ['Simulation', '/simulation-games/'],
    ['Sports', '/sports-games/'],
    ['Strategy', '/strategy-games/'],
    ['Skill', '/skill-games/']
  ];

  const shell = document.createElement('div');
  shell.id = 'pleyz-site-nav';
  shell.innerHTML = `
    <header id="pleyz-mobile-bar" class="pleyz-global-header">
      <a class="pleyz-shell-brand" href="/" aria-label="PleyZ home">PleyZ<span>Games worth playing</span></a>
      <nav class="pleyz-primary-navigation" aria-label="Primary">
        <a href="/">Home</a>
        <a href="/#games">Games</a>
        <a href="/messages.html">Messages</a>
        <a href="/faq.html">FAQ</a>
        <a href="/about-us.html">About Us</a>
        <a href="/pleyz-guide.html">How PleyZ works</a>
      </nav>
      <div class="pleyz-shell-actions">
        <a class="pleyz-shell-button pleyz-random-link" href="/?random=1"><span class="pleyz-random-desktop">Random game</span><span class="pleyz-random-mobile">Random</span></a>
        <div id="notification-center-slot"></div>
        <a class="pleyz-shell-button pleyz-signin-link" href="/?signin=1">Sign in</a>
      </div>
    </header>
    <nav id="pleyz-category-rail" aria-label="Browse game categories"></nav>
  `;
  document.body.prepend(shell);
  document.body.classList.add('pleyz-site-shell-active');
  document.body.classList.toggle('pleyz-immersive-game', Boolean(document.querySelector('.game-viewport')));
  document.addEventListener('click', event => {
    const link = event.target.closest?.('a[href]');
    if (!link || new URL(link.href, location.href).searchParams.get('random') !== '1') return;
    event.preventDefault();
    event.stopPropagation();
    const launch = () => window.pleyzLaunchRandomGame?.();
    if (window.pleyzLaunchRandomGame) launch();
    else window.addEventListener('pleyz-random-game-ready', launch, { once: true });
  }, true);

  const categoryNav = shell.querySelector('#pleyz-category-rail');
  categories.forEach(([label, slug]) => {
    const link = document.createElement('a');
    link.className = 'pleyz-category-link';
    link.href = slug;
    link.textContent = label;
    categoryNav.appendChild(link);
  });

  const profileLink = shell.querySelector('.pleyz-signin-link');
  function updateProfileLink(signedIn) {
    profileLink.href = signedIn ? '/account.html' : '/?signin=1';
    profileLink.textContent = signedIn ? 'Profile' : 'Sign in';
    profileLink.setAttribute('aria-label', signedIn ? 'Open your PleyZ profile' : 'Sign in to PleyZ');
    profileLink.classList.toggle('is-profile', signedIn);
  }
  updateProfileLink(Boolean(localStorage.getItem('nikunj_current_username')?.trim()));
  window.addEventListener('storage', event => {
    if (event.key === 'nikunj_current_username') {
      updateProfileLink(Boolean(event.newValue?.trim()));
    }
  });
  window.addEventListener('pleyz-auth-state-change', event => {
    updateProfileLink(Boolean(event.detail));
  });

  addScript('/image-loading.js');
  addStylesheet('site-interactions-stylesheet', '/site-interactions.css?v=2d-motion-20261125b');
  addScript('/site-interactions.js?v=2d-motion-20261125b');
  addScript('/pleyz-effects.js?v=2d-motion-20261125b', { async: true, type: 'module' });
  addScript('/notification-center.js');
  addScript('/random-game.js');

  if (document.querySelector('.game-viewport, .game-frame')) {
    const friendDock = document.createElement('aside');
    friendDock.className = 'pleyz-friend-dock';
    friendDock.innerHTML = `
      <button type="button" class="pleyz-friend-dock-toggle" aria-expanded="false">Friends</button>
      <div class="pleyz-friend-dock-panel" hidden>
        <div class="pleyz-friend-dock-head"><strong>Your friends</strong><a href="/messages.html">Open chats</a></div>
        <div class="pleyz-friend-dock-list">Sign in to see friends playing.</div>
      </div>
    `;
    document.body.appendChild(friendDock);
    const toggle = friendDock.querySelector('.pleyz-friend-dock-toggle');
    const panel = friendDock.querySelector('.pleyz-friend-dock-panel');
    const list = friendDock.querySelector('.pleyz-friend-dock-list');
    toggle.addEventListener('click', () => {
      const open = panel.hidden;
      panel.hidden = !open;
      toggle.setAttribute('aria-expanded', String(open));
    });

    async function initFriendPresence() {
      try {
        const [{ getApp }, authModule, firestoreModule] = await Promise.all([
          import('https://www.gstatic.com/firebasejs/12.17.1/firebase-app.js'),
          import('https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js'),
          import('https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js')
        ]);
        const auth = authModule.getAuth(getApp());
        await auth.authStateReady();
        if (!auth.currentUser || auth.currentUser.isAnonymous) {
          list.textContent = 'Sign in to see friends and open chats.';
          return;
        }
        const db = firestoreModule.getFirestore(getApp());
        const activeGame = (() => {
          try { return JSON.parse(sessionStorage.getItem('pleyz_active_game') || 'null'); }
          catch (_) { return null; }
        })();
        const gameId = activeGame?.id ? String(activeGame.id) : location.pathname;
        const gameName = activeGame?.name || document.querySelector('h1')?.textContent?.trim() || 'PleyZ game';
        const presenceRef = firestoreModule.doc(db, 'communityPresence', auth.currentUser.uid);
        await firestoreModule.setDoc(presenceRef, {
          gameId,
          gameName,
          gamePath: location.pathname,
          updatedAt: firestoreModule.serverTimestamp()
        });
        window.addEventListener('pagehide', () => {
          void firestoreModule.deleteDoc(presenceRef).catch(() => {});
        }, { once: true });
        const friendsQuery = firestoreModule.query(
          firestoreModule.collection(db, 'communityFriends', auth.currentUser.uid, 'items'),
          firestoreModule.limit(100)
        );
        firestoreModule.onSnapshot(friendsQuery, async snapshot => {
          const friends = snapshot.docs.map(item => ({ uid: item.id, ...item.data() }));
          list.replaceChildren();
          if (!friends.length) {
            list.textContent = 'No accepted friends yet.';
            return;
          }
          await Promise.all(friends.map(async friend => {
            const presence = await firestoreModule.getDoc(firestoreModule.doc(db, 'communityPresence', friend.uid));
            const row = document.createElement('a');
            row.href = `/messages.html?friend=${encodeURIComponent(friend.uid)}`;
            row.className = 'pleyz-friend-dock-row';
            const recent = presence.exists()
              && Number(presence.updateTime?.toMillis?.() || 0) > Date.now() - 10 * 60 * 1000;
            row.innerHTML = `<strong></strong><small></small>`;
            row.querySelector('strong').textContent = friend.friendUsername || 'PleyZ friend';
            row.querySelector('small').textContent = recent
              ? `Playing ${presence.data().gameName}`
              : 'Open chat';
            list.appendChild(row);
          }));
        }, error => {
          console.warn('Could not load friend presence:', error);
          list.textContent = 'Friends are temporarily unavailable.';
        });
      } catch (error) {
        console.warn('Could not initialize friend presence:', error);
        list.textContent = 'Friends are temporarily unavailable.';
      }
    }
    void initFriendPresence();
  }
})();
