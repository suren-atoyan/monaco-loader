## Unreleased (1.8.0)

- monaco-editor: update the default version to 0.58.0 (was 0.55.1). One visible change for those who use the default: since monaco 0.58, Markdown rendered by the editor (hovers, suggestion details, etc.) does not load remote images by default; allow them with the `markdownImages.allowedOrigins` editor option. To stay on another version, set the path explicitly - `loader.config({ paths: { vs: '...' } })`
- loader: a failed initialization is not permanent anymore - the next `.init` call tries again (previously every later call was rejected with the first failure until the page was reloaded). It also works when the loader script was loaded but monaco itself was not: the script is not injected a second time, and the monaco loader is reset before the next request. The limits: a retry reuses the monaco loader of the page, so scripts of the failed attempt that are still on their way can register after the reset (harmless for the same version of monaco; reload the page to switch versions); an AMD loader that was on the page before the library is never reset, so with it a failed load is rejected at once on every later call; and a monaco module URL that answers with status 200 and something that defines nothing still leaves `.init` pending, as in 1.7.0
- loader: `.init` is rejected with an `Error` that names the URL; the original event or error is available as `error.cause` (previously the rejection value was a DOM `Event`)
- loader: fix unhandled promise rejections - a failure handled by the caller, or a canceled call, does not produce a second, unhandled rejection anymore (#68)
- loader: `.config` does not drop the monaco instance when it is called without one, and it does not change the object passed to it (#36, #54)
- loader: a monaco instance provided after another one is already initialized is ignored with a warning, instead of making `.init` and `__getMonacoInstance` disagree. `__getMonacoInstance` never returns an instance `.init` would not resolve with: while monaco is being downloaded it returns `null`, also when an instance is provided in the meantime
- loader: `.init` is rejected with a clear message when another AMD loader owns `define`/`require` on the page, or when the configured path does not answer with the loader script of monaco, e.g. with an HTML page (previously it stayed pending forever)
- loader: `paths.vs` and `script` are fixed when an initialization starts, so a `.config` call made while the loader script is being loaded cannot make it take the loader script from one place and monaco from another anymore; the new `paths.vs` applies to the next attempt. Everything else set before the loader script arrives still applies to the initialization in flight, as before
- loader: a configured language (`'vs/nls': { availableLanguages: { '*': 'de' } }`) works with monaco 0.56.0 - 0.58.0, the default included. Those versions ask their AMD loader for a language file that never reports back, so `.init` never settled; the library now loads `<paths.vs>/nls/lang/<language>.js` itself before the editor, and the editor comes up in English when monaco does not have the language. Other versions are not touched: up to 0.52.2 it works as before; 0.53.0 and 0.54.0 are not reliable (the language depends on the order in which monaco's files arrive); with 0.55.x the editor does not load, because monaco asks for a file under a name that is not in its package - the library does not work around that. Nothing is requested without a configured language. With a language, a self-hosted monaco older than 0.56 whose path does not name its version gets one failed request (404) for that file
- loader: `.init` is rejected when `vs/editor/editor.main` provides something that is not monaco (previously that value was stored and returned as the instance)
- loader: add `script` to the configuration - the `nonce`, `crossOrigin` and `integrity` attributes of the injected loader script tag; `cspNonce` is applied to that tag too (#53, #57)
- loader: `__getMonacoInstance` returns `null` (as its type says) when there is no instance; it could return `undefined` before
- types: import the types from `monaco-editor` instead of `monaco-editor/esm/vs/editor/editor.api`, which monaco does not export since 0.55 - with `moduleResolution: "bundler"` or `"node16"` the `Monaco` type was `any`, or an error without `skipLibCheck` (#63)
- types: export `CancelablePromise`, `LoaderConfig` and `ScriptAttributes`
- types: `config({ monaco })` accepts the editor-only build of monaco too (`monaco-editor/editor/editor.api.js` since monaco 0.56, `monaco-editor/esm/vs/editor/editor.api` before), which since monaco 0.56 is not assignable to the type of the whole module
- package: remove the `state-local` dependency - the package has no dependencies now (#59)
- package: declare `monaco-editor` as an optional peer dependency (it is needed for the types only)
- package: publish only `lib`, the README and the license (the playground and the configuration files are not a part of the package anymore)
- validators: fix a typo in the default error message (#65)
- tests: cover the loader with unit tests; add a compiled check of the type definitions and a check of the packed tarball
- repository: add CI and release workflows (the package is published from GitHub Actions with provenance; the job that may publish runs no code of the project or of its dependencies), `SECURITY.md` and the Dependabot configuration; remove `tea.yaml`, `yarn.lock` and `.npmignore`

## 1.7.0
###### *Nov 21, 2025*

- loader: merged #61 - add backward compatibility for 0.53 and 0.54 versions
- monaco-editor: update to the latest version (0.55.1)

## 1.6.1
###### *Oct 14, 2025*

- eslint: use mjs for eslint config file
- package: remove type field

## 1.6.0
###### *Oct 12, 2025*

- monaco-editor: update to the latest version (0.54.0)
- package: update all dependencies to the latest version
- playground: update all dependencies to the latest version

## 1.5.0
###### *Feb 13, 2025*

- monaco-editor: update to the latest version (0.52.2)
- package: remove monaco-editor from peerDependencies

## 1.4.0
###### *Oct 1, 2023*

- monaco-editor: update to the latest version (0.43.0)

## 1.3.3
###### *Apr 2, 2023*

- monaco-editor: update to the latest version (0.36.1)

## 1.3.2
###### *May 11, 2022*

- utility: resolve monaco instance in case of provided monaco instance and global availability

## 1.3.1
###### *Apr 23, 2022*

- utility: implement isInitialized flag

## 1.3.0
###### *Mar 20, 2022*

- types: add optional monaco type into config params
- utility: implement optional monaco param for config
- test: fix a test case according to the new changes
- playground: create a playground for testing the library
- monaco-editor: update to the latest version (0.33.0)

## 1.2.0
###### *Oct 3, 2021*

- monaco-editor: update to the latest version (0.28.1)
- types: fix CancelablePromise type

## 1.1.1
###### *Jun 21, 2021*

- monaco-editor: update to the latest version (0.25.2)

## 1.1.0
###### *Jun 12, 2021*

- monaco-editor: update to the latest version (0.25.0)

## 1.0.1
###### *Mar 18, 2021*

- monaco-editor: update to the latest version (0.23.0)

## 1.0.0
###### *Jan 15, 2021*

🎉 First stable release

- utility: rename the main utility: monaco -> loader
- helpers: create (+ named export) `__getMonacoInstance` internal helper

## 0.1.3
###### *Jan 8, 2021*

- build: in `cjs` and `es` bundles `state-local` is marked as externam lib
- build: in `cjs` and `es` modules structure is preserved - `output.preserveModules = true`

## 0.1.2
###### *Jan 7, 2021*

- package: add jsdelivr source path

## 0.1.1
###### *Jan 7, 2021*

- lib: rename scripts name (from 'core' to 'loader')

## 0.1.0
###### *Jan 6, 2021*

🎉 First release
