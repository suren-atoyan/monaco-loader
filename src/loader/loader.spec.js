// the shape consumers rely on to tell a cancelation from a failure
const CANCELATION_MESSAGE = {
  type: 'cancelation',
  msg: 'operation is manually canceled',
};

// The loader keeps its state in the module, so every test gets a fresh copy of it.
function createLoader() {
  let loader;

  jest.isolateModules(() => {
    loader = require('..').default;
  });

  return loader;
}

const DEFAULT_VS = /^https:\/\/cdn\.jsdelivr\.net\/npm\/monaco-editor@\d+\.\d+\.\d+\/min\/vs$/;

function getScripts() {
  return Array.from(document.querySelectorAll('script'));
}

// stands in for the `require` and `define` functions the monaco loader script installs;
// what it answers with can be changed between two calls (`amdRequire.answer = { ... }`)
function installAmdRequire({ loaded, error, configThrows, requireThrows, withReset = true, withDefine = true } = {}) {
  const amdRequire = jest.fn((dependencies, onLoad, onError) => {
    if (typeof dependencies === 'string') {
      // a synchronous require: the monaco loader throws for a module it does not have
      amdRequire.calls.push(`has:${dependencies}`);
      if (!amdRequire.defined.includes(dependencies)) {
        throw new Error(`Synchronous require cannot resolve module '${dependencies}'.`);
      }

      return {};
    }

    amdRequire.calls.push('require');
    if (requireThrows) throw requireThrows;

    if (amdRequire.answer.error !== undefined) {
      onError(amdRequire.answer.error);
    } else {
      onLoad(amdRequire.answer.loaded);
    }
  });

  amdRequire.answer = { loaded, error };
  amdRequire.calls = [];
  amdRequire.defined = [];

  amdRequire.config = jest.fn(() => {
    amdRequire.calls.push('config');
    if (configThrows) throw configThrows;
  });

  if (withReset) {
    amdRequire.reset = jest.fn(() => {
      amdRequire.calls.push('reset');
      amdRequire.defined = [];
    });
  }

  if (withDefine) {
    window.define = jest.fn(moduleId => {
      amdRequire.calls.push(`define:${moduleId}`);
      amdRequire.defined.push(moduleId);
    });
    window.define.amd = {};
  }

  window.require = amdRequire;

  return amdRequire;
}

function fireLoad(script) {
  script.dispatchEvent(new Event('load'));
}

function fireError(script) {
  const event = new Event('error');
  script.dispatchEvent(event);

  return event;
}

function createMonaco(name = 'monaco') {
  return { name, editor: {} };
}

afterEach(() => {
  getScripts().forEach(script => script.remove());
  delete window.require;
  delete window.define;
  delete window.monaco;
  jest.restoreAllMocks();
});

describe('.init: loading with the monaco loader script', () => {
  test('injects the loader script of the default version without extra attributes', () => {
    const loader = createLoader();

    loader.init().catch(() => {});

    const [script] = getScripts();
    expect(getScripts()).toHaveLength(1);
    expect(script.parentNode).toBe(document.body);
    expect(script.src.replace(/\/loader\.js$/, '')).toMatch(DEFAULT_VS);
    expect(script.hasAttribute('nonce')).toBe(false);
    expect(script.hasAttribute('crossorigin')).toBe(false);
    expect(script.hasAttribute('integrity')).toBe(false);
  });

  test('calls made before the load share one script and resolve with the same instance', async () => {
    const loader = createLoader();
    const monaco = createMonaco();

    const promises = [loader.init(), loader.init(), loader.init()];

    expect(getScripts()).toHaveLength(1);

    const amdRequire = installAmdRequire({ loaded: monaco });
    fireLoad(getScripts()[0]);

    const instances = await Promise.all(promises);

    expect(instances).toEqual([monaco, monaco, monaco]);
    instances.forEach(instance => expect(instance).toBe(monaco));
    expect(amdRequire).toHaveBeenCalledTimes(1);
    expect(amdRequire.config).toHaveBeenCalledTimes(1);
    expect(amdRequire.mock.calls[0][0]).toEqual(['vs/editor/editor.main']);
  });

  test('calls made after the load resolve with the same instance and inject nothing', async () => {
    const loader = createLoader();
    const monaco = createMonaco();

    const first = loader.init();
    installAmdRequire({ loaded: monaco });
    fireLoad(getScripts()[0]);
    await first;

    await expect(loader.init()).resolves.toBe(monaco);
    expect(getScripts()).toHaveLength(1);
    expect(loader.__getMonacoInstance()).toBe(monaco);
  });

  test('takes the instance from `loaded.m` (monaco 0.53 and 0.54)', async () => {
    const loader = createLoader();
    const monaco = createMonaco();

    const promise = loader.init();
    installAmdRequire({ loaded: { m: monaco } });
    fireLoad(getScripts()[0]);

    await expect(promise).resolves.toBe(monaco);
  });

  test('falls back to `window.monaco` when the module does not provide the instance', async () => {
    const loader = createLoader();
    const monaco = createMonaco();

    const promise = loader.init();
    installAmdRequire({ loaded: {} });
    window.monaco = monaco;
    fireLoad(getScripts()[0]);

    await expect(promise).resolves.toBe(monaco);
  });

  test('uses `urls.monacoBase` of the deprecated configuration', () => {
    const loader = createLoader();
    jest.spyOn(console, 'warn').mockImplementation(() => {});

    loader.config({ urls: { monacoBase: 'https://example.com/vs' } });
    loader.init().catch(() => {});

    expect(getScripts()[0].src).toBe('https://example.com/vs/loader.js');
    expect(console.warn).toHaveBeenCalledTimes(1);
  });
});

