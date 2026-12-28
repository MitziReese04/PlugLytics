// Collects the license texts of the other packages that are packed into walletconnect.js.
import { copyFileSync, existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";

const out = "../../public/vendor/walletconnect/";
const code = readFileSync(`${out}walletconnect.js`, "utf8");
const folders = [...new Set([...code.matchAll(/^ *\/\/ ((?:node_modules\/(?:@[^/\s]+\/)?[^/\s]+\/)+)/gm)].map((match) => match[1]))].sort();
const missing = [];
const parts = folders.flatMap((folder) => {
  const info = JSON.parse(readFileSync(`${folder}package.json`, "utf8"));
  if (info.license === "SEE LICENSE IN LICENSE.md") return []; // WalletConnect's own: LICENSE.md
  const file = existsSync(folder) && readdirSync(folder).find((name) => /^licen[cs]e/i.test(name));
  if (!file) missing.push(`${info.name} ${info.version} (${info.license})`);
  return [`${info.name} ${info.version} (${info.license})\n\n${file ? readFileSync(folder + file, "utf8").trim() : `The package has no license file. Author: ${info.author?.name || info.author || "see " + (info.repository?.url || info.name)}`}\n`];
});
copyFileSync("node_modules/@walletconnect/sign-client/LICENSE.md", `${out}LICENSE.md`);
writeFileSync(`${out}OTHER-LICENSES.txt`, parts.join(`\n${"-".repeat(70)}\n\n`).replace(/\r\n/g, "\n"));
console.log(`${parts.length} other packages. Without a license file: ${missing.join(", ") || "none"}`);
