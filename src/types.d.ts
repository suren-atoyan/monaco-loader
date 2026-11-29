import type * as monacoEditor from 'monaco-editor';

export type Monaco = typeof monacoEditor;

export interface CancelablePromise<T> extends Promise<T> {
  cancel: () => void;
}

/**
 * Attributes of the `<script>` tag the loader injects for the monaco loader script
 * (`<paths.vs>/loader.js`). They do not apply to the scripts monaco loads afterwards.
 */
export interface ScriptAttributes {
  /**
   * The CSP nonce of the injected tag. Unless `cspNonce` is set, it is also
   * handed to the monaco loader, so the tags it injects carry the same nonce.
   */
  nonce?: string;
  /**
   * The `crossorigin` attribute. With `anonymous`, errors thrown by a script
   * from another origin are reported in full instead of as "Script error.".
   */
  crossOrigin?: 'anonymous' | 'use-credentials';
  /**
   * The Subresource Integrity hash of `<paths.vs>/loader.js`.
   * `crossOrigin` defaults to `anonymous` when it is set.
   */
  integrity?: string;
}

export interface LoaderConfig {
  paths?: {
    vs?: string,
  },
  'vs/nls'?: {
    availableLanguages?: object,
  },
  /**
   * The CSP nonce the monaco loader puts on the tags it injects (an option of the
   * monaco loader itself). The loader script tag gets it as well.
   */
  cspNonce?: string,
  /** Attributes of the injected loader script tag. */
  script?: ScriptAttributes,
  /**
   * The monaco instance to use instead of downloading one: the `monaco-editor` module,
   * or its editor-only build, which has no language services
   * (`monaco-editor/editor/editor.api.js` since monaco 0.56,
   * `monaco-editor/esm/vs/editor/editor.api.js` in 0.55,
   * `monaco-editor/esm/vs/editor/editor.api` before).
   */
  monaco?: Pick<Monaco, 'editor' | 'languages'>,
}

declare namespace loader {
  function init(): CancelablePromise<Monaco>;
  function config(params: LoaderConfig): void;
  function __getMonacoInstance(): Monaco | null;
}

export default loader;
