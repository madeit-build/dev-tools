#!/usr/bin/env node
// Lists every symlink under a directory that would not survive an install:
// one whose target is missing, or sits outside that directory.
//
//   node plugin/links.mjs <directory> [--delete]
//
// "Outside" is the test that matters. A link back into the repository
// resolves on the machine that built it and nowhere else, so asking only
// whether a link resolves passes on the build runner and ships it anyway.
import { lstatSync, readdirSync, realpathSync, unlinkSync } from "node:fs";
import { join, sep } from "node:path";

const [given, flag] = process.argv.slice(2);
if (!given) {
  console.error("usage: node plugin/links.mjs <directory> [--delete]");
  process.exit(2);
}
const root = realpathSync(given);

function* links(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    const stat = lstatSync(path);
    if (stat.isSymbolicLink()) yield path;
    else if (stat.isDirectory()) yield* links(path);
  }
}

const leaving = [...links(root)].filter((link) => {
  try {
    const target = realpathSync(link);
    return target !== root && !target.startsWith(root + sep);
  } catch {
    return true;
  }
});

for (const link of leaving) {
  if (flag === "--delete") unlinkSync(link);
  else console.log(link);
}
if (flag !== "--delete" && leaving.length > 0) process.exit(1);
