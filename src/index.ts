import { builtinModules } from 'node:module'

type AstNode = {
  readonly type: string
  readonly [key: string]: unknown
}

type RuleContext = {
  readonly options?: readonly unknown[]
  report(descriptor: { readonly node: AstNode; readonly message: string }): void
}

type Binding = {
  readonly module: string
  readonly path: readonly string[]
}

type FunctionFacts = {
  readonly calls: readonly string[]
  readonly native: boolean
}

type ModuleFacts = {
  readonly nativeFunctions: ReadonlySet<string>
  readonly exports: ReadonlyMap<string, string>
  readonly native: boolean
  readonly functions: ReadonlyMap<string, FunctionFacts>
}

const builtins = new Set(builtinModules)

class NativeImplementationIndex {
  private readonly modules: Map<string, ModuleFacts> = new Map()

  public reachesNative(moduleName: string, methodPath: readonly string[]): boolean {
    if (methodPath.length === 0) return false
    if (moduleName.replace(/^node:/, '') === 'fs' && methodPath[0] === 'promises')
      return this.reachesNative('fs/promises', methodPath.slice(1))
    const facts: ModuleFacts = this.module(moduleName)
    const path: string = methodPath.join('.')
    const target: string | undefined = facts.exports.get(path) ?? facts.exports.get(methodPath[0]!)
    if (target !== undefined && facts.nativeFunctions.has(target)) return true
    return false
  }

  private module(moduleName: string): ModuleFacts {
    const normalized: string = moduleName.replace(/^node:/, '')
    const cached: ModuleFacts | undefined = this.modules.get(normalized)
    if (cached !== undefined) return cached
    const source: string | undefined = this.nativeSource(normalized)
    const facts: ModuleFacts = source === undefined ?
      { nativeFunctions: new Set(), exports: new Map(), native: false, functions: new Map() } :
      this.analyze(source)
    this.modules.set(normalized, facts)
    return facts
  }

  private nativeSource(moduleName: string): string | undefined {
    const nativeName: string = moduleName === 'fs/promises' ? 'internal/fs/promises' : moduleName
    if (!builtins.has(nativeName) && nativeName !== 'internal/fs/promises') return undefined
    const nodeProcess: { binding(name: string): Record<string, string> } = process as unknown as {
      binding(name: string): Record<string, string>
    }
    return nodeProcess.binding('natives')[nativeName]
  }

