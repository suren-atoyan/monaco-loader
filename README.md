# @monaco-editor/loader &middot; [![monthly downloads](https://img.shields.io/npm/dm/@monaco-editor/loader)](https://www.npmjs.com/package/@monaco-editor/loader) [![gitHub license](https://img.shields.io/badge/license-MIT-blue.svg)](https://github.com/suren-atoyan/monaco-loader/blob/master/LICENSE) [![npm version](https://img.shields.io/npm/v/@monaco-editor/loader.svg?style=flat)](https://www.npmjs.com/package/@monaco-editor/loader) [![PRs welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](https://github.com/suren-atoyan/monaco-loader/pulls)

The utility to easy setup `monaco-editor` into your browser

## Synopsis

Configure and download monaco sources via its loader script, without needing to use webpack's (or any other module bundler's) configuration files

## Motivation

It's been a while we are working with `monaco editor`. It's a great library and provides a powerful editor out of the box. Anyway, there were couple of problems related to the setup process. The main problem is the need to do some additional `webpack` configuration; that's not bad, but some quite useful tools, like `CRA`, aren't happy with that fact. The library [`@monaco-editor/react`](https://github.com/suren-atoyan/monaco-react) was being created to solve that problem - `monaco editor wrapper for easy/one-line integration with React applications without needing to use webpack's (or any other module bundler's) configuration files`. In that library, there was a utility that cares about the initialization process of monaco and overcomes the additional use of webpack configuration. That utility grows over time and now it's a separate library. Now, you can easily setup monaco into your browser, create your own editors, wrappers for React/Vue/Angular of whatever you want.

## How it works

Monaco editor provides a script called `loader`, which itself provides tooling to download monaco sources. The library, under the hood, handles the configuration and loading part and gives us an easy-to-use API to interact with it

## Documentation

#### Contents

* [Installation](#installation)
* [Introduction](#introduction)
* [Usage](#usage)
  * [.config](#config)
  * [.init](#init)
* [Security](#security)
* [Notes](#notes)
  * [For pages with another AMD loader](#for-pages-with-another-amd-loader)
  * [For `electron` users](#for-electron-users)
  * [For `Next.js` users](#for-nextjs-users)

### Installation

```bash
npm install @monaco-editor/loader
```

or

```bash
yarn add @monaco-editor/loader
```

NOTE: For TypeScript type definitions, this package uses the [monaco-editor](https://www.npmjs.com/package/monaco-editor) package as an optional peer dependency. So, if you need types and don't already have the [monaco-editor](https://www.npmjs.com/package/monaco-editor) package installed, you will need to do so. Without it the package works the same; only the `Monaco` type is not available.

### Introduction

The library exports types and the utility called `loader`, the last one has two methods

* [.config](#config)
* [.init](#init)

### Usage

```javascript
import loader from '@monaco-editor/loader';

loader.init().then(monaco => {
  monaco.editor.create(/* editor container, e.g. document.body */, {
    value: '// some comment',
    language: 'javascript',
  });
});
```

[codesandbox](https://codesandbox.io/s/simple-usage-os49p)

#### .config

By using the `.config` method we can configure the monaco loader. By default all sources come from CDN, you can change that behavior and load them from wherever you want

```javascript
import loader from '@monaco-editor/loader';

// you can change the source of the monaco files
loader.config({ paths: { vs: '...' } });

// you can configure the locales
loader.config({ 'vs/nls': { availableLanguages: { '*': 'de' } } });

// or
loader.config({
  paths: {
    vs: '...',
  },
  'vs/nls' : {
    availableLanguages: {
      '*': 'de',
    },
  },
});

loader.init().then(monaco => { /* ... */ });
```

[codesandbox](https://codesandbox.io/s/config-o6zn6)

The configuration object is merged into the current configuration and is never changed by the library.

Call `.config` before `.init` when you can. A call made after `.init`, while the loader script is still on its way, counts too (a parent component may configure the loader after its child has started the initialization), with one exception: `paths.vs` and `script` are fixed when an initialization starts, so it never takes the loader script from one place and monaco from another. A new `paths.vs` applies to the next attempt. A call made after monaco is loaded changes nothing.

##### The language of the editor (`vs/nls`)

What `'vs/nls': { availableLanguages: { '*': 'de' } }` does depends on the version of monaco that is loaded:

| monaco | with a language configured |
| --- | --- |
| up to 0.52.2 | works |
| 0.53.0, 0.54.0 | not reliable: depending on the order in which monaco's files arrive, the editor is in that language or in English; with 0.53.0 `.init` may also never settle |
| 0.55.x | the editor does not load: monaco asks for a language file under a name that is not in its package. The library does not work around it - use another version |
| 0.56.0 - 0.58.0 (the default) | works, with the help of this library (since 1.8.0) |

Monaco 0.56 - 0.58 asks its loader for a language file that never reports back, so on its own it would not load at all. The library loads `<paths.vs>/nls/lang/<language>.js` itself before the editor (with the `nonce` and `crossOrigin` of the [loader script tag](#configure-the-loader-script-tag)). If monaco does not have the language, the editor comes up in English. Nothing is requested when no language is configured, and nothing when `paths.vs` names an older version (`.../monaco-editor@0.52.2/...`). If `paths.vs` does not tell the version and your copy is older than 0.56, there will be one failed request (404) for that file; it is harmless.

#### Configure the loader script tag

By default the loader script (`<paths.vs>/loader.js`) is injected as a plain `<script>` tag. With the `script` field you can set its `nonce`, `crossOrigin` and `integrity` attributes

```javascript
import loader from '@monaco-editor/loader';

loader.config({
  script: {
    // for pages with a Content Security Policy; it is also handed
    // to the monaco loader, so the scripts it injects carry the same nonce
    nonce: '...',
    // errors of a script from another origin are reported in full, instead of as "Script error."
    crossOrigin: 'anonymous',
    // the Subresource Integrity hash of `loader.js` (`crossOrigin` defaults to `anonymous` with it)
    integrity: 'sha384-...',
  },
});
```

`cspNonce`, the option of the monaco loader itself, is supported too: `loader.config({ cspNonce: '...' })` puts the nonce both on the loader script tag and on the tags the monaco loader injects.

NOTE: these attributes describe the loader script tag only. Please check the [Security](#security) section to see what they do and do not protect.

#### Configure the loader to load the monaco as an npm package

```javascript
import loader from '@monaco-editor/loader';
import * as monaco from 'monaco-editor';

loader.config({ monaco });

loader.init().then(monacoInstance => { /* ... */ });
```

[codesandbox](https://codesandbox.io/s/npm-gswrvh)

Provide the instance before the first `.init` call. Monaco is a singleton: once `.init` has resolved with an instance, another one provided later is ignored (with a warning in the console). The same holds for an instance provided while monaco is being downloaded: the download wins, unless it fails - then the next `.init` resolves with the provided instance.

The editor-only build of monaco (without the language services) is accepted as well, also by the types: `monaco-editor/editor/editor.api.js` since monaco 0.56, `monaco-editor/esm/vs/editor/editor.api.js` in 0.55, `monaco-editor/esm/vs/editor/editor.api` before.

#### .init

The `.init` method handles the initialization process. It returns the monaco instance, wrapped with cancelable promise

```javascript
import loader from '@monaco-editor/loader';

loader.init().then(monaco => {
  console.log('Here is the monaco instance', monaco);
});
```

[codesandbox](https://codesandbox.io/s/init-q2ipt)

```javascript
import loader from '@monaco-editor/loader';

const cancelable = loader.init();

cancelable.then(monaco => {
  console.log('You will not see it, as it is canceled');
});

cancelable.cancel();
```

[codesandbox](https://codesandbox.io/s/init-cancelable-9o42y)

`cancel` rejects that one promise with `{ type: 'cancelation', msg: 'operation is manually canceled' }`; it does not stop the download, and other callers are not affected.

All calls share one initialization: calls made while monaco is being loaded inject one script and resolve with the same instance, and so does every call made afterwards.

If the initialization fails, the promise is rejected with an `Error`. Its `message` names the URL that could not be loaded, and its `cause` holds the original event or error. A failed initialization is not remembered, so you can call `.init` again to retry, with or without changing the configuration first

```javascript
import loader from '@monaco-editor/loader';

loader.init().catch(error => {
  console.error(error.message, error.cause);

  // e.g. fall back to your own copy of monaco and try again
  loader.config({ paths: { vs: '/static/monaco/vs' } });

  return loader.init();
});
```

What a retry can and cannot do:

* It works with the monaco loader that is already on the page: the loader is told to forget what it knows and is asked again. Scripts of the failed attempt that are still on their way can register when they arrive. That is harmless when the retry asks for the same version of monaco; to switch to another version after the loader script was loaded, reload the page
* An AMD loader that was on the page before this library (see [below](#for-pages-with-another-amd-loader)) is never reset: it would forget the modules of the page. If monaco could not be loaded with it, every later `.init` is rejected at once - reload the page, or provide monaco as an npm package
* Only a failed request leads to a rejection. If the URL of a monaco module (not of the loader script) answers with status 200 and something else than the module - an empty file, or the HTML page some servers send for unknown URLs - the monaco loader never reports back, and `.init` stays pending, as it did in 1.7.0

### Security

By default monaco is downloaded from a CDN at runtime: first the loader script, then the modules and the web workers it asks for. The version is pinned in the [default configuration](https://github.com/suren-atoyan/monaco-loader/blob/master/src/config/index.js#L3), but the files are served by a third party.

* `script.integrity` verifies the loader script only. The files the monaco loader downloads afterwards are not covered by it, so it is not a way to verify monaco as a whole
* If you need full control over the code that runs on your page, do not use the CDN: host the files yourself (`loader.config({ paths: { vs: '...' } })`), or bundle monaco with your application and [provide the instance](#configure-the-loader-to-load-the-monaco-as-an-npm-package) (`loader.config({ monaco })`). In the second case this library downloads nothing
* For a Content Security Policy with nonces, use `script.nonce` (or `cspNonce`). The policy also has to allow the origin monaco is loaded from, its styles and its workers
* To pin another monaco version on the CDN, set the path explicitly: `loader.config({ paths: { vs: 'https://cdn.jsdelivr.net/npm/monaco-editor@<version>/min/vs' } })`

To report a vulnerability, please see [SECURITY.md](./SECURITY.md).

#### Notes

##### For pages with another AMD loader

Monaco is downloaded with its own AMD loader, which defines the global `define` and `require` functions. If the page already has an AMD loader (e.g. RequireJS, or a host application that ships one), the loader of monaco does not install itself and monaco cannot be loaded that way: `.init` is rejected with an error that says so. In that case use monaco as an npm package and [provide the instance](#configure-the-loader-to-load-the-monaco-as-an-npm-package).

The library never resets an AMD loader it did not put on the page itself, so the modules of the page are safe; the price is that a failed load cannot be [retried](#init) with such a loader.

The same globals stay on the page after monaco is loaded, so a UMD library loaded later may register itself through `define` instead of creating its global variable. Load such libraries before monaco, or provide monaco as an npm package.

##### For `electron` users

In general it works fine with electron, but there are several cases that developers usually face to and sometimes it can be confusing. Here they are:

1) **Download process fails** or if you use @monaco-editor/react **You see loading screen stuck**
Usually, it's because your environment doesn't allow you to load external sources. By default, it loads monaco sources from CDN. You can see the [default configuration](https://github.com/suren-atoyan/monaco-loader/blob/master/src/config/index.js#L3). But sure you can change that behavior; the library is fully configurable. Read about it [here](https://github.com/suren-atoyan/monaco-loader#config). So, if you want to download it from your local files, you can do it like this:

```javascript
import loader from '@monaco-editor/loader';

loader.config({ paths: { vs: '../path-to-monaco' } });
```

or, if you want to use it as an npm package, you can do it like this:

```javascript
import loader from '@monaco-editor/loader';
import * as monaco from 'monaco-editor';

loader.config({ monaco });

loader.init().then(monacoInstance => { /* ... */ });
```

2) **Based on your electron environment it can be required to have an absolute URL**
The utility function taken from [here](https://github.com/microsoft/monaco-editor-samples/blob/master/electron-amd-nodeIntegration/electron-index.html) can help you to achieve that. Let's imagine you have `monaco-editor` package installed and you want to load monaco from the `node_modules` rather than from CDN: in that case, you can write something like this:

```javascript
function ensureFirstBackSlash(str) {
    return str.length > 0 && str.charAt(0) !== '/'
        ? '/' + str
        : str;
}

function uriFromPath(_path) {
    const pathName = path.resolve(_path).replace(/\\/g, '/');
    return encodeURI('file://' + ensureFirstBackSlash(pathName));
}

loader.config({
  paths: {
    vs: uriFromPath(
      path.join(__dirname, '../node_modules/monaco-editor/min/vs')
    )
  }
});
```

or, just use it as an npm package.

There were several issues about this topic that can be helpful too - [1](https://github.com/suren-atoyan/monaco-react/issues/48) [2](https://github.com/suren-atoyan/monaco-react/issues/12) [3](https://github.com/suren-atoyan/monaco-react/issues/58) [4](https://github.com/suren-atoyan/monaco-react/issues/87)

And if you use `electron` with `monaco` and have faced an issue different than the above-described ones, please let us know to make this section more helpful.

##### For `Next.js` users

The part of the source that should be pre-parsed is optimized for server-side rendering, so, in usual cases, it will work fine, but if you want to have access, for example, to [`monacoInstance`](#config) you should be aware that it wants to access the `document` object, and it requires browser environment. Basically you just need to avoid running that part out of browser environment, there are several ways to do that. One of them is described [here](https://nextjs.org/docs/advanced-features/dynamic-import#with-no-ssr).

And if you use `monaco` with `Next.js` and have faced an issue different than the above-described one, please let us know to make this section more helpful.

## License

[MIT](./LICENSE)
