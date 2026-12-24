// Copies Firebase's sign-in helper into __/auth/ so Google sign-in runs on our own domain (needed on iPhone).
//   node tools/sync-auth-helper.mjs     Run it now and then, or if sign-in breaks, then commit and push.
import { mkdirSync, writeFileSync } from "node:fs";

const SOURCE = "https://tubc-2027.firebaseapp.com/__/auth/";
const FILES = { handler: "handler.html", "handler.js": "handler.js", "experiments.js": "experiments.js", iframe: "iframe.html", "iframe.js": "iframe.js", links: "links.html", "links.js": "links.js" };
const copies = await Promise.all(Object.entries(FILES).map(async ([from, to]) => {
  const response = await fetch(SOURCE + from);
  if (!response.ok) throw new Error(from + ": " + response.status);
  return [to, await response.text()];
}));
mkdirSync("__/auth", { recursive: true });
for (const [to, text] of copies) writeFileSync("__/auth/" + to, text);
console.log("Updated " + copies.length + " files in __/auth/");