describe('.init: failures', () => {
  test('rejects with an Error that names the url and keeps the event as its cause', async () => {
    const loader = createLoader();
    loader.config({ paths: { vs: 'https://bad.example/vs' } });

    const promise = loader.init();
    const event = fireError(getScripts()[0]);

    const error = await promise.catch(reason => reason);

    expect(error).toBeInstanceOf(Error);
    expect(error.message).toContain('https://bad.example/vs/loader.js');
    expect(error.cause).toBe(event);
  });

  test('removes the failed script and tries again on the next call', async () => {
    const loader = createLoader();
    const monaco = createMonaco();
    loader.config({ paths: { vs: 'https://bad.example/vs' } });

    const failed = loader.init();
    fireError(getScripts()[0]);
    await expect(failed).rejects.toBeInstanceOf(Error);

    expect(getScripts()).toHaveLength(0);
    expect(loader.__getMonacoInstance()).toBe(null);

    loader.config({ paths: { vs: 'https://good.example/vs' } });
    const retried = loader.init();

    expect(getScripts()).toHaveLength(1);
    expect(getScripts()[0].src).toBe('https://good.example/vs/loader.js');

    const amdRequire = installAmdRequire({ loaded: monaco });
    fireLoad(getScripts()[0]);

    await expect(retried).resolves.toBe(monaco);
    expect(amdRequire.config.mock.calls[0][0].paths.vs).toBe('https://good.example/vs');
  });

  test('retries with the same configuration as well', async () => {
    const loader = createLoader();
    const monaco = createMonaco();

    const failed = loader.init();
    fireError(getScripts()[0]);
    await expect(failed).rejects.toBeInstanceOf(Error);

    const retried = loader.init();
    installAmdRequire({ loaded: monaco });
    fireLoad(getScripts()[0]);

    await expect(retried).resolves.toBe(monaco);
  });

  // (that a handled failure leaves no unhandled rejection behind is checked where it can be
  // observed: `utils.spec.js` for the mechanism, `scripts/pack-smoke.mjs` in a real runtime)
  test('every caller that waits for the failed load gets the same error', async () => {
    const loader = createLoader();

    const promises = [loader.init(), loader.init(), loader.init()];
    fireError(getScripts()[0]);

    const reasons = await Promise.all(promises.map(promise => promise.catch(reason => reason)));

    expect(reasons[0]).toBeInstanceOf(Error);
    expect(reasons[1]).toBe(reasons[0]);
    expect(reasons[2]).toBe(reasons[0]);
  });

  test('wraps a failure of the monaco loader in an Error that names the path', async () => {
    const loader = createLoader();
    loader.config({ paths: { vs: 'https://cdn.example/vs' } });
    const reason = { moduleId: 'vs/editor/editor.main', message: '[object Event]' };

    const promise = loader.init();
    installAmdRequire({ error: reason });
    fireLoad(getScripts()[0]);

    const error = await promise.catch(caught => caught);

    expect(error).toBeInstanceOf(Error);
    expect(error.message).toContain('https://cdn.example/vs');
    expect(error.message).toContain('vs/editor/editor.main');
    expect(error.message).not.toContain('[object Event]');
    expect(error.cause).toBe(reason);
    // the script did its job (it installed the loader), so it stays
    expect(getScripts()).toHaveLength(1);
  });

  test('rejects when the module provides nothing', async () => {
    const loader = createLoader();

    const promise = loader.init();
    installAmdRequire({ loaded: undefined });
    fireLoad(getScripts()[0]);

    await expect(promise).rejects.toBeInstanceOf(Error);
  });

  test.each([
    ['an empty object', {}],
    ['an object without `editor`', { languages: {} }],
    ['an empty `m`', { m: {} }],
    ['a string', 'monaco'],
  ])('rejects when the module provides %s and there is no `window.monaco`', async (_, loaded) => {
    const loader = createLoader();
    loader.config({ paths: { vs: 'https://cdn.example/vs' } });

    const promise = loader.init();
    installAmdRequire({ loaded });
    fireLoad(getScripts()[0]);

    const error = await promise.catch(reason => reason);

    expect(error).toBeInstanceOf(Error);
    expect(error.message).toContain('https://cdn.example/vs');
    expect(error.message).toContain('did not provide monaco');
    expect(error.cause).toBe(loaded);
    // nothing was stored, so the next call does not resolve with the wrong value
    expect(loader.__getMonacoInstance()).toBe(null);
  });

  test('a module that provided something else than monaco can be asked again', async () => {
    const loader = createLoader();
    const monaco = createMonaco();

    const promise = loader.init();
    const amdRequire = installAmdRequire({ loaded: {} });
    fireLoad(getScripts()[0]);
    await expect(promise).rejects.toThrow('did not provide monaco');

    amdRequire.answer = { loaded: monaco };

    await expect(loader.init()).resolves.toBe(monaco);
    expect(loader.__getMonacoInstance()).toBe(monaco);
    expect(amdRequire.calls).toEqual(['config', 'require', 'reset', 'config', 'require']);
  });
});

