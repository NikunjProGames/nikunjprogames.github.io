(() => {
  const revealSelector = '.scroll-reveal, .pleyz-reveal';
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const lowPower = document.documentElement.classList.contains('low-power-device');
  const motionEnabled = !reducedMotion && !lowPower;
  const observed = new WeakSet();
  let revealObserver = null;
  let titleObserver = null;

  function markVisible(element) {
    element.classList.add('is-visible');
  }

  function reveal(element) {
    markVisible(element);
  }

  function observeReveal(element) {
    if (!(element instanceof Element) || !element.matches(revealSelector)) return;
    if (observed.has(element) || element.classList.contains('is-visible')) return;
    observed.add(element);
    if (!motionEnabled || !revealObserver) {
      markVisible(element);
    } else {
      revealObserver.observe(element);
    }
  }

  function observeReveals(root = document) {
    const rootMatch = root instanceof Element && root.matches(revealSelector) ? [root] : [];
    [...rootMatch, ...root.querySelectorAll(revealSelector)].forEach(observeReveal);
  }

  function splitIntoCharacters(element) {
    const label = element.textContent.trim();
    if (!label) return [];

    element.setAttribute('aria-label', label);
    const characters = Array.from(label, character => {
      const span = document.createElement('span');
      span.className = 'pleyz-title-character';
      span.setAttribute('aria-hidden', 'true');
      span.textContent = character === ' ' ? '\u00a0' : character;
      return span;
    });
    element.replaceChildren(...characters);
    return characters;
  }

  function animateTitle(title) {
    if (typeof title.animate !== 'function') return;
    if (title.matches('#trending .trending-intro .section-title')) {
      const characters = splitIntoCharacters(title);
      if (!characters.length) return;
      characters.forEach((character, index) => {
        const animation = character.animate([
          { opacity: 0, transform: 'translateY(14px) rotateX(-65deg)' },
          { opacity: 1, transform: 'translateY(0) rotateX(0)' }
        ], {
          duration: 420,
          delay: index * 45,
          easing: 'cubic-bezier(.2,.8,.2,1)',
          fill: 'both'
        });
        animation.onfinish = () => animation.cancel();
      });
      return;
    }

    const animation = title.animate([
      { opacity: 0, transform: 'translateX(-56px)' },
      { opacity: 1, transform: 'translateX(0)' }
    ], {
      duration: 720,
      easing: 'cubic-bezier(.22,1,.36,1)',
      fill: 'both'
    });
    animation.onfinish = () => animation.cancel();
  }

  function initializeTitleAnimations() {
    const titles = document.querySelectorAll('.section-title, #about-heading');
    if (!titles.length) return;

    if (!('IntersectionObserver' in window)) {
      titles.forEach(animateTitle);
      return;
    }

    titleObserver = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        titleObserver.unobserve(entry.target);
        animateTitle(entry.target);
      });
    }, { rootMargin: '0px 0px -10% 0px', threshold: 0.15 });

    titles.forEach(title => titleObserver.observe(title));
  }

  if ('IntersectionObserver' in window && motionEnabled) {
    revealObserver = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        revealObserver.unobserve(entry.target);
        reveal(entry.target);
      });
    }, { rootMargin: '0px 0px -7% 0px', threshold: 0.08 });
  }

  observeReveals();
  if ('MutationObserver' in window) {
    const discoveryObserver = new MutationObserver(records => {
      records.forEach(record => {
        if (record.type === 'attributes') observeReveal(record.target);
        else record.addedNodes.forEach(node => {
          if (node.nodeType === Node.ELEMENT_NODE) observeReveals(node);
        });
      });
    });
    discoveryObserver.observe(document.body, {
      attributes: true,
      attributeFilter: ['class'],
      childList: true,
      subtree: true
    });
  }

  if (motionEnabled) initializeTitleAnimations();
})();
