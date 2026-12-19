import type { Node, ObjectExpression } from '@babel/types'
import type { SFCScriptBlock } from '@vue/compiler-sfc'
import type { Offense } from '../../types'
import { babelParse } from '@vue/compiler-sfc'

const results: Offense[] = []

const checkOptions = (options: ObjectExpression, source: string, filePath: string) => {
  let previous: { name: string, end: number } | undefined

  for (const property of options.properties) {
    const { loc } = property
    if (property.type === 'SpreadElement' || !loc || loc.start.line === loc.end.line) {
      previous = undefined
      continue
    }

    const { key } = property
    const name = key.type === 'StringLiteral' ? key.value : source.slice(key.start!, key.end!)
    if (previous && !/\n[ \t]*\r?\n/.test(source.slice(previous.end, loc.start.index))) {
      results.push({
        file: filePath,
        rule: '<text_info>vue-recommended ~ empty lines in component options</text_info>',
        description: '👉 <text_warn>Separate consecutive multiline component options with an empty line.</text_warn> See: https://vue-mess-detector.webmania.cc/rules/vue-recommended/empty-lines-in-component-options.html',
        message: `line #${loc.start.line} Add an empty line between <bg_warn>${previous.name}</bg_warn> and <bg_warn>${name}</bg_warn>. 🚨`,
      })
    }
    previous = { name, end: loc.end.index }
  }
}

export const checkEmptyLinesInComponentOptions = (script: Pick<SFCScriptBlock, 'content' | 'lang'> & Partial<Pick<SFCScriptBlock, 'loc'>> | null, filePath: string) => {
  if (!script?.content) {
    return
  }

  const { content, lang } = script
  const isVueFile = filePath.endsWith('.vue')
  let ast
  try {
    ast = babelParse(content, {
      sourceType: 'module',
      // Report lines in the file, not inside the <script> block.
      startLine: script.loc?.start.line ?? 1,
      plugins: lang === 'ts' || filePath.endsWith('.ts') ? ['typescript'] : ['typescript', 'jsx'],
    })
  }
  catch {
    return
  }

  const visit = (node: Node) => {
    // A bare `export default { ... }` is only a component in a .vue file.
    if (isVueFile && node.type === 'ExportDefaultDeclaration' && node.declaration.type === 'ObjectExpression') {
      checkOptions(node.declaration, content, filePath)
    }
    else if ((node.type === 'CallExpression' && node.callee.type === 'Identifier' && node.callee.name === 'defineComponent')
      || (node.type === 'NewExpression' && node.callee.type === 'Identifier' && node.callee.name === 'Vue')) {
      const options = node.arguments[0]
      if (options?.type === 'ObjectExpression') {
        checkOptions(options, content, filePath)
      }
    }

    for (const child of Object.values(node)) {
      if (Array.isArray(child)) {
        child.forEach(item => item?.type && visit(item))
      }
      else if (child?.type) {
        visit(child)
      }
    }
  }

  visit(ast.program)
}

export const reportEmptyLinesInComponentOptions = () => results.splice(0)
