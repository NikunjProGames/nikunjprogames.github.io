(() => {
  if (location.pathname === '/' || location.pathname === '/index.html') return;

  let gamePoolPromise;
  let animationTimer = 0;
  let animating = false;
  let selectionToken = 0;
  const dialog = document.createElement('dialog');
  dialog.className = 'random-game-dialog';
  dialog.setAttribute('aria-labelledby', 'pleyz-random-game-title');
  dialog.innerHTML = `
    <button class="random-game-close" type="button" aria-label="Cancel game selection">×</button>
    <p class="random-game-kicker">A little PleyZ surprise</p>
    <h2 id="pleyz-random-game-title">Finding your next game</h2>
    <p class="random-game-status" aria-live="polite">Picking a game from the PleyZ library...</p>
    <div class="random-game-stage" aria-hidden="true"></div>`;
  document.body.appendChild(dialog);

  const stage = dialog.querySelector('.random-game-stage');
  const status = dialog.querySelector('.random-game-status');

  function loadGamePool() {
    if (!gamePoolPromise) {
      gamePoolPromise = fetch('/random-game-library.json')
        .then(response => {
          if (!response.ok) throw new Error(`Game library request failed (${response.status}).`);
          return response.json();
        })
        .then(games => {
          const validGames = Array.isArray(games) ? games.filter(game => {
            const target = String(game?.iframeUrl || '').trim();
            if (!game?.name || !target || /^#|^javascript:|^mailto:|^tel:/i.test(target)
              || /placeholder|coming soon|tbd|soon/i.test(target)) return false;
            try {
              return ['http:', 'https:'].includes(new URL(target, location.origin).protocol);
            } catch {
              return false;
            }
          }) : [];
          if (!validGames.length) throw new Error('The random game library is empty.');
          return validGames;
        })
        .catch(error => {
          gamePoolPromise = null;
          throw error;
        });
    }
    return gamePoolPromise;
  }

  function rememberGame(game, target) {
    try {
      sessionStorage.setItem('pleyz_active_game', JSON.stringify({
        id: Number(game.id),
        path: target.pathname
      }));
    } catch (error) {
      console.warn('PleyZ could not save the active random game:', error);
    }

    let username = '';
    try {
      username = localStorage.getItem('nikunj_current_username')?.trim() || '';
    } catch (error) {
      console.warn('PleyZ could not read the current player:', error);
      return;
    }
    if (!username) return;

    try {
      const gameId = Number(game.id);
      if (!Number.isSafeInteger(gameId)) return;
      const recentKey = `nikunj_recent_games_${username}`;
      const recent = JSON.parse(localStorage.getItem(recentKey) || '[]')
        .filter(entry => entry.id !== gameId);
      recent.unshift({ id: gameId, name: game.name, color: '#8B00FF' });
      localStorage.setItem(recentKey, JSON.stringify(recent.slice(0, 5)));

      const historyKey = `pleyz_play_history_${username}`;
      const history = JSON.parse(localStorage.getItem(historyKey) || '{}');
      const previous = history[gameId] || {};
      history[gameId] = { plays: Number(previous.plays || 0) + 1, lastPlayed: Date.now() };
      const boundedHistory = Object.fromEntries(
        Object.entries(history)
          .sort((first, second) => Number(second[1].lastPlayed || 0) - Number(first[1].lastPlayed || 0))
          .slice(0, 100)
      );
      localStorage.setItem(historyKey, JSON.stringify(boundedHistory));
    } catch (error) {
      console.warn('PleyZ could not save the random game to recent activity:', error);
    }
  }

  function startSelection(pool, selected) {
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const cards = Array.from({ length: 5 }, (_, index) => {
      const card = document.createElement('div');
      card.className = `random-game-card${index === 2 ? ' is-center' : ''}`;
      card.setAttribute('aria-hidden', 'true');
      const image = document.createElement('img');
      image.alt = '';
      image.loading = 'eager';
      const name = document.createElement('span');
      card.append(image, name);
      stage.appendChild(card);
      return { card, image, name };
    });

    let frame = 0;
    const revealNext = () => {
      if (!dialog.open) return;
      const finalFrame = reducedMotion || frame >= 7;
      cards.forEach(({ card, image, name }, index) => {
        const game = finalFrame && index === 2
          ? selected
          : pool[Math.floor(Math.random() * pool.length)];
        card.classList.toggle('is-selected', finalFrame && index === 2);
        name.textContent = game.name || 'Play a game';
        image.src = game.imageUrl || '';
        image.hidden = !game.imageUrl;
      });
      if (finalFrame) {
        status.textContent = `Your pick: ${selected.name || 'a PleyZ game'}`;
        animationTimer = window.setTimeout(() => {
          const target = new URL(selected.iframeUrl, location.origin);
          rememberGame(selected, target);
          dialog.close();
          location.assign(target.href);
        }, reducedMotion ? 180 : 520);
        return;
      }
      frame += 1;
      animationTimer = window.setTimeout(revealNext, 135);
    };
    revealNext();
  }

  async function launchRandomGame() {
    if (animating) return;
    animating = true;
    const token = ++selectionToken;
    dialog.showModal();
    status.textContent = 'Loading the PleyZ game library...';
    try {
      const pool = await loadGamePool();
      if (!dialog.open || token !== selectionToken) return;
      const selected = pool[Math.floor(Math.random() * pool.length)];
      status.textContent = 'Picking a game from the PleyZ library...';
      startSelection(pool, selected);
    } catch (error) {
      if (token !== selectionToken) return;
      console.error('PleyZ could not start random game selection:', error);
      status.textContent = 'The game list could not be loaded. Please try again.';
      animating = false;
    }
  }

  dialog.querySelector('.random-game-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    selectionToken += 1;
    window.clearTimeout(animationTimer);
    animationTimer = 0;
    stage.replaceChildren();
    animating = false;
  });
  document.addEventListener('click', event => {
    const link = event.target.closest?.('a[href]');
    if (!link) return;
    const target = new URL(link.href, location.href);
    if (target.searchParams.get('random') !== '1') return;
    event.preventDefault();
    void launchRandomGame();
  });

  if (new URLSearchParams(location.search).get('random') === '1') {
    const currentUrl = new URL(location.href);
    currentUrl.searchParams.delete('random');
    history.replaceState(
      history.state,
      '',
      `${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`
    );
    void launchRandomGame();
  }
  window.pleyzLaunchRandomGame = launchRandomGame;
  window.dispatchEvent(new Event('pleyz-random-game-ready'));
})();
