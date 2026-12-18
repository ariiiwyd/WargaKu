#!/usr/bin/env node
// Enkripsi/dekripsi berkas cadangan WargaKu (AES-256-GCM, kunci dari kata sandi via scrypt).
//
//   node scripts/backup/crypt.mjs encrypt <masuk> <keluar>
//   node scripts/backup/crypt.mjs decrypt <masuk.enc> <keluar>
//
// Kata sandi dibaca dari env BACKUP_PASSPHRASE; bila kosong, ditanyakan tanpa ditampilkan.
// Format: "WKBAK1" | salt 16 | iv 12 | ciphertext | tag 16. Berkas yang diubah atau kata
// sandi yang salah selalu ditolak (tag GCM), dan hasil setengah jadi dihapus.
import { createCipheriv, createDecipheriv, randomBytes, scrypt } from 'node:crypto';
import { closeSync, createReadStream, createWriteStream, openSync, readSync, renameSync, rmSync, statSync } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';

const MAGIC = Buffer.from('WKBAK1');
const SALT = 16, IV = 12, TAG = 16, HEADER = MAGIC.length + SALT + IV;
const KDF = { N: 2 ** 17, r: 8, p: 1, maxmem: 256 * 1024 * 1024 };
const MIN_PASS = 16;

const die = (msg) => {
  console.error(`✗ ${msg}`);
  process.exit(1);
};

async function askHidden(label) {
  if (!process.stdin.isTTY) die('BACKUP_PASSPHRASE belum diisi.');
  process.stderr.write(label);
  process.stdin.setRawMode(true);
  process.stdin.resume();
  let s = '';
  return new Promise((resolve) => {
    const onData = (buf) => {
      for (const ch of buf.toString('utf8')) {
        if (ch === '\r' || ch === '\n') {
          process.stdin.setRawMode(false);
          process.stdin.pause();
          process.stdin.off('data', onData);
          process.stderr.write('\n');
          return resolve(s);
        }
        if (ch === '\u0003') process.exit(130);
        if (ch === '\u007f' || ch === '\b') s = s.slice(0, -1);
        else s += ch;
      }
    };
    process.stdin.on('data', onData);
  });
}

const deriveKey = (pass, salt) => promisify(scrypt)(pass.normalize('NFC'), salt, 32, KDF);

async function encrypt(src, dst, pass) {
  if (pass.length < MIN_PASS) die(`Kata sandi cadangan minimal ${MIN_PASS} karakter.`);
  const salt = randomBytes(SALT), iv = randomBytes(IV);
  const cipher = createCipheriv('aes-256-gcm', await deriveKey(pass, salt), iv);
  const tmp = `${dst}.part`;
  try {
    await pipeline(createReadStream(src), cipher, async function* (body) {
      yield Buffer.concat([MAGIC, salt, iv]);
      for await (const chunk of body) yield chunk;
      yield cipher.getAuthTag();
    }, createWriteStream(tmp, { mode: 0o600 }));
    renameSync(tmp, dst);
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
}

async function decrypt(src, dst, pass) {
  const size = statSync(src).size;
  if (size < HEADER + TAG) die('Berkas terlalu kecil untuk cadangan WargaKu.');
  const fd = openSync(src, 'r');
  const head = Buffer.alloc(HEADER), tag = Buffer.alloc(TAG);
  readSync(fd, head, 0, HEADER, 0);
  readSync(fd, tag, 0, TAG, size - TAG);
  closeSync(fd);
  if (!head.subarray(0, MAGIC.length).equals(MAGIC)) die('Bukan berkas cadangan WargaKu (.enc).');
  const salt = head.subarray(MAGIC.length, MAGIC.length + SALT);
  const iv = head.subarray(MAGIC.length + SALT, HEADER);
  const decipher = createDecipheriv('aes-256-gcm', await deriveKey(pass, salt), iv);
  decipher.setAuthTag(tag);
  const tmp = `${dst}.part`;
  try {
    // Berkas kosong (hanya header + tag) tidak punya isi untuk dibaca.
    const body = size - TAG > HEADER ? createReadStream(src, { start: HEADER, end: size - TAG - 1 }) : [];
    await pipeline(body, decipher, createWriteStream(tmp, { mode: 0o600 }));
    renameSync(tmp, dst);
  } catch {
    rmSync(tmp, { force: true });
    die('Kata sandi salah atau berkas cadangan rusak/diubah.');
  }
}

const [cmd, src, dst] = process.argv.slice(2);
if (!['encrypt', 'decrypt'].includes(cmd ?? '') || !src || !dst) {
  die('Pakai: node scripts/backup/crypt.mjs encrypt|decrypt <masuk> <keluar>');
}
const pass = process.env.BACKUP_PASSPHRASE || (await askHidden('Kata sandi cadangan: '));
if (cmd === 'encrypt') await encrypt(src, dst, pass);
else await decrypt(src, dst, pass);
console.error(`✓ ${cmd === 'encrypt' ? 'Terenkripsi' : 'Terdekripsi'}: ${dst}`);
