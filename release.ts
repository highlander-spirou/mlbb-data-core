#!/usr/bin/env bun

import { readFile, writeFile } from "node:fs/promises";
import { $ } from "bun";

const args = process.argv.slice(2);

const message = args.find((arg) => !arg.startsWith("--"));

const flag =
  args.find((arg) => arg.startsWith("--"))?.slice(2) ?? "revision";

if (!message) {
  console.error(
    'Usage: bun release.ts "commit message" [--major|--minor|--patch|--revision]',
  );
  process.exit(1);
}

if (!["major", "minor", "patch", "revision"].includes(flag)) {
  console.error(`Invalid version flag: ${flag}`);
  process.exit(1);
}

// Read package.json
const pkg = JSON.parse(await readFile("package.json", "utf8"));

const [major, minor, patch, revision = 0] = pkg.version
  .split(/[.-]/)
  .map(Number);

let nextVersion: string;

switch (flag) {
  case "major":
    nextVersion = `${major + 1}.0.0`;
    break;
  case "minor":
    nextVersion = `${major}.${minor + 1}.0`;
    break;
  case "patch":
    nextVersion = `${major}.${minor}.${patch + 1}`;
    break;
  default:
    nextVersion = `${major}.${minor}.${patch}.${revision + 1}`;
}

// Update package.json
pkg.version = nextVersion;

await writeFile(
  "package.json",
  JSON.stringify(pkg, null, 2) + "\n",
);

console.log(`Version bumped: ${nextVersion}`);

// Git commit all changes
await $`git add .`;
await $`git commit -m ${message}`;

// Create Git tag
const tag = `v${nextVersion}`;

await $`git tag ${tag}`;

console.log(`Created tag: ${tag}`);

// Push commit and tag
await $`git push origin HEAD`;
await $`git push origin ${tag}`;

console.log(`🚀 Released ${tag}`);
