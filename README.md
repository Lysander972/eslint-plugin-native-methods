# @lilysandros/eslint-plugin-native-methods

This ESLint plugin rejects calls that reach a Node native binary binding. It reads the Node core module source available in the running Node version, computes a cached call-closure from functions that touch `internalBinding()` or `process.binding()`, and reports only usages that reach that closure.

```ts
import nativeMethods from '@lilysandros/eslint-plugin-native-methods'

export default [nativeMethods.configs.recommended]
```

Methods implemented entirely in JavaScript remain available when their call graph does not reach a native binding.
