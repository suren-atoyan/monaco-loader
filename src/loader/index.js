/**
 * loader module
 * @module src/loader
 *
 * the module aims to setup monaco-editor
 * into your browser by using its `loader` script
 */

import defaultConfig from '../config';
import validators from '../validators';
import deepMerge from '../utils/deepMerge';
import makeCancelable from '../utils/makeCancelable';

const PREFIX = '@monaco-editor/loader:';

/**
 * the local state of the module
 *
 * - `config` is never mutated; every `config()` call replaces it with a fresh object
 * - `providedMonaco` is the instance handed over with `config({ monaco })`
 * - `monaco` is the instance `init()` resolved with; once set, it does not change
 * - `attempt` is the initialization that is in flight, if any: its `promise`,
 *   and the provided instance it was started with (`monaco`, `null` when it downloads one)
 * - `installedRequire` is the `require` function of the monaco loader
 *   that the script injected by an earlier attempt installed on the page
 * - `failedRequire` is the `require` function that was asked for monaco and failed to provide it
 */
const state = {
  config: defaultConfig,
  providedMonaco: null,
  monaco: null,
  attempt: null,
  installedRequire: null,
  failedRequire: null,
  hasWarnedAboutInstance: false,
};

/**
 * set the loader configuration
 * @param {Object} config - the configuration object
 */
function config(globalConfig) {
  const { monaco, ...config } = validators.config(globalConfig);

  state.config = deepMerge(state.config, config);

  if (monaco) {
    if (state.monaco && state.monaco !== monaco) {
      warnAboutInstance();
    } else {
      state.providedMonaco = monaco;
    }
  }
}

/**
 * handles the initialization of the monaco-editor
 *
 * - once an instance is available, every call resolves with that same instance
 * - calls made while an initialization is in flight share it (one script, one instance)
 * - a failed initialization is forgotten, so the next call tries again
 *
 * @return {Promise} - returns an instance of monaco (with a cancelable promise)
 */
function init() {
  if (state.monaco) {
    return makeCancelable(Promise.resolve(state.monaco));
  }

  if (!state.attempt) {
    // fixed for the attempt: the provided instance, and (in `startAttempt`) where monaco
    // comes from; a `config()` call made while it is in flight does not change them
    const providedMonaco = state.providedMonaco;

    state.attempt = {
      monaco: providedMonaco,
      promise: startAttempt(state.config, providedMonaco).then(
        function onResolve(monaco) {
          state.monaco = monaco;
          state.attempt = null;

          if (state.providedMonaco && state.providedMonaco !== monaco) {
            warnAboutInstance();
          }

          return monaco;
        },
        function onReject(error) {
          state.attempt = null;

          throw error;
        },
      ),
    };
  }

  return makeCancelable(state.attempt.promise);
}

/**
 * starts one initialization: the instance provided with `config({ monaco })`,
 * otherwise a monaco that is already on the page, otherwise the loader script
 * @param {Object} config - the configuration at the moment the attempt starts
 * @param {Object|null} providedMonaco - the instance provided with `config({ monaco })`
 * @return {Promise} - resolves with an instance of monaco
 */
function startAttempt(config, providedMonaco) {
  return new Promise((resolve, reject) => {
    if (providedMonaco) {
      resolve(providedMonaco);
      return;
    }

    if (typeof window === 'undefined' || typeof document === 'undefined') {
      reject(new Error(
        `${PREFIX} monaco can be downloaded only in a browser. `
        + 'Outside of it, provide an instance with `loader.config({ monaco })`.',
      ));
      return;
    }

    if (window.monaco && window.monaco.editor) {
      resolve(window.monaco);
      return;
    }

    // Fixed for the whole attempt: where monaco comes from, and the attributes of the script tag.
    // The rest of the configuration is read when the monaco loader is configured (`getLoaderConfig`).
    const source = getSource(config);

    if (state.failedRequire && window.require === state.failedRequire && !canBeReset(state.failedRequire)) {
      // nothing is injected: the outcome is known already
      reject(createRetryError());
      return;
    }

    if (state.installedRequire && window.require === state.installedRequire) {
      // The loader script of an earlier attempt is in charge of the page already
      // (it loaded, but monaco itself did not). It is not injected a second time:
      // the second copy would not install itself, and since monaco 0.55
      // it does not even parse next to the first one.
      try {
        requireMonaco(state.installedRequire, source, resolve, reject);
      } catch (error) {
        reject(createError(`${PREFIX} the monaco loader could not be configured.`, error));
      }
      return;
    }

    injectLoaderScript(source, resolve, reject);
  });
}