  private analyze(source: string): ModuleFacts {
    const native: boolean = /(?:internalBinding|process\.binding)\s*\(/.test(source)
    const bindings: string[] = [...source.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:internalBinding|process\.binding)\s*\(/g)].map(
      (match: RegExpMatchArray): string => match[1]!,
    )
    const functions: Map<string, FunctionFacts> = new Map()
    const functionPattern: RegExp = /\bfunction\s+([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*\{/g
    for (const match of source.matchAll(functionPattern)) {
      const name: string = match[1]!
      const start: number = match.index! + match[0].length - 1
      const body: string = this.body(source, start)
      const calls: string[] = []
      for (const item of body.matchAll(/\b([A-Za-z_$][\w$]*)(?:\.([A-Za-z_$][\w$]*))?\s*\(/g)) {
        calls.push(item[1]!)
        if (item[2] !== undefined) calls.push(item[2])
      }
      const native: boolean =
        /(?:internalBinding|process\.binding)\s*\(/.test(body) ||
        bindings.some((binding: string): boolean => new RegExp(`\\b${binding}\\s*(?:\\.|\\[)`).test(body))
      const previous: FunctionFacts | undefined = functions.get(name)
      functions.set(name, {
        calls: previous === undefined ? calls : [...previous.calls, ...calls],
        native: previous?.native === true || native,
      })
    }
    const nativeFunctions: Set<string> = new Set(
      [...functions].filter(([, facts]: [string, FunctionFacts]): boolean => facts.native).map(([name]: [string, FunctionFacts]): string => name),
    )
    let changed: boolean = true
    while (changed) {
      changed = false
      for (const [name, facts] of functions) {
        if (nativeFunctions.has(name)) continue
        if (facts.calls.some((call: string): boolean => nativeFunctions.has(call))) {
          nativeFunctions.add(name)
          changed = true
        }
      }
    }
    const exports: Map<string, string> = new Map()
    for (const match of source.matchAll(/\b(?:exports|module\.exports)\.([A-Za-z_$][\w$]*)\s*=\s*([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)?)/g))
      exports.set(match[1]!, match[2]!)
    const objectExport: string | undefined = this.exportObjectBody(source)
    if (objectExport !== undefined) {
      for (const field of objectExport.split(',')) {
        const match: RegExpMatchArray | null = field.trim().match(/^([A-Za-z_$][\w$]*)\s*(?::\s*([A-Za-z_$][\w$]*))?$/)
        if (match !== null) exports.set(match[1]!, match[2] ?? match[1]!)
      }
    }
    return { nativeFunctions, exports, native, functions }
  }

  private exportObjectBody(source: string): string | undefined {
    const assignment: number = source.search(/\bmodule\.exports\s*=\s*(?:[A-Za-z_$][\w$]*\s*=\s*)?\{/)
    if (assignment < 0) return undefined
    const opening: number = source.indexOf('{', assignment)
    let depth: number = 0
    let quote: string | undefined
    for (let index: number = opening; index < source.length; index += 1) {
      const character: string = source[index]!
      if (quote !== undefined) {
        if (character === quote && source[index - 1] !== '\\') quote = undefined
        continue
      }
      if (character === '"' || character === "'" || character === '`') {
        quote = character
        continue
      }
      if (character === '{') depth += 1
      if (character === '}') {
        depth -= 1
        if (depth === 0) return source.slice(opening + 1, index)
      }
    }
    return undefined
  }

  private body(source: string, opening: number): string {
    let depth: number = 0
    let quote: string | undefined
    for (let index: number = opening; index < source.length; index += 1) {
      const character: string = source[index]!
      if (quote !== undefined) {
        if (character === quote && source[index - 1] !== '\\') quote = undefined
        continue
      }
      if (character === '"' || character === "'" || character === '`') {
        quote = character
        continue
      }
      if (character === '{') depth += 1
      if (character === '}') {
        depth -= 1
        if (depth === 0) return source.slice(opening + 1, index)
      }
    }
    return source.slice(opening + 1)
  }
}

const index: NativeImplementationIndex = new NativeImplementationIndex()

function staticMember(node: AstNode): { readonly root: string; readonly path: readonly string[] } | undefined {
  if (node.type === 'Identifier') return { root: String(node.name), path: [] }
  if (node.type !== 'MemberExpression' || node.computed === true) return undefined
  const object: AstNode | undefined = node.object as AstNode | undefined
  const property: AstNode | undefined = node.property as AstNode | undefined
  if (object === undefined || property === undefined || property.type !== 'Identifier') return undefined
  const parent: { readonly root: string; readonly path: readonly string[] } | undefined = staticMember(object)
  return parent === undefined ? undefined : { root: parent.root, path: [...parent.path, String(property.name)] }
}

function isBuiltinModule(value: unknown): value is string {
  return typeof value === 'string' && (builtins.has(value) || builtins.has(value.replace(/^node:/, '')))
}

function isImportBinding(node: AstNode): boolean {
  const parent: AstNode | undefined = node.parent as AstNode | undefined
  return parent?.type === 'ImportSpecifier' || parent?.type === 'ImportDefaultSpecifier' || parent?.type === 'ImportNamespaceSpecifier'
}

const noNativeMethods = {
  meta: {
    type: 'problem',
    docs: { description: 'Reject methods whose implementation reaches a Node native binary binding.' },
    schema: [{ type: 'object', properties: { allow: { type: 'array', items: { type: 'string' } } }, additionalProperties: false }],
    messages: { nativeMethod: '禁止调用触达本地二进制实现的方法 {{method}}。' },
  },
  create(context: RuleContext) {
    const bindings: Map<string, Binding> = new Map()
    const allow: Set<string> = new Set()
    const configured: unknown = context.options?.[0]
    if (typeof configured === 'object' && configured !== null && 'allow' in configured) {
      const values: unknown = (configured as { readonly allow?: unknown }).allow
      if (Array.isArray(values))
        for (const value of values) if (typeof value === 'string') allow.add(value)
    }
    const report = (node: AstNode, binding: Binding): void => {
      const method: string = `${binding.module}.${binding.path.join('.')}`
      if (!allow.has(method) && index.reachesNative(binding.module, binding.path))
        context.report({ node, message: `禁止调用触达本地二进制实现的方法 ${method}。` })
    }
    return {
      ImportDeclaration(node: AstNode): void {
        const source: AstNode = node.source as AstNode
        const moduleName: unknown = source.value
        if (!isBuiltinModule(moduleName)) return
        const normalized: string = String(moduleName)
        const specifiers: readonly AstNode[] = (node.specifiers as readonly AstNode[] | undefined) ?? []
        for (const specifier of specifiers) {
          const local: AstNode = specifier.local as AstNode
          if (specifier.type === 'ImportSpecifier') {
            const imported: AstNode = specifier.imported as AstNode
            bindings.set(String(local.name), { module: normalized, path: [String(imported.name)] })
          } else bindings.set(String(local.name), { module: normalized, path: [] })
        }
      },
      VariableDeclarator(node: AstNode): void {
        const init: AstNode | undefined = node.init as AstNode | undefined
        const id: AstNode | undefined = node.id as AstNode | undefined
        if (init?.type !== 'CallExpression' || id?.type !== 'Identifier') return
        const callee: AstNode = init.callee as AstNode
        const args: readonly AstNode[] = (init.arguments as readonly AstNode[] | undefined) ?? []
        const value: unknown = args[0]?.value
        if (callee.type === 'Identifier' && callee.name === 'require' && isBuiltinModule(value))
          bindings.set(String(id.name), { module: String(value), path: [] })
      },
      MemberExpression(node: AstNode): void {
        const member: { readonly root: string; readonly path: readonly string[] } | undefined = staticMember(node)
        if (member === undefined) return
        const binding: Binding | undefined = bindings.get(member.root)
        if (binding === undefined || member.path.length === 0) return
        report(node, { module: binding.module, path: [...binding.path, ...member.path] })
      },
      Identifier(node: AstNode): void {
        const parent: AstNode | undefined = node.parent as AstNode | undefined
        if (isImportBinding(node) || parent?.type === 'MemberExpression') return
        const binding: Binding | undefined = bindings.get(String(node.name))
        if (binding !== undefined && binding.path.length > 0) report(node, binding)
      },
    }
  },
}

const configuredPlugin = {
  rules: { 'no-native-methods': noNativeMethods },
}

const plugin = {
  rules: { 'no-native-methods': noNativeMethods },
  configs: {
    recommended: {
      plugins: { 'native-methods': configuredPlugin },
      rules: { 'native-methods/no-native-methods': 'error' },
    },
  },
}

export { noNativeMethods }
export default plugin
