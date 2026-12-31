// Tells if this is a phone or tablet. The dashboard then shows Albedo first.
// On the tester page the wallet is a browser extension, so the test does not work on phones.
// There it points to the student demo, and hides the steps. The student guide has Albedo, so its steps stay.
(function (root) {
  function isPhone({ userAgent = "", maxTouchPoints = 0 }) {
    if (/Android|iPhone|iPad|iPod|Mobile/i.test(userAgent)) return true;
    return /Macintosh/.test(userAgent) && maxTouchPoints > 1; // An iPad says that it is a Mac.
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { isPhone };
    return;
  }

  root.DeviceCheck = { isPhone };
  const message = root.document.getElementById("phoneMessage");
  if (!message || !isPhone(root.navigator) || /\/student-pay\.html$/.test(root.location.pathname)) return;
  message.hidden = false;
  root.document.getElementById("steps").hidden = true;
})(typeof window !== "undefined" ? window : globalThis);