describe('.init: a retry after the loader script loaded, but monaco did not', () => {
  const MODULE_ERROR = { moduleId: 'vs/editor/editor.main', message: '[object Event]' };

  async function failAtModuleStage(loader, options) {
    const promise = loader.init();
    const amdRequire = installAmdRequire({ error: MODULE_ERROR, ...options });
    fireLoad(getScripts()[0]);
    await expect(promise).rejects.toBeInstanceOf(Error);

    return amdRequire;
  }

  test('does not inject the script again, resets the monaco loader and resolves', async () => {
    const loader = createLoader();
    const monaco = createMonaco();

    const amdRequire = await failAtModuleStage(loader);
    expect(amdRequire.calls).toEqual(['config', 'require']);

    amdRequire.answer = { loaded: monaco };
    await expect(loader.init()).resolves.toBe(monaco);

    expect(getScripts()).toHaveLength(1);
    expect(amdRequire.calls).toEqual(['config', 'require', 'reset', 'config', 'require']);
    expect(loader.__getMonacoInstance()).toBe(monaco);
  });

  test('uses the configuration of the retry', async () => {
    const loader = createLoader();
    loader.config({ paths: { vs: 'https://first.example/vs' } });

    const amdRequire = await failAtModuleStage(loader);

    loader.config({ paths: { vs: 'https://second.example/vs' }, script: { nonce: 'abc' } });
    amdRequire.answer = { loaded: createMonaco() };
    await loader.init();

    expect(getScripts()).toHaveLength(1);
    expect(getScripts()[0].src).toBe('https://first.example/vs/loader.js');
    expect(amdRequire.config).toHaveBeenLastCalledWith({
      paths: { vs: 'https://second.example/vs' },
      cspNonce: 'abc',
    });
  });

  test('rejects again when the retry fails, and can be retried once more', async () => {
    const loader = createLoader();
    const monaco = createMonaco();

    const amdRequire = await failAtModuleStage(loader);

    const error = await loader.init().catch(reason => reason);
    expect(error).toBeInstanceOf(Error);
    expect(error.cause).toBe(MODULE_ERROR);

    amdRequire.answer = { loaded: monaco };
    await expect(loader.init()).resolves.toBe(monaco);

    expect(amdRequire.reset).toHaveBeenCalledTimes(2);
    expect(getScripts()).toHaveLength(1);
  });

  test('a module that provides nothing is a failure that can be retried too', async () => {
    const loader = createLoader();
    const monaco = createMonaco();

    const promise = loader.init();
    const amdRequire = installAmdRequire({ loaded: undefined });
    fireLoad(getScripts()[0]);
    await expect(promise).rejects.toBeInstanceOf(Error);

    amdRequire.answer = { loaded: monaco };
    await expect(loader.init()).resolves.toBe(monaco);
    expect(amdRequire.reset).toHaveBeenCalledTimes(1);
  });

  test('does not reset the monaco loader on the first attempt', async () => {
    const loader = createLoader();

    const promise = loader.init();
    const amdRequire = installAmdRequire({ loaded: createMonaco() });
    fireLoad(getScripts()[0]);
    await promise;

    expect(amdRequire.reset).not.toHaveBeenCalled();
  });

  test('rejects instead of waiting when the AMD loader cannot be reset', async () => {
    const loader = createLoader();

    const amdRequire = await failAtModuleStage(loader, { withReset: false });
    amdRequire.answer = { loaded: createMonaco() };

    const error = await loader.init().catch(reason => reason);

    expect(error).toBeInstanceOf(Error);
    expect(error.message).toContain('cannot be asked to try again');
    expect(error.message).toContain('loader.config({ monaco })');
    expect(amdRequire).toHaveBeenCalledTimes(1);
  });

  test('injects the script again when the loader it installed is not on the page anymore', async () => {
    const loader = createLoader();
    const monaco = createMonaco();

    await failAtModuleStage(loader);
    delete window.require;

    const retried = loader.init();
    expect(getScripts()).toHaveLength(2);

    installAmdRequire({ loaded: monaco });
    fireLoad(getScripts()[1]);

    await expect(retried).resolves.toBe(monaco);
  });

});

describe('.init: a retry with an AMD loader that was on the page before', () => {
  const MODULE_ERROR = { moduleId: 'vs/editor/editor.main', message: '[object Event]' };

  // the loader is on the page first, then the script of this library loads and installs nothing
  async function failWithTheLoaderOfThePage(loader, options) {
    const amdRequire = installAmdRequire({ error: MODULE_ERROR, ...options });

    const failed = loader.init();
    fireLoad(getScripts()[0]);
    await expect(failed).rejects.toBeInstanceOf(Error);

    return amdRequire;
  }

  test('the first attempt uses it, and removes the script that installed nothing', async () => {
    const loader = createLoader();
    const monaco = createMonaco();
    const amdRequire = installAmdRequire({ loaded: monaco });

    const promise = loader.init();
    fireLoad(getScripts()[0]);

    await expect(promise).resolves.toBe(monaco);
    expect(amdRequire.calls).toEqual(['config', 'require']);
  });

  test('it is never reset: the retry rejects at once and injects nothing', async () => {
    const loader = createLoader();
    const amdRequire = await failWithTheLoaderOfThePage(loader);

    // the script was not the one that installed the loader, so it does not stay
    expect(getScripts()).toHaveLength(0);

    // even if it would answer now, it is not asked: without a reset it replays the failure
    amdRequire.answer = { loaded: createMonaco() };
    const error = await loader.init().catch(reason => reason);

    expect(error).toBeInstanceOf(Error);
    expect(error.message).toContain('cannot be asked to try again');
    expect(error.message).toContain('was on the page before this library');
    expect(error.message).toContain('Reload the page');
    expect(error.message).toContain('loader.config({ monaco })');
    expect(getScripts()).toHaveLength(0);
    expect(amdRequire.reset).not.toHaveBeenCalled();
    expect(amdRequire.calls).toEqual(['config', 'require']);
    expect(loader.__getMonacoInstance()).toBe(null);
  });

  test('every later call rejects the same way, without a reset', async () => {
    const loader = createLoader();
    const amdRequire = await failWithTheLoaderOfThePage(loader);

    await expect(loader.init()).rejects.toThrow('cannot be asked to try again');
    await expect(loader.init()).rejects.toThrow('cannot be asked to try again');

    expect(amdRequire.reset).not.toHaveBeenCalled();
    expect(amdRequire).toHaveBeenCalledTimes(1);
  });

  test('one that has no `reset` function rejects the same way', async () => {
    const loader = createLoader();
    const amdRequire = await failWithTheLoaderOfThePage(loader, { withReset: false });

    await expect(loader.init()).rejects.toThrow('cannot be asked to try again');
    expect(amdRequire).toHaveBeenCalledTimes(1);
    expect(getScripts()).toHaveLength(0);
  });

  test('it is not reset either when it comes back while the script of the retry is loading', async () => {
    const loader = createLoader();
    const amdRequire = await failWithTheLoaderOfThePage(loader);

    delete window.require;
    const retried = loader.init();
    expect(getScripts()).toHaveLength(1);

    window.require = amdRequire;
    fireLoad(getScripts()[0]);

    await expect(retried).rejects.toThrow('cannot be asked to try again');
    expect(amdRequire.reset).not.toHaveBeenCalled();
    expect(amdRequire).toHaveBeenCalledTimes(1);
  });

  test('a provided instance is the way out', async () => {
    const loader = createLoader();
    const monaco = createMonaco();
    const amdRequire = await failWithTheLoaderOfThePage(loader);

    loader.config({ monaco });

    await expect(loader.init()).resolves.toBe(monaco);
    expect(amdRequire.reset).not.toHaveBeenCalled();
  });

  test('the monaco loader installed later by the script of this library is used and can be reset', async () => {
    const loader = createLoader();
    const monaco = createMonaco();
    const pageRequire = await failWithTheLoaderOfThePage(loader);

    // the page dropped its loader; the next attempt injects the script, which installs its own
    delete window.require;
    const second = loader.init();
    const ownRequire = installAmdRequire({ error: MODULE_ERROR });
    fireLoad(getScripts()[0]);
    await expect(second).rejects.toBeInstanceOf(Error);

    ownRequire.answer = { loaded: monaco };
    await expect(loader.init()).resolves.toBe(monaco);

    expect(ownRequire.calls).toEqual(['config', 'require', 'reset', 'config', 'require']);
    expect(pageRequire.reset).not.toHaveBeenCalled();
  });
});

