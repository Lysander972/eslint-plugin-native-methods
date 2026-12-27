# @lilysandros/eslint-plugin-native-methods

This ESLint plugin rejects calls that reach a Node native binary binding. It reads the Node core module source available in the running Node version, computes a cached call-closure from functions that touch `internalBinding()` or `process.binding()`, and reports only usages that reach that closure.

```ts
import nativeMethods from '@lilysandros/eslint-plugin-native-methods'

export default [nativeMethods.configs.recommended]
```

Methods implemented entirely in JavaScript remain available when their call graph does not reach a native binding.

## Publishing

The GitHub Actions workflow builds and tests the archive on main. It publishes new versions directly through npm Trusted Publishing. Configure the package on npm for `Lysander972/eslint-plugin-native-methods`, workflow `publish.yml`, with the environment field empty and `npm publish` enabled. Run the workflow on main to resume a release. An existing version skips upload.

For a non-publishing check, run the workflow on main with `check_oidc` enabled. This verifies the identity exchange even if the current version is already public. It skips the upload step.
