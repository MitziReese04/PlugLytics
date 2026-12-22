const fs = require("fs");
const path = require("path");
const config = require("../public/tester-config");

const links = (part) => [...part.matchAll(/https:\/\/www\.pluglytics\.xyz\/pay\?invoice=(PL-[A-Z0-9]{8})/g)].map((match) => match[1]);

test("every tester and team invoice has exactly one link", () => {
  const [testers, team] = fs.readFileSync(path.join(__dirname, "../docs/week1-tester-links.md"), "utf8").split("## For the PlugLytics team");
  expect(links(testers)).toEqual(config.testerInvoices);
  expect(links(team)).toEqual(config.teamInvoices);
});
