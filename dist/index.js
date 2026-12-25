import { builtinModules } from 'node:module';
const builtins = new Set(builtinModules);
class NativeImplementationIndex {
    modules = new Map();
    reachesNative(moduleName, methodPath) {
        if (methodPath.length === 0)
            return false;
        if (moduleName.replace(/^node:/, '') === 'fs' && methodPath[0] === 'promises')
            return this.reachesNative('fs/promises', methodPath.slice(1));
        const facts = this.module(moduleName);
        const path = methodPath.join('.');
        const target = facts.exports.get(path) ?? facts.exports.get(methodPath[0]);
        if (target !== undefined && facts.nativeFunctions.has(target))
            return true;
        return false;
    }
    module(moduleName) {
        const normalized = moduleName.replace(/^node:/, '');
        const cached = this.modules.get(normalized);
        if (cached !== undefined)
            return cached;
        const source = this.nativeSource(normalized);
        const facts = source === undefined ?
            { nativeFunctions: new Set(), exports: new Map(), native: false, functions: new Map() } :
            this.analyze(source);
        this.modules.set(normalized, facts);
        return facts;
    }
    nativeSource(moduleName) {
        const nativeName = moduleName === 'fs/promises' ? 'internal/fs/promises' : moduleName;
        if (!builtins.has(nativeName) && nativeName !== 'internal/fs/promises')
            return undefined;
        const nodeProcess = process;
        return nodeProcess.binding('natives')[nativeName];
    }
    analyze(source) {
        const native = /(?:internalBinding|process\.binding)\s*\(/.test(source);
        const bindings = [...source.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:internalBinding|process\.binding)\s*\(/g)].map((match) => match[1]);
        const functions = new Map();
        const functionPattern = /\bfunction\s+([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*\{/g;
        for (const match of source.matchAll(functionPattern)) {
            const name = match[1];
            const start = match.index + match[0].length - 1;
            const body = this.body(source, start);
            const calls = [];
            for (const item of body.matchAll(/\b([A-Za-z_$][\w$]*)(?:\.([A-Za-z_$][\w$]*))?\s*\(/g)) {
                calls.push(item[1]);
                if (item[2] !== undefined)
                    calls.push(item[2]);
            }
            const native = /(?:internalBinding|process\.binding)\s*\(/.test(body) ||
                bindings.some((binding) => new RegExp(`\\b${binding}\\s*(?:\\.|\\[)`).test(body));
            const previous = functions.get(name);
            functions.set(name, {
                calls: previous === undefined ? calls : [...previous.calls, ...calls],
                native: previous?.native === true || native,
            });
        }
        const nativeFunctions = new Set([...functions].filter(([, facts]) => facts.native).map(([name]) => name));
        let changed = true;
        while (changed) {
            changed = false;
            for (const [name, facts] of functions) {
                if (nativeFunctions.has(name))
                    continue;
                if (facts.calls.some((call) => nativeFunctions.has(call))) {
                    nativeFunctions.add(name);
                    changed = true;
                }
            }
        }
        const exports = new Map();
        for (const match of source.matchAll(/\b(?:exports|module\.exports)\.([A-Za-z_$][\w$]*)\s*=\s*([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)?)/g))
            exports.set(match[1], match[2]);
        const objectExport = this.exportObjectBody(source);
        if (objectExport !== undefined) {
            for (const field of objectExport.split(',')) {
                const match = field.trim().match(/^([A-Za-z_$][\w$]*)\s*(?::\s*([A-Za-z_$][\w$]*))?$/);
                if (match !== null)
                    exports.set(match[1], match[2] ?? match[1]);
            }
        }
        return { nativeFunctions, exports, native, functions };
    }
    exportObjectBody(source) {
        const assignment = source.search(/\bmodule\.exports\s*=\s*(?:[A-Za-z_$][\w$]*\s*=\s*)?\{/);
        if (assignment < 0)
            return undefined;
        const opening = source.indexOf('{', assignment);
        let depth = 0;
        let quote;
        for (let index = opening; index < source.length; index += 1) {
            const character = source[index];
            if (quote !== undefined) {
                if (character === quote && source[index - 1] !== '\\')
                    quote = undefined;
                continue;
            }
            if (character === '"' || character === "'" || character === '`') {
                quote = character;
                continue;
            }
            if (character === '{')
                depth += 1;
            if (character === '}') {
                depth -= 1;
                if (depth === 0)
                    return source.slice(opening + 1, index);
            }
        }
        return undefined;
    }
    body(source, opening) {
        let depth = 0;
        let quote;
        for (let index = opening; index < source.length; index += 1) {
            const character = source[index];
            if (quote !== undefined) {
                if (character === quote && source[index - 1] !== '\\')
                    quote = undefined;
                continue;
            }
            if (character === '"' || character === "'" || character === '`') {
                quote = character;
                continue;
            }
            if (character === '{')
                depth += 1;
            if (character === '}') {
                depth -= 1;
                if (depth === 0)
                    return source.slice(opening + 1, index);
            }
        }
        return source.slice(opening + 1);
    }
}
const index = new NativeImplementationIndex();
function staticMember(node) {
    if (node.type === 'Identifier')
        return { root: String(node.name), path: [] };
    if (node.type !== 'MemberExpression' || node.computed === true)
        return undefined;
    const object = node.object;
    const property = node.property;
    if (object === undefined || property === undefined || property.type !== 'Identifier')
        return undefined;
    const parent = staticMember(object);
    return parent === undefined ? undefined : { root: parent.root, path: [...parent.path, String(property.name)] };
}
function isBuiltinModule(value) {
    return typeof value === 'string' && (builtins.has(value) || builtins.has(value.replace(/^node:/, '')));
}
function isImportBinding(node) {
    const parent = node.parent;
    return parent?.type === 'ImportSpecifier' || parent?.type === 'ImportDefaultSpecifier' || parent?.type === 'ImportNamespaceSpecifier';
}
const noNativeMethods = {
    meta: {
        type: 'problem',
        docs: { description: 'Reject methods whose implementation reaches a Node native binary binding.' },
        schema: [{ type: 'object', properties: { allow: { type: 'array', items: { type: 'string' } } }, additionalProperties: false }],
        messages: { nativeMethod: '禁止调用触达本地二进制实现的方法 {{method}}。' },
    },
    create(context) {
        const bindings = new Map();
        const allow = new Set();
        const configured = context.options?.[0];
        if (typeof configured === 'object' && configured !== null && 'allow' in configured) {
            const values = configured.allow;
            if (Array.isArray(values))
                for (const value of values)
                    if (typeof value === 'string')
                        allow.add(value);
        }
        const report = (node, binding) => {
            const method = `${binding.module}.${binding.path.join('.')}`;
            if (!allow.has(method) && index.reachesNative(binding.module, binding.path))
                context.report({ node, message: `禁止调用触达本地二进制实现的方法 ${method}。` });
        };
        return {
            ImportDeclaration(node) {
                const source = node.source;
                const moduleName = source.value;
                if (!isBuiltinModule(moduleName))
                    return;
                const normalized = String(moduleName);
                const specifiers = node.specifiers ?? [];
                for (const specifier of specifiers) {
                    const local = specifier.local;
                    if (specifier.type === 'ImportSpecifier') {
                        const imported = specifier.imported;
                        bindings.set(String(local.name), { module: normalized, path: [String(imported.name)] });
                    }
                    else
                        bindings.set(String(local.name), { module: normalized, path: [] });
                }
            },
            VariableDeclarator(node) {
                const init = node.init;
                const id = node.id;
                if (init?.type !== 'CallExpression' || id?.type !== 'Identifier')
                    return;
                const callee = init.callee;
                const args = init.arguments ?? [];
                const value = args[0]?.value;
                if (callee.type === 'Identifier' && callee.name === 'require' && isBuiltinModule(value))
                    bindings.set(String(id.name), { module: String(value), path: [] });
            },
            MemberExpression(node) {
                const member = staticMember(node);
                if (member === undefined)
                    return;
                const binding = bindings.get(member.root);
                if (binding === undefined || member.path.length === 0)
                    return;
                report(node, { module: binding.module, path: [...binding.path, ...member.path] });
            },
            Identifier(node) {
                const parent = node.parent;
                if (isImportBinding(node) || parent?.type === 'MemberExpression')
                    return;
                const binding = bindings.get(String(node.name));
                if (binding !== undefined && binding.path.length > 0)
                    report(node, binding);
            },
        };
    },
};
const configuredPlugin = {
    rules: { 'no-native-methods': noNativeMethods },
};
const plugin = {
    rules: { 'no-native-methods': noNativeMethods },
    configs: {
        recommended: {
            plugins: { 'native-methods': configuredPlugin },
            rules: { 'native-methods/no-native-methods': 'error' },
        },
    },
};
export { noNativeMethods };
export default plugin;
