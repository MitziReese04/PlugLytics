// The wallet is a browser extension, so the test does not work on phones. Says so, and hides the steps.
(function (root) {
  function isPhone({ userAgent = "", maxTouchPoints = 0 }) {
    if (/Android|iPhone|iPad|iPod|Mobile/i.test(userAgent)) return true;
    return /Macintosh/.test(userAgent) && maxTouchPoints > 1; // An iPad says that it is a Mac.
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { isPhone };
    return;
  }

  if (!isPhone(root.navigator)) return;
  root.document.getElementById("phoneMessage").hidden = false;
  root.document.getElementById("steps").hidden = true;
})(typeof window !== "undefined" ? window : globalThis);