describe('.init: another AMD loader on the page', () => {
  test('rejects when the script installed nothing: it is not the loader script of monaco', async () => {
    const loader = createLoader();
    loader.config({ paths: { vs: 'https://app.example/vs' } });

    // e.g. a server that answered with its HTML page
    const promise = loader.init();
    fireLoad(getScripts()[0]);

    const error = await promise.catch(reason => reason);

    expect(error).toBeInstanceOf(Error);
    expect(error.message).toContain('https://app.example/vs/loader.js');
    expect(error.message).toContain('is not the loader script of monaco');
    expect(error.message).toContain('paths: { vs }');
    expect(error.message).toContain('loader.config({ monaco })');
    expect(error.message).not.toContain('another AMD loader');
    expect(getScripts()).toHaveLength(0);
  });

  test('rejects when another AMD loader kept the monaco loader from installing itself', async () => {
    const loader = createLoader();
    window.define = () => {};
    window.define.amd = {};

    const promise = loader.init();
    fireLoad(getScripts()[0]);

    const error = await promise.catch(reason => reason);

    expect(error).toBeInstanceOf(Error);
    expect(error.message).toContain('/loader.js');
    expect(error.message).toContain('another AMD loader');
    expect(error.message).toContain('loader.config({ monaco })');
    expect(getScripts()).toHaveLength(0);
  });

  test('rejects when `require` has no `config` function', async () => {
    const loader = createLoader();

    const promise = loader.init();
    window.require = () => {};
    fireLoad(getScripts()[0]);

    await expect(promise).rejects.toThrow('loader.config({ monaco })');
  });

  test('rejects when `require.config` throws', async () => {
    const loader = createLoader();
    const reason = new Error('t.config is not a function');

    const promise = loader.init();
    installAmdRequire({ configThrows: reason });
    fireLoad(getScripts()[0]);

    const error = await promise.catch(caught => caught);

    expect(error.message).toContain('loader.config({ monaco })');
    expect(error.cause).toBe(reason);
  });

  test('can try again afterwards', async () => {
    const loader = createLoader();
    const monaco = createMonaco();

    const failed = loader.init();
    fireLoad(getScripts()[0]);
    await expect(failed).rejects.toBeInstanceOf(Error);

    const retried = loader.init();
    installAmdRequire({ loaded: monaco });
    fireLoad(getScripts()[0]);

    await expect(retried).resolves.toBe(monaco);
  });
});

describe('.init: cancelation', () => {
  test('a canceled call rejects with the cancelation object, the others resolve', async () => {
    const loader = createLoader();
    const monaco = createMonaco();

    const canceled = loader.init();
    const other = loader.init();
    canceled.cancel();

    installAmdRequire({ loaded: monaco });
    fireLoad(getScripts()[0]);

    await expect(canceled).rejects.toEqual(CANCELATION_MESSAGE);
    await expect(other).resolves.toBe(monaco);
  });

  test('canceling does not stop the load: the next call gets the instance', async () => {
    const loader = createLoader();
    const monaco = createMonaco();

    const canceled = loader.init();
    canceled.cancel();
    installAmdRequire({ loaded: monaco });
    fireLoad(getScripts()[0]);

    await expect(canceled).rejects.toEqual(CANCELATION_MESSAGE);
    await expect(loader.init()).resolves.toBe(monaco);
    expect(getScripts()).toHaveLength(1);
  });

  test('a canceled call rejects with the failure when the load fails', async () => {
    const loader = createLoader();

    const canceled = loader.init();
    canceled.cancel();
    fireError(getScripts()[0]);

    await expect(canceled).rejects.toBeInstanceOf(Error);
  });

  test('a call can be canceled after an instance is available too', async () => {
    const loader = createLoader();
    loader.config({ monaco: createMonaco() });

    await loader.init();
    const canceled = loader.init();
    canceled.cancel();

    await expect(canceled).rejects.toEqual(CANCELATION_MESSAGE);
  });
});

describe('.config: a monaco instance', () => {
  test('resolves with the provided instance and injects no script', async () => {
    const loader = createLoader();
    const monaco = createMonaco();

    loader.config({ monaco });

    expect(loader.__getMonacoInstance()).toBe(monaco);
    await expect(loader.init()).resolves.toBe(monaco);
    expect(getScripts()).toHaveLength(0);
  });

  test('resolves with a monaco that is already on the page and injects no script', async () => {
    const loader = createLoader();
    const monaco = createMonaco();
    window.monaco = monaco;

    await expect(loader.init()).resolves.toBe(monaco);
    expect(getScripts()).toHaveLength(0);
    expect(loader.__getMonacoInstance()).toBe(monaco);
  });

  test('a later call without an instance keeps the provided one', async () => {
    const loader = createLoader();
    const monaco = createMonaco();

    loader.config({ monaco });
    loader.config({ paths: { vs: 'https://example.com/vs' } });
    loader.config({ 'vs/nls': { availableLanguages: { '*': 'de' } } });

    expect(loader.__getMonacoInstance()).toBe(monaco);
    await expect(loader.init()).resolves.toBe(monaco);
    expect(getScripts()).toHaveLength(0);
  });

  test('a later call keeps the instance `init` resolved with', async () => {
    const loader = createLoader();
    const monaco = createMonaco();

    const promise = loader.init();
    installAmdRequire({ loaded: monaco });
    fireLoad(getScripts()[0]);
    await promise;

    loader.config({ paths: { vs: 'https://example.com/vs' } });

    expect(loader.__getMonacoInstance()).toBe(monaco);
    await expect(loader.init()).resolves.toBe(monaco);
  });

  test('before the first `init`, the last provided instance wins', async () => {
    const loader = createLoader();
    const first = createMonaco('first');
    const second = createMonaco('second');

    loader.config({ monaco: first });
    loader.config({ monaco: second });

    await expect(loader.init()).resolves.toBe(second);
  });

  test('another instance provided after the initialization is ignored with one warning', async () => {
    const loader = createLoader();
    const monaco = createMonaco('first');
    jest.spyOn(console, 'warn').mockImplementation(() => {});

    loader.config({ monaco });
    await loader.init();

    loader.config({ monaco });
    expect(console.warn).not.toHaveBeenCalled();

    loader.config({ monaco: createMonaco('second') });
    loader.config({ monaco: createMonaco('third') });

    expect(console.warn).toHaveBeenCalledTimes(1);
    expect(loader.__getMonacoInstance()).toBe(monaco);
    await expect(loader.init()).resolves.toBe(monaco);
  });

  test('an instance provided while a load is in flight does not replace its result', async () => {
    const loader = createLoader();
    const loaded = createMonaco('loaded');
    jest.spyOn(console, 'warn').mockImplementation(() => {});

    const promise = loader.init();
    loader.config({ monaco: createMonaco('provided') });
    installAmdRequire({ loaded });
    fireLoad(getScripts()[0]);

    await expect(promise).resolves.toBe(loaded);
    expect(loader.__getMonacoInstance()).toBe(loaded);
    await expect(loader.init()).resolves.toBe(loaded);
    expect(console.warn).toHaveBeenCalledTimes(1);
  });
});

