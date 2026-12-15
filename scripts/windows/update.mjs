import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createMessage, readKey, readSignature, verify } from 'openpgp';

const fingerprint = '40af365c6682b73d056a6a274dbff6b65be9f827';
const repo = 'TheLitis/mesh-mcp';
const stable = /^(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,4})$/;

export function newer(next, current) {
  if (!stable.test(next) || !stable.test(current)) throw Error('Invalid release version');
  const a = next.split('.').map(Number);
  const b = current.split('.').map(Number);
  return a.some((n, i) => n > b[i] && a.slice(0, i).every((v, j) => v === b[j]));
}

export async function authenticate(bytes, armoredSignature) {
  const key = await readKey({ armoredKey: await readFile(new URL('./release-key.asc', import.meta.url), 'utf8') });
  if (key.getFingerprint() !== fingerprint || key.isPrivate()) throw Error('Unexpected public key');
  const signature = await readSignature({ armoredSignature });
  const result = await verify({ message: await createMessage({ binary: bytes }), signature, verificationKeys: key });
  if (result.signatures.length !== 1) throw Error('Expected one release signature');
  await result.signatures[0].verified;
}

async function download(url, limit) {
  const signal = AbortSignal.timeout(120000);
  for (let hop = 0; hop < 4; hop++) {
    const target = new URL(url);
    if (target.protocol !== 'https:' || target.port || target.username || target.password ||
      !['github.com', 'api.github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com'].includes(target.hostname)) {
      throw Error('Unexpected release host');
    }
    const response = await fetch(target, { signal, redirect: 'manual' });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      await response.body?.cancel();
      url = new URL(response.headers.get('location'), target);
      continue;
    }
    if (!response.ok || Number(response.headers.get('content-length')) > limit) {
      await response.body?.cancel();
      throw Error('Release unavailable');
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > limit) throw Error('Download too large');
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }
  throw Error('Too many redirects');
}

async function check(current, stage) {
  const release = JSON.parse(await download('https://api.github.com/repos/' + repo + '/releases/latest', 256000));
  if (release.draft || release.prerelease || !release.tag_name.startsWith('v')) throw Error('Expected stable release');
  const next = release.tag_name.slice(1);
  if (!newer(next, current)) return;
  const url = 'https://github.com/' + repo + '/releases/download/v' + next + '/Mesh-MCP-' + next + '-win-x64.zip';
  const signature = await download(url + '.asc', 16384);
  const zip = await download(url, 100000000);
  await authenticate(zip, signature.toString('ascii'));
  await writeFile(join(stage, 'verified.zip'), zip, { flag: 'wx' });
  console.log(next);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  check(process.argv[2], process.argv[3]).catch(() => {
    console.error('Download or signature verification failed.');
    process.exitCode = 1;
  });
}
