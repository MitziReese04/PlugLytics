// Tells if this is a phone or tablet. The dashboard then shows Albedo first.
// On the tester page the wallet is a browser extension, so the steps do not work on phones. There a
// phone gets a short welcome with one button (tester-start.js). The student guide has Albedo, so its steps stay.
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
  for (const id of ["steps", "stepsLink", "heroText", "heroFree", "safetyWarning", "newWords"]) root.document.getElementById(id).hidden = true;
})(typeof window !== "undefined" ? window : globalThis);