// `useMonaco` of @monaco-editor/react reads the getter first and calls `init` only when
// it returns nothing, so the getter must never name an instance `init` would not resolve with
describe('.__getMonacoInstance: agrees with .init', () => {
  test('before any `init`: the provided instance, which `init` resolves with', async () => {
    const loader = createLoader();
    const provided = createMonaco('provided');

    expect(loader.__getMonacoInstance()).toBe(null);

    loader.config({ monaco: provided });

    expect(loader.__getMonacoInstance()).toBe(provided);
    await expect(loader.init()).resolves.toBe(provided);
    expect(loader.__getMonacoInstance()).toBe(provided);
  });

  test('while a load is in flight: nothing, also when an instance is provided meanwhile', async () => {
    const loader = createLoader();
    const loaded = createMonaco('loaded');
    jest.spyOn(console, 'warn').mockImplementation(() => {});

    const first = loader.init();
    expect(loader.__getMonacoInstance()).toBe(null);

    loader.config({ monaco: createMonaco('provided') });
    expect(loader.__getMonacoInstance()).toBe(null);

    // a caller that got nothing from the getter joins the load instead of starting with the provided one
    const joined = loader.init();
    expect(getScripts()).toHaveLength(1);
    expect(loader.__getMonacoInstance()).toBe(null);

    installAmdRequire({ loaded });
    fireLoad(getScripts()[0]);

    await expect(first).resolves.toBe(loaded);
    await expect(joined).resolves.toBe(loaded);
  });

  test('after the load succeeded: the loaded instance, with one warning about the provided one', async () => {
    const loader = createLoader();
    const loaded = createMonaco('loaded');
    jest.spyOn(console, 'warn').mockImplementation(() => {});

    const promise = loader.init();
    loader.config({ monaco: createMonaco('provided') });
    expect(console.warn).not.toHaveBeenCalled();

    installAmdRequire({ loaded });
    fireLoad(getScripts()[0]);
    await promise;

    expect(loader.__getMonacoInstance()).toBe(loaded);
    await expect(loader.init()).resolves.toBe(loaded);
    expect(loader.__getMonacoInstance()).toBe(loaded);
    expect(console.warn).toHaveBeenCalledTimes(1);
  });

  test('after the load failed: the provided instance again, and the next `init` resolves with it', async () => {
    const loader = createLoader();
    const provided = createMonaco('provided');
    jest.spyOn(console, 'warn').mockImplementation(() => {});

    const failed = loader.init();
    loader.config({ monaco: provided });
    expect(loader.__getMonacoInstance()).toBe(null);

    fireError(getScripts()[0]);
    await expect(failed).rejects.toBeInstanceOf(Error);

    expect(loader.__getMonacoInstance()).toBe(provided);
    await expect(loader.init()).resolves.toBe(provided);
    expect(loader.__getMonacoInstance()).toBe(provided);
    expect(getScripts()).toHaveLength(0);
    expect(console.warn).not.toHaveBeenCalled();
  });

  test('while an initialization with a provided instance is in flight: that instance, not a newer one', async () => {
    const loader = createLoader();
    const first = createMonaco('first');
    jest.spyOn(console, 'warn').mockImplementation(() => {});

    loader.config({ monaco: first });
    const promise = loader.init();

    // `init` has not resolved yet (it does on the next tick)
    loader.config({ monaco: createMonaco('second') });
    expect(loader.__getMonacoInstance()).toBe(first);

    await expect(promise).resolves.toBe(first);
    expect(loader.__getMonacoInstance()).toBe(first);
    expect(console.warn).toHaveBeenCalledTimes(1);
  });

  test('at every step the getter returns either nothing or what `init` resolves with', async () => {
    const loader = createLoader();
    const loaded = createMonaco('loaded');
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    const seen = [];
    const look = () => seen.push(loader.__getMonacoInstance());

    look();
    const promise = loader.init();
    look();
    loader.config({ monaco: createMonaco('provided') });
    look();
    installAmdRequire({ loaded });
    look();
    fireLoad(getScripts()[0]);
    look();
    const resolved = await promise;
    look();

    expect(resolved).toBe(loaded);
    seen.forEach(instance => expect([null, resolved]).toContain(instance));
    expect(seen[seen.length - 1]).toBe(resolved);
  });
});

