import { parse } from '@vue/compiler-sfc'
import { describe, expect, it } from 'vitest'
import { DEFAULT_OVERRIDE_CONFIG } from '../../helpers/constants'
import { checkRules } from '../../rulesCheck'
import { checkEmptyLinesInComponentOptions, reportEmptyLinesInComponentOptions } from './emptyLinesInComponentOptions'

const data = `data() {
  return { count: 0 }
}`
const computed = `computed: {
  doubled() { return this.count * 2 },
}`
const options = `${data},\n${computed}`
const file = 'Counter.vue'

describe('emptyLinesInComponentOptions', () => {
  it('warns for adjacent multiline options and clears the report', () => {
    checkEmptyLinesInComponentOptions({ content: `export default { ${options} }` }, file)
    expect(reportEmptyLinesInComponentOptions()).toEqual([{
      file,
      rule: '<text_info>vue-recommended ~ empty lines in component options</text_info>',
      description: expect.stringContaining('<text_warn>'),
      message: 'line #4 Add an empty line between <bg_warn>data</bg_warn> and <bg_warn>computed</bg_warn>. 🚨',
    }])
    expect(reportEmptyLinesInComponentOptions()).toEqual([])
  })

  it.each(['\n\n', '\r\n \t\r\n'])('accepts a blank line with %j', (gap) => {
    checkEmptyLinesInComponentOptions({ content: `export default { ${data},${gap}${computed} }` }, file)
    expect(reportEmptyLinesInComponentOptions()).toEqual([])
  })

  it.each([
    ['Counter.js', `const Counter = defineComponent({ ${options} })`],
    ['Counter.js', `new Vue({ ${options} })`.replace(/\n/g, '\r\n')],
    ['Counter.ts', `interface State { count: number }\nexport default defineComponent({ ${options.replace('data()', 'data(): State')} })`],
    [file, `export default { ${data},\n// derived values\n${computed} }`],
  ])('checks options in %s with %s', (filePath, content) => {
    checkEmptyLinesInComponentOptions({ content }, filePath)
    const offenses = reportEmptyLinesInComponentOptions()
    expect(offenses).toHaveLength(1)
    expect(offenses[0].description).toContain('https://vue-mess-detector.webmania.cc/rules/vue-recommended/empty-lines-in-component-options.html')
  })

  it.each(['config.js', 'config.ts'])('ignores a bare export default object in %s', (filePath) => {
    const config = `export default {\n  server: {\n    port: 1,\n  },\n  build: {\n    out: 'x',\n  },\n}`
    checkEmptyLinesInComponentOptions({ content: config }, filePath)
    expect(reportEmptyLinesInComponentOptions()).toEqual([])
  })

  it('reports the line in the .vue file, not inside the script block', () => {
    const { descriptor } = parse(`<template>\n  <div />\n</template>\n\n<script>\nexport default {\n${options}\n}\n</script>\n`)
    checkRules(descriptor, file, ['emptyLinesInComponentOptions'], DEFAULT_OVERRIDE_CONFIG)
    const offenses = reportEmptyLinesInComponentOptions()
    expect(offenses).toHaveLength(1)
    expect(offenses[0].message).toMatch(/^line #10 /)
  })

  it.each([
    `export default { ${data},\nname: 'Counter',\ninheritAttrs: false,\n${computed} }`,
    `export default { ${data},\n...shared,\n${computed} }`,
    `export default { data() { return { ${options} } } }`,
    `const unrelated = { ${options} }`,
    `const state = reactive({ ${options} })`,
    `export default { ${options} `,
  ])('ignores %s', (content) => {
    checkEmptyLinesInComponentOptions({ content }, file)
    expect(reportEmptyLinesInComponentOptions()).toEqual([])
  })

  it('checks only the conventional script when both blocks exist', () => {
    const setup = `<script setup>const state = reactive({ ${options} })</script>`
    for (const source of ['<template><div /></template>', setup]) {
      checkRules(parse(source).descriptor, file, ['emptyLinesInComponentOptions'], DEFAULT_OVERRIDE_CONFIG)
      expect(reportEmptyLinesInComponentOptions()).toEqual([])
    }
    const { descriptor } = parse(`<script>export default { ${options} }</script>${setup}`)
    checkRules(descriptor, file, ['emptyLinesInComponentOptions'], DEFAULT_OVERRIDE_CONFIG)
    expect(reportEmptyLinesInComponentOptions()).toHaveLength(1)
  })
})
