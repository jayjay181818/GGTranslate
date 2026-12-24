// Runs the bundled translation engine away from other extension pages. It only
// reads packs that settings downloaded and checked. It sends nothing online.
importScripts('offline-packs.js', 'offline-slang.js');

// The engine expects these matrix functions under their Firefox names. Other
// browsers use the versions compiled into the same file.
const MATRIX_FUNCTIONS = {
  int8_prepare_a: 'int8PrepareAFallback',
  int8_prepare_b: 'int8PrepareBFallback',
  int8_prepare_b_from_transposed: 'int8PrepareBFromTransposedFallback',
  int8_prepare_b_from_quantized_transposed: 'int8PrepareBFromQuantizedTransposedFallback',
  int8_prepare_bias: 'int8PrepareBiasFallback',
  int8_multiply_and_add_bias: 'int8MultiplyAndAddBiasFallback',
  int8_select_columns_of_b: 'int8SelectColumnsOfBFallback'
};
const MODEL_CONFIG = `beam-size: 1
normalize: 1.0
word-penalty: 0
max-length-break: 128
mini-batch-words: 1024
workspace: 128
max-length-factor: 2.0
skip-cost: true
cpu-threads: 0
quiet: true
quiet-translation: true
gemm-precision: int8shiftAlphaAll
alignment: soft
`;

let service;
let loaded;

async function startEngine() {
  const response = await fetch('offline/bergamot-translator-worker.wasm');
  const binary = await response.arrayBuffer();
  return new Promise((resolve, reject) => {
    self.Module = {
      print() {},
      printErr() {},
      onAbort: () => reject(new Error('Engine stopped')),
      instantiateWasm(imports, ready) {
        const matrix = Object.fromEntries(Object.entries(MATRIX_FUNCTIONS)
          .map(([name, bundled]) => [name, (...args) => self.Module.asm[bundled](...args)]));
        WebAssembly.instantiate(binary, { ...imports, wasm_gemm: matrix })
          .then(({ instance }) => ready(instance)).catch(reject);
        return {};
      },
      onRuntimeInitialized: () => resolve(new self.Module.BlockingService({ cacheSize: 0 }))
    };
    importScripts('offline/bergamot-translator-worker.js');
  });
}

async function loadModel(language) {
  const files = await readPack(language);
  if (!files) return null;
  const { AlignedMemory, AlignedMemoryList, TranslationModel } = self.Module;
  const [model, shortlist, vocabulary] = await Promise.all(files.map(async (file, index) => {
    const bytes = new Int8Array(await file.arrayBuffer());
    const memory = new AlignedMemory(bytes.length, index === 0 ? 256 : 64);
    memory.getByteArrayView().set(bytes);
    return memory;
  }));
  const vocabularies = new AlignedMemoryList();
  vocabularies.push_back(vocabulary);
  return new TranslationModel(MODEL_CONFIG, model, shortlist, vocabularies, null);
}

function translateLine(model, text) {
  const input = new self.Module.VectorString();
  const options = new self.Module.VectorResponseOptions();
  input.push_back(text);
  options.push_back({ alignment: false, html: false, qualityScores: false });
  const output = service.translate(model, input, options);
  const translation = output.get(0).getTranslatedText();
  for (const object of [input, options, output]) object.delete();
  return translation;
}

// Each loaded language needs over 500 MB of working memory, so keep only one.
// Loading another takes a fraction of a second.
async function useModel(language) {
  if (loaded?.language === language) return loaded.model;
  loaded?.model.delete();
  loaded = undefined;
  const model = await loadModel(language);
  if (model) loaded = { language, model };
  return model;
}

async function translateLines(lines) {
  service ??= await startEngine();
  const answers = [];
  const languages = new Set(lines.map(({ source }) => source));
  // Finish the language that is already loaded before switching.
  for (const language of [...languages].sort((a, b) => (b === loaded?.language) - (a === loaded?.language))) {
    const model = await useModel(language);
    lines.forEach(({ source, text }, index) => {
      if (source !== language) return;
      answers[index] = model ? { text: translateChat(text, source, (part) => translateLine(model, part)) } :
        { error: 'language pack missing, download it again' };
    });
  }
  return answers;
}

// Take one request at a time. Loading is asynchronous, so messages could
// otherwise overlap and load the same model twice.
let last = Promise.resolve();
self.addEventListener('message', ({ data: { id, lines } }) => {
  last = last.then(() => translateLines(lines)).then(
    (answers) => self.postMessage({ id, answers }),
    () => self.postMessage({ id, error: 'offline engine failed' })
  );
});