describe('.config: the configuration object', () => {
  test('is not changed', () => {
    const loader = createLoader();
    const config = {
      paths: { vs: 'https://example.com/vs' },
      'vs/nls': { availableLanguages: { '*': 'de' } },
    };
    const copy = JSON.parse(JSON.stringify(config));

    loader.config(config);
    loader.config({ 'vs/nls': { availableLanguages: { '*': 'fr' } } });
    loader.config(config);

    expect(config).toEqual(copy);
  });

  test('can be frozen', () => {
    const loader = createLoader();
    const config = Object.freeze({
      'vs/nls': Object.freeze({ availableLanguages: Object.freeze({ '*': 'de' }) }),
    });

    expect(() => {
      loader.config(config);
      loader.config(config);
    }).not.toThrow();
  });

  test('is merged with the default one', async () => {
    const loader = createLoader();

    loader.config({ 'vs/nls': { availableLanguages: { '*': 'en' } } });

    const promise = loader.init();
    const amdRequire = installAmdRequire({ loaded: createMonaco() });
    fireLoad(getScripts()[0]);
    await promise;

    const [loaderConfig] = amdRequire.config.mock.calls[0];
    expect(loaderConfig.paths.vs).toMatch(DEFAULT_VS);
    expect(loaderConfig['vs/nls']).toEqual({ availableLanguages: { '*': 'en' } });
  });

  test('a change of the object after the call has no effect', () => {
    const loader = createLoader();
    const config = { paths: { vs: 'https://first.example/vs' } };

    loader.config(config);
    config.paths.vs = 'https://second.example/vs';
    loader.init().catch(() => {});

    expect(getScripts()[0].src).toBe('https://first.example/vs/loader.js');
  });

  // a child component may call `init` in its effect before the effect of its parent calls `config`
  test('a call made while the loader script is on its way still reaches the monaco loader', async () => {
    const loader = createLoader();
    loader.config({ paths: { vs: 'https://first.example/vs' } });
    const onError = () => {};

    const promise = loader.init();
    loader.config({ 'vs/css': { disabled: true } });
    loader.config({ onError, cspNonce: 'late' });

    const amdRequire = installAmdRequire({ loaded: createMonaco() });
    fireLoad(getScripts()[0]);
    await promise;

    expect(amdRequire.config).toHaveBeenCalledTimes(1);
    expect(amdRequire.config.mock.calls[0][0]).toEqual({
      paths: { vs: 'https://first.example/vs' },
      'vs/css': { disabled: true },
      onError,
      cspNonce: 'late',
    });
  });

  test('a new `paths.vs` set while the loader script is on its way does not move the attempt', async () => {
    const loader = createLoader();
    loader.config({ paths: { vs: 'https://first.example/vs' } });

    const promise = loader.init();
    loader.config({ paths: { vs: 'https://second.example/vs', other: 'https://other.example' } });

    const amdRequire = installAmdRequire({ loaded: createMonaco() });
    fireLoad(getScripts()[0]);
    await promise;

    // one origin for the loader script and for monaco; the other paths are not held back
    expect(getScripts()).toHaveLength(1);
    expect(getScripts()[0].src).toBe('https://first.example/vs/loader.js');
    expect(amdRequire.config.mock.calls[0][0]).toEqual({
      paths: { vs: 'https://first.example/vs', other: 'https://other.example' },
    });
  });

  test('... and applies to the next attempt, when the one in flight fails', async () => {
    const loader = createLoader();
    const monaco = createMonaco();
    loader.config({ paths: { vs: 'https://first.example/vs' } });

    const failed = loader.init();
    loader.config({ paths: { vs: 'https://second.example/vs' } });

    const error = await (fireError(getScripts()[0]), failed.catch(reason => reason));
    expect(error.message).toContain('https://first.example/vs/loader.js');

    const retried = loader.init();
    expect(getScripts()[0].src).toBe('https://second.example/vs/loader.js');

    const amdRequire = installAmdRequire({ loaded: monaco });
    fireLoad(getScripts()[0]);

    await expect(retried).resolves.toBe(monaco);
    expect(amdRequire.config.mock.calls[0][0]).toEqual({ paths: { vs: 'https://second.example/vs' } });
  });

  test('... also when the failure comes after the loader script: the error names the origin of the attempt', async () => {
    const loader = createLoader();
    loader.config({ paths: { vs: 'https://first.example/vs' } });

    const failed = loader.init();
    loader.config({ paths: { vs: 'https://second.example/vs' } });

    const amdRequire = installAmdRequire({ error: { moduleId: 'vs/editor/editor.main' } });
    fireLoad(getScripts()[0]);

    const error = await failed.catch(reason => reason);
    expect(error.message).toContain('https://first.example/vs');
    expect(error.message).not.toContain('second.example');

    amdRequire.answer = { loaded: createMonaco() };
    await loader.init();

    expect(amdRequire.config).toHaveBeenLastCalledWith({ paths: { vs: 'https://second.example/vs' } });
  });

  test('the attributes of the script tag are the ones set before the attempt started', async () => {
    const loader = createLoader();
    loader.config({ script: { nonce: 'early' } });

    const promise = loader.init();
    loader.config({ script: { nonce: 'late', integrity: 'sha384-late', crossOrigin: 'use-credentials' } });

    const [script] = getScripts();
    const amdRequire = installAmdRequire({ loaded: createMonaco() });
    fireLoad(script);
    await promise;

    expect(script.getAttribute('nonce')).toBe('early');
    expect(script.hasAttribute('integrity')).toBe(false);
    expect(script.hasAttribute('crossorigin')).toBe(false);
    // the monaco loader is configured later, with what is known by then
    expect(amdRequire.config.mock.calls[0][0].cspNonce).toBe('late');
    expect(amdRequire.config.mock.calls[0][0]).not.toHaveProperty('script');
  });

  test('a call made after the monaco loader was configured does not reach it', async () => {
    const loader = createLoader();

    const promise = loader.init();
    const amdRequire = installAmdRequire({ loaded: createMonaco() });
    fireLoad(getScripts()[0]);
    loader.config({ 'vs/css': { disabled: true } });
    await promise;

    expect(amdRequire.config).toHaveBeenCalledTimes(1);
    expect(amdRequire.config.mock.calls[0][0]).not.toHaveProperty('vs/css');
  });

  test('keeps values that are not plain objects as they are', async () => {
    const loader = createLoader();
    class Policy {}
    const trustedTypesPolicy = new Policy();
    const onError = () => {};

    loader.config({ trustedTypesPolicy, onError });

    const promise = loader.init();
    const amdRequire = installAmdRequire({ loaded: createMonaco() });
    fireLoad(getScripts()[0]);
    await promise;

    const [loaderConfig] = amdRequire.config.mock.calls[0];
    expect(loaderConfig.trustedTypesPolicy).toBe(trustedTypesPolicy);
    expect(loaderConfig.onError).toBe(onError);
  });
});

