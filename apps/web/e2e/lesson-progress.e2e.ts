import { test, expect } from '@playwright/test'
import { COURSE_ID, mockApi, signIn, collectPageErrors } from './fixtures'

test('يحفظ المشاهدة الجزئية ولا يحتسب الوقوف أو القفز ولا ينقلها إلى الدرس التالي', async ({ page, context }) => {
  await signIn(context, 'STUDENT')
  const errors = collectPageErrors(page)
  const saved = new Map<string, number>()
  const lessons = ['lesson-one', 'lesson-two'].map((id) => ({
    id, title: id === 'lesson-one' ? 'الدرس الأول' : 'الدرس الثاني', type: 'VIDEO',
    durationSeconds: 100, videoUrl: 'https://video.example/test.mp4', resources: [], quizzes: [],
  }))
  const calls = await mockApi(context, ({ path, body }) => {
    if (path === `/courses/${COURSE_ID}/structure`) return {
      id: COURSE_ID, title: 'معسكر الاختبار', modules: [{ id: 'module', title: 'الوحدة الأولى', lessons }],
    }
    if (path === `/enrollments/${COURSE_ID}/progress`) return {
      progressPercent: 0, lessonProgress: [...saved].map(([lessonId, watchedSeconds]) => ({ lessonId, watchedSeconds, status: 'IN_PROGRESS' })),
    }
    if (path === '/enrollments/progress') {
      const input = body as { lessonId: string; watchedSeconds: number }
      saved.set(input.lessonId, input.watchedSeconds)
      return { progressPercent: 0, completed: false }
    }
    return undefined
  })
  await page.clock.install()
  await page.goto(`/student/courses/${COURSE_ID}/lessons/lesson-one`)
  await expect(page.locator('video')).toBeVisible()
  await expect.poll(() => saved.get('lesson-one')).toBe(0)
  await page.clock.runFor(16_000)
  expect(saved.get('lesson-one')).toBe(0)
  await page.locator('video').evaluate((video: HTMLVideoElement) => {
    const start = performance.now()
    Object.defineProperty(video, 'paused', { configurable: true, get: () => false })
    Object.defineProperty(video, 'currentTime', { configurable: true, get: () => (performance.now() - start) / 1000 })
  })
  await page.clock.runFor(31_000)
  await expect.poll(() => saved.get('lesson-one') ?? 0).toBeGreaterThan(20)
  await page.locator('video').evaluate((video: HTMLVideoElement) => {
    Object.defineProperty(video, 'currentTime', { configurable: true, get: () => 99 })
  })
  await page.clock.runFor(16_000)
  expect(saved.get('lesson-one')).toBeLessThan(40)
  await page.reload()
  await expect(page.locator('video')).toBeVisible()
  await expect(page.locator('.learn-watch-meter')).not.toContainText('٠ من')
  await page.getByRole('button', { name: 'الدرس الثاني', exact: true }).click()
  await expect.poll(() => saved.get('lesson-two')).toBe(0)
  await page.clock.runFor(16_000)
  expect(saved.get('lesson-two')).toBe(0)
  const complete = page.getByRole('button', { name: 'إكمال الدرس', exact: true })
  await expect(complete).toBeDisabled()
  await page.locator('video').evaluate((video: HTMLVideoElement) => {
    const start = performance.now()
    Object.defineProperty(video, 'paused', { configurable: true, get: () => false })
    Object.defineProperty(video, 'currentTime', { configurable: true, get: () => (performance.now() - start) / 1000 })
  })
  await page.clock.runFor(93_000)
  await expect(complete).toBeEnabled()
  await complete.click()
  await expect.poll(() => calls.some((call) => call.path === '/enrollments/progress' && (call.body as { completed: boolean }).completed)).toBe(true)
  expect(calls.filter((call) => call.path === '/enrollments/progress').every((call) => Number.isInteger((call.body as { watchedSeconds: number }).watchedSeconds))).toBe(true)
  expect(errors).toEqual([])
})

test('مشغل Bunny يحتسب أحداث التشغيل الفعلية ويتوقف عند الإيقاف', async ({ page, context }) => {
  await signIn(context, 'STUDENT')
  const errors = collectPageErrors(page)
  let watched = 0
  await mockApi(context, ({ path, body }) => {
    if (path === `/courses/${COURSE_ID}/structure`) return {
      id: COURSE_ID, title: 'معسكر الاختبار', modules: [{ id: 'module', title: 'المقاطع', lessons: [{
        id: 'bunny', title: 'درس مسجل', type: 'VIDEO', durationSeconds: 100,
        bunnyVideoId: 'bunny-fixture', resources: [], quizzes: [],
      }] }],
    }
    if (path === `/enrollments/${COURSE_ID}/progress`) return { progressPercent: 0, lessonProgress: [] }
    if (path === '/storage/video/bunny-fixture/playback') return { url: 'https://iframe.mediadelivery.net/embed/test' }
    if (path === '/enrollments/progress') {
      watched = (body as { watchedSeconds: number }).watchedSeconds
      return { progressPercent: 0, completed: false }
    }
    return undefined
  })
  await context.route('https://iframe.mediadelivery.net/embed/test', (route) => route.fulfill({
    contentType: 'text/html', body: `<button id="play">play</button><button id="pause">pause</button><script>
      const listeners = new Map(); let playing = false; let seconds = 0;
      function emit(event, value) { for (const listener of listeners.get(event) || []) parent.postMessage(JSON.stringify({context:'player.js',event,value,listener}), '*'); }
      addEventListener('message', ({data}) => { try { const d = JSON.parse(data);
        if(d.method === 'addEventListener') { const set = listeners.get(d.value) || new Set(); set.add(d.listener); listeners.set(d.value,set); if(d.value === 'ready') emit('ready',{src:location.href}); }
        if(d.method === 'removeEventListener') listeners.get(d.value)?.delete(d.listener);
      } catch {} });
      document.querySelector('#play').onclick = () => { playing = true; emit('play'); };
      document.querySelector('#pause').onclick = () => { playing = false; emit('pause'); };
      setInterval(() => { if(playing) { seconds++; emit('timeupdate',{seconds,duration:100}); } },1000);
    </script>`,
  }))
  await page.clock.install()
  await page.goto(`/student/courses/${COURSE_ID}/lessons/bunny`)
  const frame = page.frameLocator('iframe.learn-video-frame')
  await expect(frame.getByRole('button', { name: 'play', exact: true })).toBeVisible()
  await page.clock.runFor(16_000)
  expect(watched).toBe(0)
  await frame.getByRole('button', { name: 'play', exact: true }).click()
  await page.clock.runFor(31_000)
  await expect.poll(() => watched).toBeGreaterThan(20)
  await frame.getByRole('button', { name: 'pause', exact: true }).click()
  await page.clock.runFor(16_000)
  const paused = watched
  await page.clock.runFor(16_000)
  expect(watched).toBe(paused)
  expect(errors).toEqual([])
})
