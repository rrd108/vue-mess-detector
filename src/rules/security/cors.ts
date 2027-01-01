import type { Node } from '@babel/types'
import type { SFCDescriptor } from '@vue/compiler-sfc'
import type { FileCheckResult, Offense } from '../../types'
import { babelParse } from '@vue/compiler-sfc'

const results: FileCheckResult[] = []

const resetResults = () => (results.length = 0)

const properties = (node: Node | undefined) => {
  const entries = new Map<string, Node>()
  if (node?.type === 'ObjectExpression') {
    for (const property of node.properties) {
      if (property.type !== 'ObjectProperty') {
        continue
      }
      const { key, value } = property
      if (key.type === 'StringLiteral') {
        entries.set(key.value, value)
      }
      else if (!property.computed && key.type === 'Identifier') {
        entries.set(key.name, value)
      }
    }
  }
  return entries
}

const allowsEveryOrigin = (config: Node) => {
  const options = properties(config)
  for (const rules of [options.get('routeRules'), properties(options.get('nitro')).get('routeRules')]) {
    for (const route of properties(rules).values()) {
      const headers = properties(route).get('headers')
      for (const [name, value] of properties(headers)) {
        if (name.toLowerCase() === 'access-control-allow-origin' && value.type === 'StringLiteral' && value.value === '*') {
          return true
        }
      }
    }
  }
  return false
}

const checkCors = (descriptor: SFCDescriptor | null, filePath: string) => {
  if (!descriptor || !/(?:^|[\\/])nuxt\.config\.[jt]s$/.test(filePath)) {
    return
  }

  let program
  try {
    program = babelParse(descriptor.source, { sourceType: 'module', plugins: ['typescript'] }).program
  }
  catch {
    return
  }

  for (const statement of program.body) {
    if (statement.type !== 'ExportDefaultDeclaration') {
      continue
    }
    const { declaration } = statement
    const config = declaration.type === 'CallExpression' && declaration.callee.type === 'Identifier' && declaration.callee.name === 'defineNuxtConfig'
      ? declaration.arguments[0]
      : declaration
    if (config && allowsEveryOrigin(config)) {
      results.push({
        filePath,
        message: '<bg_warn>Access-Control-Allow-Origin: * allows every origin</bg_warn>',
      })
    }
  }
}

const reportCors = () => {
  const offenses: Offense[] = results.map(result => ({
    file: result.filePath,
    rule: '<text_info>security ~ cors</text_info>',
    description: '👉 <text_warn>Review unrestricted cross-origin access. For non-public responses, allow only trusted origins. Consider Nuxt Security (https://nuxt-security.vercel.app/).</text_warn> See: https://vue-mess-detector.webmania.cc/rules/security/cors.html',
    message: `${result.message} 🚨`,
  }))
  resetResults()
  return offenses
}

export { checkCors, reportCors }
