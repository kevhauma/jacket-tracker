(function () {
  var script = document.currentScript, url = new URL('e', script.src).href, last, ref = document.referrer.split(/[?#]/)[0];
  // data-mask="/display/,/remote/": the segment after each prefix (a secret or an id) is sent as :id
  var mask = (script.getAttribute('data-mask') || '').split(',').filter(Boolean);
  function send() {
    var path = location.pathname;
    for (var i = 0; i < mask.length; i++) {
      if (path.indexOf(mask[i]) === 0) path = mask[i] + path.slice(mask[i].length).replace(/^[^/]+/, ':id');
    }
    if (path === last) return;
    last = path;
    navigator.sendBeacon(url, JSON.stringify({
      path: path, referrer: ref, sw: screen.width, sh: screen.height,
      vw: innerWidth, vh: innerHeight, lang: navigator.language,
    }));
    ref = ''; // later views are in-site navigation
  }
  var push = history.pushState;
  history.pushState = function () {
    push.apply(history, arguments);
    send();
  };
  addEventListener('popstate', send);
  send();
})();
