import assert from 'node:assert/strict';

/** Delay a real local QA upload, preserving the caller's authenticated API proxy.
 * This checks the actual form while the request is pending; it never mocks a
 * successful server response or creates a second submission. */
export async function uploadEvidenceThroughUi(page, { fileName, bytes }) {
  const form = page.getByRole('group', { name: 'تسليمك', exact: true });
  const note = form.locator('#ev-note');
  const originalNote = await note.inputValue();
  const draftNote = 'مسودة اختبار محلي تبقى محفوظة خلال رفع ملف الدليل';
  const secondUrl = 'https://evidence.example.test/retained-draft.pdf';
  await note.fill(draftNote);
  await form.getByRole('button', { name: 'دليل آخر', exact: true }).click();
  await form.locator('#ev-url-1').fill(secondUrl);

  let release;
  const gate = new Promise(resolve => { release = resolve; });
  let observed;
  const requestSeen = new Promise(resolve => { observed = resolve; });
  const pattern = '**/guidance/enrollments/*/evidence-files';
  const handler = async route => {
    if (route.request().method() !== 'POST') return route.fallback();
    observed();
    await gate;
    return route.fallback();
  };
  const submissions = [];
  const trackSubmission = request => {
    if (request.method() === 'POST' && /\/submissions$/.test(new URL(request.url()).pathname)) submissions.push(request.url());
  };
  page.on('request', trackSubmission);
  await page.route(pattern, handler);
  let timeout;
  try {
    await form.locator('#ev-file-0').setInputFiles({ name: fileName, mimeType: 'image/png', buffer: bytes });
    await Promise.race([requestSeen, new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error('Evidence upload did not reach the local QA proxy')), 15_000); })]);
    clearTimeout(timeout);
    await form.getByText('انتظر اكتمال رفع الملف أو إزالته قبل تعديل الأدلة أو التسليم.', { exact: true }).waitFor();
    assert.equal(await form.getByRole('button', { name: 'دليل آخر', exact: true }).isDisabled(), true);
    assert.equal(await note.isDisabled(), true);
    assert.equal(await form.locator('#ev-url-1').isDisabled(), true);
    assert.equal(await form.locator('#ev-type-0').isDisabled(), true);
    for (const button of await form.getByRole('button').all()) assert.equal(await button.isDisabled(), true);
    assert.equal(submissions.length, 0, 'No learning submission may race a pending file upload');
    release();
    await form.getByText(fileName, { exact: true }).waitFor();
    await page.waitForFunction(() => !document.querySelector('#ev-note')?.matches(':disabled'));
    assert.equal(await note.inputValue(), draftNote);
    assert.equal(await form.locator('#ev-url-1').inputValue(), secondUrl);
    // Leave exactly the caller's intended file and note for the real submission.
    await form.getByRole('button', { name: 'إزالة', exact: true }).last().click();
    await note.fill(originalNote);
    assert.equal(await form.locator('#ev-type-0').isDisabled(), false);
    assert.equal(submissions.length, 0);
  } finally {
    clearTimeout(timeout);
    release();
    page.off('request', trackSubmission);
    await page.unroute(pattern, handler);
  }
}