describe('.config: attributes of the injected script', () => {
  async function load(loader) {
    const promise = loader.init();
    const [script] = getScripts();
    const amdRequire = installAmdRequire({ loaded: createMonaco() });
    fireLoad(script);
    await promise;

    return { script, loaderConfig: amdRequire.config.mock.calls[0][0] };
  }

  test('`script` sets the attributes and is not handed to the monaco loader', async () => {
    const loader = createLoader();

    loader.config({
      script: { nonce: 'abc', crossOrigin: 'use-credentials', integrity: 'sha384-hash' },
    });
    const { script, loaderConfig } = await load(loader);

    expect(script.getAttribute('nonce')).toBe('abc');
    expect(script.getAttribute('crossorigin')).toBe('use-credentials');
    expect(script.getAttribute('integrity')).toBe('sha384-hash');
    expect(loaderConfig).not.toHaveProperty('script');
  });

  test('`script.nonce` is forwarded to the monaco loader as `cspNonce`', async () => {
    const loader = createLoader();

    loader.config({ script: { nonce: 'abc' } });
    const { loaderConfig } = await load(loader);

    expect(loaderConfig.cspNonce).toBe('abc');
  });

  test('`cspNonce` alone is used for the injected script too', async () => {
    const loader = createLoader();

    loader.config({ cspNonce: 'abc' });
    const { script, loaderConfig } = await load(loader);

    expect(script.getAttribute('nonce')).toBe('abc');
    expect(loaderConfig.cspNonce).toBe('abc');
  });

  test('`script.nonce` does not override an explicit `cspNonce`', async () => {
    const loader = createLoader();

    loader.config({ cspNonce: 'for-monaco', script: { nonce: 'for-the-tag' } });
    const { script, loaderConfig } = await load(loader);

    expect(script.getAttribute('nonce')).toBe('for-the-tag');
    expect(loaderConfig.cspNonce).toBe('for-monaco');
  });

  test('`integrity` without `crossOrigin` makes the request anonymous', async () => {
    const loader = createLoader();

    loader.config({ script: { integrity: 'sha384-hash' } });
    const { script } = await load(loader);

    expect(script.getAttribute('crossorigin')).toBe('anonymous');
  });

  test('the attributes can be set in separate calls', async () => {
    const loader = createLoader();

    loader.config({ script: { nonce: 'abc' } });
    loader.config({ script: { crossOrigin: 'anonymous' } });
    const { script } = await load(loader);

    expect(script.getAttribute('nonce')).toBe('abc');
    expect(script.getAttribute('crossorigin')).toBe('anonymous');
  });

  test('the configuration object of the caller keeps `script`', async () => {
    const loader = createLoader();
    const config = { script: { nonce: 'abc' } };

    loader.config(config);
    await load(loader);

    expect(config).toEqual({ script: { nonce: 'abc' } });
  });
});

