import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { test, expect, type BrowserContext } from '@playwright/test'
import { COURSE_ID, mockApi, signIn, collectPageErrors } from './fixtures'

const VIDEO_URL = 'https://video.example/lesson-video.webm'
const VIDEO_BYTES = readFileSync(resolve('apps/web/e2e/fixtures/lesson-video.webm'))

async function serveVideo(context: BrowserContext) {
  // Register after mockApi: the specific media route takes precedence over its
  // external-network guard. A missing fixture must fail, not remove <video>.
  await context.route(VIDEO_URL, (route) => {
    // Native seeking requests byte ranges. Honour them instead of repeatedly
    // serving the entire object with a 200 response.
    const range = /^bytes=(\d+)-(\d*)$/.exec(route.request().headers().range ?? '')
    const start = range ? Number(range[1]) : 0
    const end = range?.[2] ? Math.min(Number(range[2]), VIDEO_BYTES.length - 1) : VIDEO_BYTES.length - 1
    return route.fulfill({
      status: range ? 206 : 200,
      contentType: 'video/webm',
      headers: {
        'Accept-Ranges': 'bytes',
        'Access-Control-Allow-Origin': '*',
        ...(range ? { 'Content-Range': `bytes ${start}-${end}/${VIDEO_BYTES.length}` } : {}),
      },
      body: VIDEO_BYTES.subarray(start, end + 1),
    })
  })
}

function startControlledPlayback(video: HTMLVideoElement) {
  const start = performance.now()
  Object.defineProperty(video, 'paused', { configurable: true, get: () => false })
  Object.defineProperty(video, 'currentTime', { configurable: true, get: () => (performance.now() - start) / 1000 })
  video.dispatchEvent(new Event('playing'))
  const timer = window.setInterval(() => {
    if (video.isConnected) video.dispatchEvent(new Event('timeupdate'))
    else window.clearInterval(timer)
  }, 1000)
}

