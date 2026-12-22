(function () {
  var url = new URL('e', document.currentScript.src).href, last, ref = document.referrer.split(/[?#]/)[0];
  function send() {
    var path = location.pathname;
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
