// Builds a single self-contained index.html: app + OCR worker + wasm + OCR model, all inline.
import { build } from 'esbuild';
import { readFile, writeFile, mkdir, access } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';

const MODEL = 'build/eng.traineddata';
const MODEL_URL = 'https://github.com/tesseract-ocr/tessdata_fast/raw/main/eng.traineddata';

await mkdir('build', { recursive: true });
try { await access(MODEL); } catch {
  console.log('Downloading OCR model (once)…');
  execFileSync('curl', ['-fsSL', '-o', MODEL, MODEL_URL], { stdio: 'inherit' });
}

// tesseract-wasm's Emscripten/embind glue generates two functions with `new Function`, which the page's
// strict CSP (no 'unsafe-eval') forbids. Swap in eval-free equivalents (Emscripten's DYNAMIC_EXECUTION=0 code).
const NO_EVAL_INVOKER = `function craftInvokerFunction(humanName,argTypes,classType,cppInvokerFunc,cppTargetFunc){
  var argCount=argTypes.length;
  if(argCount<2)throwBindingError("argTypes array size mismatch!");
  var isClassMethodFunc=argTypes[1]!==null&&classType!==null;
  var needsDestructorStack=false;
  for(var i=1;i<argTypes.length;++i){if(argTypes[i]!==null&&argTypes[i].destructorFunction===undefined){needsDestructorStack=true;break}}
  var returns=argTypes[0].name!=="void";
  var expected=argCount-2;
  return function(){
    if(arguments.length!==expected)throwBindingError("function "+humanName+" called with "+arguments.length+" arguments, expected "+expected);
    var destructors=[],argsWired=new Array(expected),thisWired,callArgs=[cppTargetFunc];
    if(isClassMethodFunc){thisWired=argTypes[1].toWireType(destructors,this);callArgs.push(thisWired)}
    for(var i=0;i<expected;++i){argsWired[i]=argTypes[i+2].toWireType(destructors,arguments[i]);callArgs.push(argsWired[i])}
    var rv=cppInvokerFunc.apply(null,callArgs);
    if(needsDestructorStack)runDestructors(destructors);
    else for(var i=isClassMethodFunc?1:2;i<argTypes.length;i++){var p=i===1?thisWired:argsWired[i-2];if(argTypes[i].destructorFunction!==null)argTypes[i].destructorFunction(p)}
    if(returns)return argTypes[0].fromWireType(rv);
  }
}`;
const noEvalPlugin = {
  name: 'no-eval-embind',
  setup(b) {
    b.onLoad({ filter: /tesseract-wasm[\\/]dist[\\/]lib\.js$/ }, async (args) => {
      let src = await readFile(args.path, 'utf8');
      const a = src.indexOf('function craftInvokerFunction(');
      const endMark = 'return invokerFunction}';
      const z = src.indexOf(endMark, a);
      if (a < 0 || z < 0) throw new Error('no-eval patch: craftInvokerFunction not found (tesseract-wasm changed?)');
      src = src.slice(0, a) + NO_EVAL_INVOKER + src.slice(z + endMark.length);
      const c0 = src.indexOf('function createNamedFunction(name,body){');
      const cEnd = ')(body)}';
      const c1 = src.indexOf(cEnd, c0);
      if (c0 < 0 || c1 < 0) throw new Error('no-eval patch: createNamedFunction not found');
      src = src.slice(0, c0) + 'function createNamedFunction(name,body){return function(){return body.apply(this,arguments)}}' + src.slice(c1 + cEnd.length);
      if (/new Function|new_\(Function/.test(src)) throw new Error('no-eval patch: eval still present');
      return { contents: src, loader: 'js' };
    });
  },
};

const bundle = async (entry) => {
  const r = await build({
    entryPoints: [entry], bundle: true, format: 'iife', minify: true, write: false,
    target: ['safari16', 'chrome110'], logLevel: 'error', plugins: [noEvalPlugin],
    // Emscripten builds a wasm URL from this but never fetches it: the binary is passed in directly.
    define: { 'import.meta.url': '"file:///embedded/"' },
  });
  return r.outputFiles[0].text;
};
const app = await bundle('src/app.js');
const worker = await bundle('src/ocr-worker.js');

const b64 = async (p) => (await readFile(p)).toString('base64');
const data = (id, type, body) => `<script type="${type}" id="${id}">${body}</script>`;
const blocks = [
  data('ocr-worker-src', 'text/plain', worker.replaceAll('</script', '<\\/script')),
  data('zxing-wasm', 'application/octet-stream', await b64('node_modules/zxing-wasm/dist/reader/zxing_reader.wasm')),
  data('tesseract-wasm', 'application/octet-stream', await b64('node_modules/tesseract-wasm/dist/tesseract-core.wasm')),
  data('tesseract-model', 'application/octet-stream', await b64(MODEL)),
].join('\n');

const shell = await readFile('src/shell.html', 'utf8');
const built = new Date().toISOString();
const html = shell
  .replace('__BUILD__', built)
  .replace('<!--DATA-->', () => blocks)
  .replace('/*APP*/', () => app.replaceAll('</script', '<\\/script'));
await writeFile('index.html', html);
// Service worker for offline use; must be a real file next to index.html (same origin and scope).
await writeFile('sw.js', await readFile('src/sw.js', 'utf8'));
console.log(`index.html  ${(html.length / 1e6).toFixed(1)} MB`);
