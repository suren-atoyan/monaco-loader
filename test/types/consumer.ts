// A consumer of the published type definitions. It is compiled, never run:
// `npm run test:types` fails when the definitions stop resolving or lose their types.
import loader from '../../src/types.js';
import type { CancelablePromise, LoaderConfig, Monaco, ScriptAttributes } from '../../src/types.js';
import * as fullBuild from 'monaco-editor';
// the specifier of the editor-only build since monaco 0.56 (`monaco-editor/esm/vs/editor/editor.api` before)
import * as editorOnlyBuild from 'monaco-editor/editor/editor.api.js';

type IsAny<T> = 0 extends 1 & T ? true : false;
type Assert<T extends true> = T;

// `Monaco` has to be the real API. When the `monaco-editor` types do not resolve,
// it silently turns into `any`, and both checks below fail.
export type MonacoIsNotAny = Assert<IsAny<Monaco> extends true ? false : true>;
// @ts-expect-error - a property that does not exist has to be an error
export type Missing = Monaco['editor']['thisDoesNotExist'];

const attributes: ScriptAttributes = {
  nonce: 'nonce',
  crossOrigin: 'anonymous',
  integrity: 'sha384-hash',
};

const config: LoaderConfig = {
  paths: { vs: '/vs' },
  'vs/nls': { availableLanguages: { '*': 'de' } },
  cspNonce: 'nonce',
  script: attributes,
};

loader.config(config);

// @ts-expect-error - only the two CORS modes are allowed
loader.config({ script: { crossOrigin: 'yes' } });

const promise: CancelablePromise<Monaco> = loader.init();

promise.then(monaco => {
  monaco.editor.create(document.body, { value: '', language: 'javascript' });
  loader.config({ monaco });
});
promise.cancel();

export const instance: Monaco | null = loader.__getMonacoInstance();

// `config({ monaco })` takes the whole module ...
loader.config({ monaco: fullBuild });

// ... and the editor-only build, which people provide to keep their bundles small.
// It is not a `Monaco` (the language services are missing on its top level),
// so the parameter must not ask for one.
loader.config({ monaco: editorOnlyBuild });
// @ts-expect-error - if this stops being an error, the two builds have the same type and the check above proves nothing
export const notTheFullBuild: Monaco = editorOnlyBuild;

// @ts-expect-error - something that is not monaco is still refused
loader.config({ monaco: {} });
// @ts-expect-error
loader.config({ monaco: { editor: {}, languages: {} } });