/**
 * what the injected script tag depends on: the path of monaco and the attributes of the tag
 * @param {Object} config - the configuration at the moment the attempt starts
 * @return {Object} - `vs`, the `src` of the loader script and the attributes of its tag
 */
function getSource(config) {
  const attributes = config.script || {};
  const vs = config.paths && config.paths.vs;

  return {
    vs,
    src: `${vs}/loader.js`,
    // one nonce serves both the tag injected here and
    // the tags the monaco loader injects itself (its own `cspNonce` option)
    nonce: attributes.nonce || config.cspNonce,
    integrity: attributes.integrity,
    // the integrity of a cross-origin script can be checked only for a CORS request
    crossOrigin: attributes.crossOrigin || (attributes.integrity ? 'anonymous' : null),
  };
}

/**
 * The configuration for the monaco loader. It is made of the current configuration, so a
 * `config()` call made while the loader script was on its way counts (a parent component
 * may configure the loader after its child has called `init()`). The exception is `paths.vs`:
 * monaco comes from where the loader script of the attempt came from, never from two origins.
 * @param {string} vs - the path of monaco the attempt started with
 * @return {Object}
 */
function getLoaderConfig(vs) {
  // `script` is not a part of the configuration of the monaco loader
  const { script, ...loaderConfig } = state.config;

  if (script && script.nonce && !loaderConfig.cspNonce) {
    loaderConfig.cspNonce = script.nonce;
  }

  loaderConfig.paths = { ...loaderConfig.paths, vs };

  return loaderConfig;
}

/**
 * injects the monaco loader script into the document.body
 * (or into the head, when the body does not exist yet);
 * the script is removed again if it did not install the monaco loader
 * @param {Object} source - the result of `getSource`
 * @param {Function} resolve
 * @param {Function} reject
 */
function injectLoaderScript(source, resolve, reject) {
  const { src } = source;
  const requireBefore = window.require;
  const script = createScript(source);

  if (source.integrity) script.setAttribute('integrity', source.integrity);

  function fail(error) {
    if (script.parentNode) {
      script.parentNode.removeChild(script);
    }

    reject(error);
  }

  script.onload = () => {
    const amdRequire = window.require;

    if (typeof amdRequire !== 'function' || typeof amdRequire.config !== 'function') {
      fail(createError(
        typeof window.define === 'function' && window.define.amd
          ? `${PREFIX} the monaco loader script (${src}) was loaded, but the loader is not available. ${ANOTHER_AMD_LOADER_HINT}`
          : `${PREFIX} ${src} was loaded, but it is not the loader script of monaco: it installed no \`require\` function. `
            + 'Check the configured path (`loader.config({ paths: { vs } })`) - a server that answers unknown URLs '
            + 'with an HTML page gives this result - or provide monaco as an npm package (`loader.config({ monaco })`).',
      ));
      return;
    }

    // a `require` function that was not there before is the one this script installed;
    // the next attempt uses it instead of injecting the script again
    // (one that failed before is known already: it is either this module's own, or the page's)
    const isInstalledByScript = amdRequire !== requireBefore && amdRequire !== state.failedRequire;
    if (isInstalledByScript) {
      state.installedRequire = amdRequire;
    }

    // the tag stays only if it did its job
    const failAttempt = isInstalledByScript ? reject : fail;

    try {
      requireMonaco(amdRequire, source, resolve, failAttempt);
    } catch (error) {
      failAttempt(createError(
        `${PREFIX} the monaco loader script (${src}) could not be configured. ${ANOTHER_AMD_LOADER_HINT}`,
        error,
      ));
    }
  };

  script.onerror = event => {
    fail(createError(
      `${PREFIX} the monaco loader script could not be loaded from ${src}. `
      + 'Check the network, the Content Security Policy of the page and the configured path '
      + '(`loader.config({ paths: { vs } })`), or provide monaco as an npm package (`loader.config({ monaco })`).',
      event,
    ));
  };

  script.src = src;
  appendScript(script);
}

