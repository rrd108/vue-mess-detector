import type { SFCDescriptor } from '@vue/compiler-sfc'
import type { OverrideConfig } from '../../types/Override'
import { describe, expect, it } from 'vitest'
import { getIsNuxt, setIsNuxt } from '../../context'
import { checkRules } from '../../rulesCheck'
import { reportRules } from '../../rulesReport'
import { checkCors, reportCors } from './cors'

const config = (headers: string) => ({
  source: `export default defineNuxtConfig({
    routeRules: {
      '/api/**': { headers: {
        ${headers}
      } },
    },
  })`,
}) as SFCDescriptor

const wildcard = '\'Access-Control-Allow-Origin\': \'*\''

describe('checkCors', () => {
  it.each([
    ['nuxt.config.ts', wildcard],
    ['/project/nuxt.config.js', '"access-control-allow-origin": "*"'],
    ['apps/web/nuxt.config.ts', '\'Access-Control-Allow-ORIGIN\': \'*\''],
  ])('warns once for unrestricted origins in %s and resets the report', (file, headers) => {
    checkCors(config(headers), file)
    const offenses = reportCors()
    expect(offenses).toHaveLength(1)
    expect(offenses[0]).toMatchObject({
      file,
      rule: '<text_info>security ~ cors</text_info>',
      message: expect.stringContaining('<bg_warn>'),
      description: expect.stringContaining('Nuxt Security (https://nuxt-security.vercel.app/)'),
    })
    expect(reportCors()).toEqual([])
  })

  it.each([
    '\'Access-Control-Allow-Origin\': \'https://app.example.com\'',
    '\'Cache-Control\': \'no-store\'',
    `// ${wildcard}`,
    `/* ${wildcard} */`,
    `example: "${wildcard}"`,
    '\'Access-Control-Allow-Origin\': getOrigin()',
  ])('ignores %s', (headers) => {
    checkCors(config(headers), 'nuxt.config.ts')
    expect(reportCors()).toEqual([])
  })

  it('ignores headers outside route rules, unrelated files and missing descriptors', () => {
    checkCors({ source: `export default { headers: { ${wildcard} } }` } as SFCDescriptor, 'nuxt.config.ts')
    checkCors(config(wildcard), 'other.nuxt.config.js')
    checkCors(null, 'nuxt.config.ts')
    expect(reportCors()).toEqual([])
  })

  it('reports a warning only when selected in a Nuxt project', () => {
    const previous = getIsNuxt()
    const file = 'nuxt.config.ts'
    const override = {} as OverrideConfig
    try {
      setIsNuxt(false)
      checkRules(config(wildcard), file, ['cors'], override)
      setIsNuxt(true)
      checkRules(config(wildcard), file, [], override)
      expect(reportCors()).toEqual([])
      checkRules(config(wildcard), file, ['cors'], override)
      const { output } = reportRules('file', 'asc', 'all', override)
      expect(output[file]).toMatchObject([{ level: 'warning' }])
    }
    finally {
      setIsNuxt(previous)
    }
  })
})
