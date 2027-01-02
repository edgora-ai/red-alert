// Reusable Platform Mobile UI — Generic Android Back-Button & Modal Pause Stack Controller
// Zero game-specific imports: coordinates layered modals, settings pause/resume, and active tool cancellation
// identically across Red Alert, Star Rift, Dune, or any future mobile WebView cartridge.

export function createMobileModalStack({
  getElementById = id => (typeof document !== 'undefined' ? document.getElementById(id) : null),
  queryOpenDialogs = () => (typeof document !== 'undefined' ? [...document.querySelectorAll('dialog[open]')] : []),
  blockingOverlayIds = ['helpPanel', 'techTreePanel'],
  dismissibleOverlayIds = ['helpPanel', 'techTreePanel', 'audienceConsoleDrawer'],
  hideAttrOnDismissIds = ['audienceConsoleDrawer'],
  settingsId = 'settings',
  isPortraitGuardOpen = () => false,
  dismissPortraitGuard = () => {},
  isInfoPopOpen = () => false,
  dismissInfoPop = () => {},
  isDrawerOpen = () => false,
  closeDrawer = () => {},
  isMatchActive = () => false,
  isMatchEnded = () => false,
  canPauseMatch = () => false,
  isPaused = () => false,
  setPaused = () => {},
  onOpenSettings = () => {},
  onCancelActiveMode = () => false,
  onReturnToLobby = () => {},
} = {}) {
  let pausedByBack = false;
  const hideAttrSet = new Set(hideAttrOnDismissIds);

  function isElVisible(el) {
    return Boolean(el && !el.hidden && !el.classList?.contains?.('hidden'));
  }

  function hasBlockingModalOpen() {
    const settings = getElementById(settingsId);
    if (isElVisible(settings)) return true;
    for (const id of blockingOverlayIds) {
      if (isElVisible(getElementById(id))) return true;
    }
    return false;
  }

  function maybeResumeBackPause() {
    if (!pausedByBack || hasBlockingModalOpen()) return false;
    pausedByBack = false;
    if (isPaused()) setPaused(false);
    return true;
  }

  function closeSettings() {
    const settings = getElementById(settingsId);
    settings?.classList?.add?.('hidden');
    maybeResumeBackPause();
  }

  function reset() {
    pausedByBack = false;
  }

  function handleBack() {
    if (isPortraitGuardOpen()) {
      dismissPortraitGuard();
      return true;
    }
    const openDialogs = queryOpenDialogs();
    if (openDialogs.length) {
      openDialogs[openDialogs.length - 1].close?.();
      return true;
    }
    if (isInfoPopOpen()) {
      dismissInfoPop();
      return true;
    }
    for (const id of dismissibleOverlayIds) {
      const el = getElementById(id);
      if (isElVisible(el)) {
        if (hideAttrSet.has(id)) el.hidden = true;
        el.classList?.add?.('hidden');
        maybeResumeBackPause();
        return true;
      }
    }
    if (isDrawerOpen()) {
      closeDrawer();
      return true;
    }
    const settings = getElementById(settingsId);
    if (isElVisible(settings)) {
      closeSettings();
      return true;
    }
    if (isMatchActive() && isMatchEnded()) {
      onReturnToLobby();
      return true;
    }
    if (isMatchActive() && !isMatchEnded()) {
      if (onCancelActiveMode()) return true;
      if (settings) {
        onOpenSettings();
        settings.classList?.remove?.('hidden');
        if (canPauseMatch() && !isPaused()) {
          setPaused(true);
          pausedByBack = true;
        }
        return true;
      }
    }
    return false;
  }

  return {
    handleBack,
    hasBlockingModalOpen,
    maybeResumeBackPause,
    closeSettings,
    reset,
    get pausedByBack() { return pausedByBack; },
  };
}