/**
 * creates a script tag with the attributes every tag of this module carries
 * (the integrity hash is not one of them: it belongs to the loader script alone)
 * @param {Object} source - the result of `getSource`
 * @return {HTMLScriptElement}
 */
function createScript({ nonce, crossOrigin }) {
  const script = document.createElement('script');

  if (nonce) script.setAttribute('nonce', nonce);
  if (crossOrigin) script.setAttribute('crossorigin', crossOrigin);

  return script;
}

function appendScript(script) {
  (document.body || document.head || document.documentElement).appendChild(script);
}

const ANOTHER_AMD_LOADER_HINT = 'Most likely another AMD loader (e.g. RequireJS) owns `define`/`require` on this page, '
  + 'so the loader of monaco did not install itself. '
  + 'In this case use monaco as an npm package and provide the instance with `loader.config({ monaco })`.';

/**
 * configures the monaco loader and requires the editor
 * @param {Function} amdRequire - the `require` function of the monaco loader
 * @param {Object} source - the result of `getSource`
 * @param {Function} resolve
 * @param {Function} reject
 */
function requireMonaco(amdRequire, source, resolve, reject) {
  const { vs } = source;

  if (state.failedRequire === amdRequire) {
    // The monaco loader remembers a module that failed to load and answers the next
    // request for it with the same error, without trying again. `reset` makes it forget.
    if (!canBeReset(amdRequire)) {
      reject(createRetryError());
      return;
    }

    amdRequire.reset();
  }

  function fail(error) {
    state.failedRequire = amdRequire;
    reject(error);
  }

  const loaderConfig = getLoaderConfig(vs);

  amdRequire.config(loaderConfig);

  loadLanguageFile(amdRequire, loaderConfig, source, function requireEditor() {
    try {
      amdRequire(
        ['vs/editor/editor.main'],
        function(loaded) {
          const monaco = extractMonaco(loaded);

          if (monaco) {
            state.failedRequire = null;
            resolve(monaco);
          } else {
            fail(createError(
              `${PREFIX} "vs/editor/editor.main" was loaded from ${vs}, but it did not provide monaco.`,
              loaded,
            ));
          }
        },
        function(error) {
          fail(createError(
            `${PREFIX} monaco could not be loaded from ${vs}${describe(error)}.`,
            error,
          ));
        },
      );
    } catch (error) {
      fail(createError(`${PREFIX} monaco could not be required from ${vs}.`, error));
    }
  });
}

/**
 * A work-around for the language files of monaco 0.56 - 0.58.
 * To drop it, replace the call of this function with a call of `next`.
 *
 * With a language configured (`'vs/nls': { availableLanguages: { '*': 'de' } }`) those versions
 * ask their AMD loader for the module `vs/nls/lang/de`. The file is there, but it only sets two
 * global variables and defines no module, so the AMD loader waits for a definition for ever
 * and `init()` never settles. (And if the file did define the module, the texts would still be
 * a race: monaco reads them while its main chunk is evaluated, which does not wait for the file.)
 *
 * So the file is loaded here, with a plain script tag, before the editor is required, and the
 * module is defined on its behalf. Monaco then finds the texts in place and the module defined.
 * The module is defined also when the file could not be loaded (a language monaco does not
 * have): the editor comes up in English then, instead of not coming up at all.
 *
 * Nothing is requested when no language is configured, and nothing when the path names
 * a version of monaco that has no such file (those versions load their languages themselves,
 * and never ask for this module). For a path without a version the file is tried;
 * an older monaco answers with one 404, and goes on as before.
 *
 * @param {Function} amdRequire - the `require` function of the monaco loader
 * @param {Object} loaderConfig - the configuration the monaco loader got
 * @param {Object} source - the result of `getSource`
 * @param {Function} next - called once, when the editor can be required
 */