// monaco 0.56 - 0.58 ask their AMD loader for a language module that their own file never defines
describe('.init: a configured language', () => {
  const VS = 'https://cdn.jsdelivr.net/npm/monaco-editor@0.58.0/min/vs';
  const german = { 'vs/nls': { availableLanguages: { '*': 'de' } } };

  function getLanguageScripts() {
    return getScripts().filter(script => script.src.includes('/nls/lang/'));
  }

  // init() up to the moment the monaco loader is configured
  function start(loader, options) {
    const promise = loader.init();
    const amdRequire = installAmdRequire({ loaded: createMonaco(), ...options });
    fireLoad(getScripts()[0]);

    return { promise, amdRequire };
  }

  test('without one nothing is requested and the editor is required at once', async () => {
    const loader = createLoader();

    const { promise, amdRequire } = start(loader);

    expect(amdRequire.calls).toEqual(['config', 'require']);
    expect(getScripts()).toHaveLength(1);
    await promise;
    expect(window.define).not.toHaveBeenCalled();
  });

  test.each([
    ['English', { '*': 'en' }],
    ['an empty one', { '*': '' }],
    ['one that is not a string', { '*': ['de'] }],
    ['none for `*`', { typescript: 'de' }],
  ])('with %s nothing is requested either', async (_, availableLanguages) => {
    const loader = createLoader();
    loader.config({ 'vs/nls': { availableLanguages } });

    const { promise, amdRequire } = start(loader);

    expect(amdRequire.calls).toEqual(['config', 'require']);
    expect(getScripts()).toHaveLength(1);
    await promise;
  });

  test('the language file is loaded before the editor is required, and its module is defined', async () => {
    const loader = createLoader();
    loader.config({ paths: { vs: VS }, ...german });

    const { promise, amdRequire } = start(loader);

    // the monaco loader is configured as asked; the editor waits for the language file
    expect(amdRequire.config.mock.calls[0][0]['vs/nls']).toEqual({ availableLanguages: { '*': 'de' } });
    expect(amdRequire.calls).toEqual(['config']);

    const [languageScript] = getLanguageScripts();
    expect(getLanguageScripts()).toHaveLength(1);
    expect(languageScript.src).toBe(`${VS}/nls/lang/de.js`);

    fireLoad(languageScript);

    expect(amdRequire.calls).toEqual(['config', 'has:vs/nls/lang/de', 'define:vs/nls/lang/de', 'require']);
    expect(window.define).toHaveBeenCalledWith('vs/nls/lang/de', [], expect.any(Function));
    expect(window.define.mock.calls[0][2]()).toEqual({});
    // its work is done
    expect(getLanguageScripts()).toHaveLength(0);

    await expect(promise).resolves.toEqual(createMonaco());
  });

  test('the language is taken from the configuration as it is when the loader script arrives', async () => {
    const loader = createLoader();
    loader.config({ paths: { vs: VS } });

    const promise = loader.init();
    loader.config(german);
    const amdRequire = installAmdRequire({ loaded: createMonaco() });
    fireLoad(getScripts()[0]);

    expect(getLanguageScripts()[0].src).toBe(`${VS}/nls/lang/de.js`);
    fireLoad(getLanguageScripts()[0]);

    await promise;
    expect(amdRequire.calls).toEqual(['config', 'has:vs/nls/lang/de', 'define:vs/nls/lang/de', 'require']);
  });

  test('a language monaco does not have: the module is defined all the same, the editor comes up', async () => {
    const loader = createLoader();
    loader.config({ paths: { vs: VS }, 'vs/nls': { availableLanguages: { '*': 'xx' } } });

    const { promise, amdRequire } = start(loader);
    fireError(getLanguageScripts()[0]);

    expect(amdRequire.calls).toEqual(['config', 'has:vs/nls/lang/xx', 'define:vs/nls/lang/xx', 'require']);
    expect(getLanguageScripts()).toHaveLength(0);
    await expect(promise).resolves.toEqual(createMonaco());
  });

  test('a monaco that defines the module itself is left alone', async () => {
    const loader = createLoader();
    loader.config({ paths: { vs: VS }, ...german });

    const { promise, amdRequire } = start(loader);
    // what a named `define` in the file would do
    amdRequire.defined.push('vs/nls/lang/de');
    fireLoad(getLanguageScripts()[0]);

    expect(window.define).not.toHaveBeenCalled();
    expect(amdRequire.calls).toEqual(['config', 'has:vs/nls/lang/de', 'require']);
    await promise;
  });

  test.each([
    'https://cdn.jsdelivr.net/npm/monaco-editor@0.52.2/min/vs',
    'https://unpkg.com/monaco-editor@0.45.0/min/vs',
    'https://cdnjs.cloudflare.com/ajax/libs/monaco-editor/0.54.0/min/vs',
    'https://cdn.jsdelivr.net/npm/monaco-editor@0.55.1/min/vs',
  ])('a path that names a monaco without such files gets no request: %s', async vs => {
    const loader = createLoader();
    loader.config({ paths: { vs }, ...german });

    const { promise, amdRequire } = start(loader);

    // the language is the business of that monaco alone, as it was
    expect(amdRequire.calls).toEqual(['config', 'require']);
    expect(amdRequire.config.mock.calls[0][0]['vs/nls']).toEqual({ availableLanguages: { '*': 'de' } });
    expect(getScripts()).toHaveLength(1);
    expect(window.define).not.toHaveBeenCalled();
    await promise;
  });

  test.each([
    'https://cdn.jsdelivr.net/npm/monaco-editor@0.56.0/min/vs',
    'https://cdnjs.cloudflare.com/ajax/libs/monaco-editor/0.58.0/min/vs',
    'https://cdn.jsdelivr.net/npm/monaco-editor@1.0.0/min/vs',
    'https://app.example/static/monaco/vs',
    '/vs',
  ])('a newer monaco, or a path that does not tell, gets the request: %s', async vs => {
    const loader = createLoader();
    loader.config({ paths: { vs }, ...german });

    const { promise } = start(loader);

    expect(getLanguageScripts()).toHaveLength(1);
    expect(getLanguageScripts()[0].getAttribute('src')).toBe(`${vs}/nls/lang/de.js`);

    fireLoad(getLanguageScripts()[0]);
    await promise;
  });

  test('the default path gets it', async () => {
    const loader = createLoader();
    loader.config(german);

    const { promise } = start(loader);

    expect(getLanguageScripts()[0].src.replace(/\/nls\/lang\/de\.js$/, '')).toMatch(DEFAULT_VS);
    fireLoad(getLanguageScripts()[0]);
    await promise;
  });

  test('the tag carries the nonce and the CORS mode of the loader script, not its integrity hash', async () => {
    const loader = createLoader();
    loader.config({
      paths: { vs: VS },
      script: { nonce: 'abc', crossOrigin: 'anonymous', integrity: 'sha384-of-the-loader-script' },
      ...german,
    });

    const { promise } = start(loader);
    const [languageScript] = getLanguageScripts();

    expect(languageScript.getAttribute('nonce')).toBe('abc');
    expect(languageScript.getAttribute('crossorigin')).toBe('anonymous');
    expect(languageScript.hasAttribute('integrity')).toBe(false);

    fireLoad(languageScript);
    await promise;
  });

  test('a retry loads the file and defines the module again (the monaco loader was reset)', async () => {
    const loader = createLoader();
    const monaco = createMonaco();
    loader.config({ paths: { vs: VS }, ...german });

    const { promise, amdRequire } = start(loader, { loaded: undefined, error: { moduleId: 'vs/editor/editor.main' } });
    fireLoad(getLanguageScripts()[0]);
    await expect(promise).rejects.toBeInstanceOf(Error);

    amdRequire.answer = { loaded: monaco };
    const retried = loader.init();
    fireLoad(getLanguageScripts()[0]);

    await expect(retried).resolves.toBe(monaco);
    expect(amdRequire.calls).toEqual([
      'config', 'has:vs/nls/lang/de', 'define:vs/nls/lang/de', 'require',
      'reset',
      'config', 'has:vs/nls/lang/de', 'define:vs/nls/lang/de', 'require',
    ]);
  });

  test('without a `define` function the editor is required all the same', async () => {
    const loader = createLoader();
    loader.config({ paths: { vs: VS }, ...german });

    const { promise, amdRequire } = start(loader, { withDefine: false });
    fireLoad(getLanguageScripts()[0]);

    expect(amdRequire.calls).toEqual(['config', 'require']);
    await promise;
  });

  test('a `define` that throws does not stop the editor from being required', async () => {
    const loader = createLoader();
    loader.config({ paths: { vs: VS }, ...german });

    const { promise, amdRequire } = start(loader);
    window.define = jest.fn(() => {
      throw new Error('not today');
    });
    fireLoad(getLanguageScripts()[0]);

    expect(amdRequire.calls).toEqual(['config', 'has:vs/nls/lang/de', 'require']);
    await promise;
  });

  test('`init` rejects, and does not stay pending, when requiring the editor throws afterwards', async () => {
    const loader = createLoader();
    const reason = new Error('Unrecognized require call');
    loader.config({ paths: { vs: VS }, ...german });

    const { promise } = start(loader, { requireThrows: reason });
    fireLoad(getLanguageScripts()[0]);

    const error = await promise.catch(caught => caught);

    expect(error).toBeInstanceOf(Error);
    expect(error.message).toContain(VS);
    expect(error.cause).toBe(reason);
  });
});
