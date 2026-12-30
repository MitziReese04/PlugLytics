const fs = require("fs");
const path = require("path");
const config = require("../public/tester-config");

const links = (part) => [...part.matchAll(/https:\/\/www\.pluglytics\.xyz\/pay\?invoice=(PL-[A-Z0-9]{8})/g)].map((match) => match[1]);

test("every old private link and team link still has an invoice that the page knows", () => {
  const [testers, team] = fs.readFileSync(path.join(__dirname, "../docs/week1-tester-links.md"), "utf8").split("## For the PlugLytics team");
  expect(links(testers)).toHaveLength(18);
  for (const id of links(testers)) expect([...config.testerInvoices, ...config.publicInvoices]).toContain(id);
  // Only the paid one was not moved to the public link.
  expect(links(testers).filter((id) => !config.publicInvoices.includes(id))).toEqual(config.testerInvoices);
  expect(links(team)).toEqual(config.teamInvoices);
});
