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
        <a href="/pleyz-guide.html">How PleyZ works</a>
      </nav>
      <div class="pleyz-shell-actions">
        <a class="pleyz-shell-button pleyz-random-link" href="/?random=1">Random game</a>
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
})();
