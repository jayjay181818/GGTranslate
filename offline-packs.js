// Language packs for the offline engine. Each file has a fixed address, size and
// checksum. Only settings can download one, and no chat is part of the request.
const PACK_CACHE = 'offline-packs';
// Mozilla's public model storage. It doesn't allow cross-origin reads, so settings
// asks for access to this host before a download and gives it back afterwards.
const PACK_PERMISSION = { origins: ['https://storage.googleapis.com/*'] };
const PACK_HOST = 'https://storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data/models/';
const JA = 'ja-en/cjk_retrain_base-memory_NLRJLD_pQFyrvgKtbie2nA/exported/';
const KO = 'ko-en/cjk_retrain_base-memory_QgYNtG3BTzKBFSV1wl06Pg/exported/';
// In the order the engine loads them: model, shortlist, vocabulary. `download` is
// the compressed size. The checksum covers the unpacked file.
const OFFLINE_PACKS = {
  ja: [
    { path: JA + 'model.jaen.intgemm.alphas.bin.gz', download: 32577435, size: 43977787, sha256: '3a603e20bfe1be86071913f9e23ab5129075bc0a8490151020ac4821e4f17302' },
    { path: JA + 'lex.50.50.jaen.s2t.bin.gz', download: 4819610, size: 9348172, sha256: '525f412f0d210536c2933c78ae395fa0bf2b5ee6cc5dda61ebc2e79410ebaee4' },
    { path: JA + 'vocab.jaen.spm.gz', download: 746616, size: 1443222, sha256: '5cb217758bae05877bb3f0c2f612e4e7c1e4cb03c10db11f4a47098d7ae62919' }
  ],
  ko: [
    { path: KO + 'model.koen.intgemm.alphas.bin.gz', download: 32152814, size: 43977787, sha256: '7cb30cbc0a86e242084756445268a2346136771c92b884d9b4ebb077f67d5507' },
    { path: KO + 'lex.50.50.koen.s2t.bin.gz', download: 4381854, size: 8617516, sha256: 'b26291f063ce216a74239275f0485534a38111203e59d42a2a56ba62d6eeb196' },
    { path: KO + 'vocab.koen.spm.gz', download: 706864, size: 1410063, sha256: '1c72b740ab793cdc3a8f16913dd6b4e806c77421077dd2d85edeb7be38418598' }
  ]
};

const packSize = (language) => OFFLINE_PACKS[language].reduce((total, { download }) => total + download, 0);

// Returns the stored files, or null if any is missing.
async function readPack(language) {
  const cache = await caches.open(PACK_CACHE);
  const files = await Promise.all(OFFLINE_PACKS[language].map(({ path }) => cache.match(PACK_HOST + path)));
  return files.every(Boolean) ? files : null;
}

async function downloadFile({ path, size, sha256 }, signal, progress) {
  const response = await fetch(PACK_HOST + path, {
    signal, credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer'
  });
  if (!response.ok) throw new Error('Download refused');
  const bytes = new Uint8Array(size);
  let downloaded = 0;
  const count = new TransformStream({
    transform(chunk, controller) {
      downloaded += chunk.length;
      progress(downloaded);
      controller.enqueue(chunk);
    }
  });
  const reader = response.body.pipeThrough(count).pipeThrough(new DecompressionStream('gzip')).getReader();
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (received + value.length > size) {
      reader.cancel().catch(() => {});
      throw new Error('Unexpected file');
    }
    bytes.set(value, received);
    received += value.length;
  }
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const actual = [...digest].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  if (received !== size || actual !== sha256) throw new Error('Unexpected file');
  return bytes;
}

// Files that pass their check are kept, so a cancelled download can continue.
async function downloadPack(language, signal, progress) {
  const cache = await caches.open(PACK_CACHE);
  const total = packSize(language);
  let finished = 0;
  for (const file of OFFLINE_PACKS[language]) {
    if (!await cache.match(PACK_HOST + file.path)) {
      const bytes = await downloadFile(file, signal, (downloaded) => progress(Math.min(1, (finished + downloaded) / total)));
      if (signal.aborted) throw signal.reason;
      await cache.put(PACK_HOST + file.path, new Response(bytes));
    }
    finished += file.download;
    progress(finished / total);
  }
  if (signal.aborted) throw signal.reason;
}

async function deletePack(language) {
  const cache = await caches.open(PACK_CACHE);
  await Promise.all(OFFLINE_PACKS[language].map(({ path }) => cache.delete(PACK_HOST + path)));
}
