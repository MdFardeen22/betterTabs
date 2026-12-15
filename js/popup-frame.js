(() => {
  'use strict';
  if (window.top === window || window.parent !== window.top) return;
  const EXT_ORIGIN = chrome.runtime.getURL('').replace(/\/$/, '');
  if (location.ancestorOrigins?.[0] !== EXT_ORIGIN) return;

  const postState = () => {
    const nav = window.navigation;
    const canBack = nav ? Boolean(nav.canGoBack) : history.length > 1;
    const canForward = nav ? Boolean(nav.canGoForward) : false;
    try {
      window.top.postMessage(
        { type: 'bettertab-popup-state', canBack, canForward, url: location.href },
        EXT_ORIGIN,
      );
    } catch { /* ignore if parent detached */ }
  };

  window.addEventListener('message', (e) => {
    if (e.source !== window.top || e.origin !== EXT_ORIGIN) return;
    if (e.data?.type !== 'bettertab-popup-nav') return;
    const nav = window.navigation;
    if (e.data.dir === 'back') {
      if (nav?.canGoBack) nav.back();
      else history.back();
    } else if (e.data.dir === 'forward') {
      if (nav?.canGoForward) nav.forward();
      else history.forward();
    } else if (e.data.dir === 'reload') {
      location.reload();
    }
    setTimeout(postState, 50);
  });

  if (window.navigation) {
    window.navigation.addEventListener('currententrychange', postState);
    window.navigation.addEventListener('navigatesuccess', postState);
  }
  window.addEventListener('DOMContentLoaded', postState, { once: true });
  window.addEventListener('pageshow', postState);
  window.addEventListener('popstate', postState);
  window.addEventListener('hashchange', postState);
  postState();
})();
