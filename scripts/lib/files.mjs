// File helpers shared by the lesson scripts. Text is handled with LF inside the
// scripts; a file that uses CRLF in this checkout keeps CRLF when written.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export const readText = path => readFileSync(path, 'utf8').replace(/\r\n/g, '\n');

export function writeText(path, text) {
  const crlf = existsSync(path) && readFileSync(path, 'utf8').includes('\r\n');
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, crlf ? text.replace(/\r?\n/g, '\r\n') : text);
}

export const readJson = path => JSON.parse(readFileSync(path, 'utf8'));

export const writeJson = (path, value) => writeText(path, JSON.stringify(value, null, 2) + '\n');
