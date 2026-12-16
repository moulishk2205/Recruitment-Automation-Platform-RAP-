#!/usr/bin/env node
/**
 * Create the Requirement Database (RDB) passcode hash.
 *
 * Asks for the passcode twice without echoing it, then prints ONLY its bcrypt
 * hash to stdout, so it can be piped straight into Vercel and the passcode itself
 * is never written to a file, the repo, or shell history:
 *
 *     node scripts/set-rdb-passcode.js | vercel env add RDB_PASSCODE_HASH --environment production --sensitive --force --yes
 *
 * Then redeploy the backend (vercel deploy --prod). Run the same line again to
 * change the passcode: --force replaces the old one, and every open RDB pass
 * stops working at the next redeploy.
 */
'use strict';

const bcrypt = require('bcryptjs');

const MIN_LENGTH = 12;

function ask(question) {
  return new Promise((resolve) => {
    const input = process.stdin;
    process.stderr.write(question);
    let value = '';
    input.setRawMode(true);
    input.resume();
    input.setEncoding('utf8');
    // A paste arrives as one chunk, so handle it character by character:
    // Enter must end the entry, never become part of the passcode.
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n' || ch === '\u0004') {
          input.setRawMode(false);
          input.pause();
          input.removeListener('data', onData);
          process.stderr.write('\n');
          resolve(value);
          return;
        }
        if (ch === '\u0003') {
          process.stderr.write('\n');
          process.exit(130);
        }
        if (ch === '\u007f' || ch === '\b') {
          value = value.slice(0, -1);
        } else if (ch >= ' ') {
          value += ch;
        }
      }
    };
    input.on('data', onData);
  });
}

async function main() {
  if (!process.stdin.isTTY) {
    process.stderr.write('Run this in a terminal: it needs to read the passcode from the keyboard.\n');
    process.exit(1);
  }
  const first = await ask(`New RDB passcode (at least ${MIN_LENGTH} characters): `);
  if (first.length < MIN_LENGTH) {
    process.stderr.write(`Too short: use at least ${MIN_LENGTH} characters.\n`);
    process.exit(1);
  }
  const second = await ask('Type it again: ');
  if (first !== second) {
    process.stderr.write('The two entries do not match. Nothing was changed.\n');
    process.exit(1);
  }
  process.stdout.write(bcrypt.hashSync(first, 12));
  process.stderr.write('Hash created. Share the passcode only with the people who should see the RDB.\n');
}

main();
