const { isPhone } = require("../public/tester-phone");

const agent = (text) => `Mozilla/5.0 (${text}`;

test("phones and tablets are recognized", () => {
  for (const text of ["iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148 Twitter for iPhone", "Linux; Android 15; Pixel 9) Chrome/140.0 Mobile Safari/537.36", "Android 15; Mobile; rv:140.0) Firefox/140.0"]) {
    expect(isPhone({ userAgent: agent(text), maxTouchPoints: 5 })).toBe(true);
  }
  expect(isPhone({ userAgent: agent("Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15"), maxTouchPoints: 5 })).toBe(true);
});

test("laptops are not phones, also with a touch screen", () => {
  for (const [text, maxTouchPoints] of [["Windows NT 10.0; Win64; x64) Chrome/140.0 Safari/537.36 Edg/140.0", 10], ["Windows NT 10.0; Win64; x64; rv:140.0) Firefox/140.0", 0], ["Macintosh; Intel Mac OS X 10_15_7) Chrome/140.0 Safari/537.36", 0], ["X11; Linux x86_64) Chrome/140.0", 0]]) {
    expect(isPhone({ userAgent: agent(text), maxTouchPoints })).toBe(false);
  }
});