test('يحفظ المشاهدة الجزئية ولا يحتسب الوقوف أو القفز ولا ينقلها إلى الدرس التالي', async ({ page, context }) => {
  await signIn(context, 'STUDENT')
  const errors = collectPageErrors(page)
  const saved = new Map<string, number>()
  const lessons = ['lesson-one', 'lesson-two'].map((id) => ({
    id, title: id === 'lesson-one' ? 'الدرس الأول' : 'الدرس الثاني', type: 'VIDEO',
    durationSeconds: 100, videoUrl: VIDEO_URL, resources: [], quizzes: [],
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
  await serveVideo(context)
  await page.clock.install()
  await page.goto(`/student/courses/${COURSE_ID}/lessons/lesson-one`)
  await expect(page.locator('video')).toBeVisible()
  await expect.poll(() => page.locator('video').evaluate((video: HTMLVideoElement) => video.readyState)).toBeGreaterThanOrEqual(2)
  await expect.poll(() => saved.get('lesson-one')).toBe(0)
  await page.clock.runFor(16_000)
  expect(saved.get('lesson-one')).toBe(0)
  await page.locator('video').evaluate(startControlledPlayback)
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
  await page.locator('video').evaluate(startControlledPlayback)
  await page.clock.runFor(93_000)
  await expect(complete).toBeEnabled()
  await complete.click()
  await expect.poll(() => calls.some((call) => call.path === '/enrollments/progress' && (call.body as { completed: boolean }).completed)).toBe(true)
  expect(calls.filter((call) => call.path === '/enrollments/progress').every((call) => Number.isInteger((call.body as { watchedSeconds: number }).watchedSeconds))).toBe(true)
  expect(errors).toEqual([])
})

test('يشغل الملف الحقيقي ويوقفه ويقدم موضعه ويعرض فشل الملف بوضوح', async ({ page, context }) => {
  await signIn(context, 'STUDENT')
  const errors = collectPageErrors(page)
  await mockApi(context, ({ path }) => {
    if (path === `/courses/${COURSE_ID}/structure`) return {
      id: COURSE_ID, title: 'معسكر الاختبار', modules: [{ id: 'module', title: 'المقاطع', lessons: [
        { id: 'playable', title: 'فيديو قابل للتشغيل', type: 'VIDEO', durationSeconds: 12, videoUrl: VIDEO_URL, resources: [], quizzes: [] },
        { id: 'broken', title: 'فيديو متعذر', type: 'VIDEO', durationSeconds: 12, videoUrl: 'https://video.example/broken.webm', resources: [], quizzes: [] },
      ] }],
    }
    if (path === `/enrollments/${COURSE_ID}/progress`) return { progressPercent: 0, lessonProgress: [] }
    if (path === '/enrollments/progress') return { progressPercent: 0, completed: false }
    return undefined
  })
  await serveVideo(context)
  await context.route('https://video.example/broken.webm', (route) => route.fulfill({ status: 404 }))
  await page.goto(`/student/courses/${COURSE_ID}/lessons/playable`)
  const video = page.locator('video')
  await expect.poll(() => video.evaluate((element: HTMLVideoElement) => element.readyState)).toBeGreaterThanOrEqual(2)
  // Exercise the browser decoder and native media commands, without replacing
  // paused/currentTime as the separate deterministic accounting test does.
  await video.evaluate(async (element: HTMLVideoElement) => {
    element.muted = true
    await element.play()
  })
  await expect.poll(() => video.evaluate((element: HTMLVideoElement) => element.currentTime)).toBeGreaterThan(0.2)
  await video.evaluate((element: HTMLVideoElement) => element.pause())
  await expect(video).toHaveJSProperty('paused', true)
  await video.evaluate((element: HTMLVideoElement) => { element.currentTime = 6 })
  await expect.poll(() => video.evaluate((element: HTMLVideoElement) => !element.seeking && element.currentTime >= 6)).toBe(true)
  await video.evaluate(async (element: HTMLVideoElement) => element.play())
  await expect.poll(() => video.evaluate((element: HTMLVideoElement) => element.currentTime)).toBeGreaterThan(6.2)
  await page.getByRole('button', { name: 'فيديو متعذر', exact: true }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'تعذّر تشغيل فيديو هذا الدرس' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'إكمال الدرس', exact: true })).toBeDisabled()
  expect(errors).toEqual([])
})

test('مشغّل إترا يحفظ آخر ثانية عند انتهاء الفيديو ويفتح إكمال الدرس', async ({ page, context }) => {
  await signIn(context, 'STUDENT')
  const lessonId = 'etra-video'
  let watched = 10
  const calls = await mockApi(context, ({ path, body }) => {
    if (path === `/courses/${COURSE_ID}/structure`) return {
      id: COURSE_ID, title: 'معسكر الاختبار', modules: [{ id: 'module', title: 'المقاطع', lessons: [{
        id: lessonId, title: 'تسجيل الدرس', type: 'VIDEO', durationSeconds: 12,
        videoUploadId: 'upload', resources: [], quizzes: [],
      }] }],
    }
    if (path === `/enrollments/${COURSE_ID}/progress`) return {
      progressPercent: 0, lessonProgress: [{ lessonId, watchedSeconds: watched, status: 'IN_PROGRESS' }],
    }
    if (path === '/lesson-videos/playback-session') return {
      format: 'mp4', src: VIDEO_URL, poster: null, durationSeconds: 12, width: null, height: null,
      renditions: [], subtitles: [], expiresAt: new Date(Date.now() + 3600_000).toISOString(),
    }
    if (path === '/enrollments/progress') {
      const input = body as { watchedSeconds: number; completed: boolean }
      watched = Math.max(watched, input.watchedSeconds)
      return { progressPercent: input.completed ? 100 : 0, completed: input.completed }
    }
    return undefined
  })
  await serveVideo(context)
  await page.goto(`/student/courses/${COURSE_ID}/lessons/${lessonId}`)
  const play = page.getByRole('button', { name: 'تشغيل الدرس', exact: true })
  const complete = page.getByRole('button', { name: 'إكمال الدرس', exact: true })
  const video = page.locator('video')
  await expect(play).toBeVisible()
  await expect(page.locator('.learn-watch-meter')).toContainText('0:01')
  await expect.poll(() => video.evaluate((element: HTMLVideoElement) => element.readyState)).toBeGreaterThanOrEqual(2)
  await video.evaluate((element: HTMLVideoElement) => {
    element.muted = true
    element.currentTime = 10.75
  })
  await expect.poll(() => video.evaluate((element: HTMLVideoElement) => !element.seeking)).toBe(true)
  await expect(complete).toBeDisabled()
  await play.click()
  await expect(video).toHaveJSProperty('ended', true)
  await expect.poll(() => watched).toBe(11)
  await expect(complete).toBeEnabled()
  await complete.click()
  await expect.poll(() => calls.some((call) => call.path === '/enrollments/progress' && (call.body as { completed: boolean }).completed)).toBe(true)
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
