import { readFileSync } from 'node:fs'
import { createMarkdownRenderer } from 'vitepress'
import { expect, it } from 'vitest'

it('embeds the first scan MP4 with manual playback at the start of Installation', async () => {
  const guide = readFileSync(new URL('./get-started.md', import.meta.url), 'utf8')
  const markdown = await createMarkdownRenderer(import.meta.dirname)
  const firstBlock = guide.split(/^## .*Installation\s+/m)[1].split('\n\n')[0]
  const video = markdown.render(firstBlock)

  expect(video).toContain('<video ')
  expect(video).toContain('src="/first-scan.mp4"')
  expect(video).toContain('controls')
  expect(video).toContain('preload="metadata"')
  expect(video).not.toContain('autoplay')

  const recording = readFileSync(new URL('./public/first-scan.mp4', import.meta.url))
  expect(recording.toString('ascii', 4, 8)).toBe('ftyp')
})