function loadLanguageFile(amdRequire, loaderConfig, source, next) {
  const nls = loaderConfig['vs/nls'];
  const language = nls && nls.availableLanguages && nls.availableLanguages['*'];
  const version = /monaco-editor[@/](\d+)\.(\d+)\./.exec(source.vs);
  const hasNoLanguageFiles = version && Number(version[1]) === 0 && Number(version[2]) < 56;

  if (!language || typeof language !== 'string' || language === 'en' || hasNoLanguageFiles) {
    next();
    return;
  }

  const moduleId = `vs/nls/lang/${language}`;
  const script = createScript(source);

  function proceed() {
    script.onload = script.onerror = null;
    if (script.parentNode) {
      script.parentNode.removeChild(script);
    }

    try {
      // a monaco that defines the module itself (a named `define` in the file) is left alone
      if (typeof window.define === 'function' && !isDefined(amdRequire, moduleId)) {
        window.define(moduleId, [], function() {
          return {};
        });
      }
    } catch {
      // the editor is required anyway: whatever went wrong here, monaco reports it better
    }

    next();
  }

  script.onload = proceed;
  script.onerror = proceed;
  script.src = `${source.vs}/nls/lang/${language}.js`;
  appendScript(script);
}

/**
 * tells whether the AMD loader has a module already (a synchronous `require` of one it lacks throws)
 * @param {Function} amdRequire
 * @param {string} moduleId
 * @return {boolean}
 */
function isDefined(amdRequire, moduleId) {
  try {
    amdRequire(moduleId);

    return true;
  } catch {
    return false;
  }
}

/**
 * `reset` makes an AMD loader forget every module it knows, so it is called only on
 * the loader that a script of this module installed. A loader that was on the page
 * before belongs to the page: resetting it would drop the modules the page defined.
 * @param {Function} amdRequire - the `require` function that failed to provide monaco
 * @return {boolean}
 */
function canBeReset(amdRequire) {
  return amdRequire === state.installedRequire && typeof amdRequire.reset === 'function';
}

/**
 * the error of a retry that cannot work: the AMD loader would answer with the failure it remembers
 * @return {Error}
 */
function createRetryError() {
  const reason = state.failedRequire === state.installedRequire
    ? 'it has no `reset` function'
    : 'it was on the page before this library, so it is not reset: it would forget the modules of the page';

  return createError(
    `${PREFIX} monaco could not be loaded before, and the AMD loader of this page cannot be asked to try again (${reason}). `
    + 'Reload the page, or use monaco as an npm package and provide the instance with `loader.config({ monaco })`.',
  );
}

/**
 * finds the monaco instance in the result of `require(['vs/editor/editor.main'])`
 * @param {*} loaded - the value the monaco loader resolved the module with
 * @return {Object|undefined} - the monaco instance; nothing else passes for one
 */
function extractMonaco(loaded) {
  const monaco = (loaded && loaded.m) /* for 0.53 & 0.54 */ || loaded /* for other versions */;

  if (monaco && monaco.editor) return monaco;
  if (window.monaco && window.monaco.editor) return window.monaco;

  return undefined;
}

/**
 * describes an error of the monaco loader in a few words
 * @param {*} error - the value the monaco loader failed with
 * @return {string}
 */
function describe(error) {
  if (!error) return '';

  const moduleId = error.moduleId ? ` (module "${error.moduleId}")` : '';
  const hasMessage = typeof error.message === 'string' && error.message && !/^\[object /.test(error.message);

  return `${moduleId}${hasMessage ? `: ${error.message}` : ''}`;
}

/**
 * creates an error and keeps the original reason as its `cause`
 * @param {string} message
 * @param {*} cause - the original event or error
 * @return {Error}
 */
function createError(message, cause) {
  const error = new Error(message);
  error.cause = cause;

  return error;
}

/**
 * the instance of monaco is a singleton: once `init()` resolved with one, it stays
 */
function warnAboutInstance() {
  if (state.hasWarnedAboutInstance) return;
  state.hasWarnedAboutInstance = true;

  console.warn(
    `${PREFIX} another monaco instance is already initialized, `
    + 'so the one provided with `loader.config({ monaco })` is ignored. '
    + 'Provide the instance before the first `loader.init()` call.',
  );
}

/**
 * internal helper function
 * extracts stored monaco instance
 *
 * it never returns an instance `init()` would not resolve with: while an initialization
 * is in flight, the answer is the instance that initialization was started with
 * (`null` when it downloads monaco), not one provided in the meantime
 *
 * @return {Object|null} - the monaco instance
 */
function __getMonacoInstance() {
  if (state.monaco) return state.monaco;
  if (state.attempt) return state.attempt.monaco || null;

  return state.providedMonaco || null;
}

export default { config, init, __getMonacoInstance };
