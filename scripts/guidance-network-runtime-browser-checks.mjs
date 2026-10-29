import assert from 'node:assert/strict';

/** Actual local web/API/PostgreSQL only: no mocked CLI responses or fabricated
 * scores. The caller supplies an authenticated admin page on a fresh NETWORKS
 * track. This creates a private draft and preview, then drives its real xterm.
 */
export async function verifyNetworkRuntimeThroughUi(page) {
  const location = new URL(page.url());
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname), 'Network runtime QA must remain loopback-only');
  assert.equal(location.pathname, '/admin/guidance/network-labs');
  const trackId = location.searchParams.get('trackId');
  assert.ok(trackId, 'A fresh local network track is required');

  const responseFor = (suffix) => page.waitForResponse(response =>
    response.request().method() === 'POST'
      && new URL(response.url()).pathname === `/api/network-labs/studio/${suffix}`,
    { timeout: 20_000 },
  );
  const dataFrom = async (response) => {
    assert.ok(response.ok(), `${response.request().method()} ${new URL(response.url()).pathname}: ${response.status()} ${await response.text()}`);
    return (await response.json()).data;
  };

  await page.locator('.network-studio-sidebar').getByRole('combobox', { name: 'مسار إرشاد الشبكات', exact: true }).selectOption(trackId);
  await page.getByRole('combobox', { name: 'نموذج البداية', exact: true }).selectOption('shutdown');
  const createdResponse = responseFor(`tracks/${trackId}/labs`);
  await page.getByRole('button', { name: '+ إنشاء لاب', exact: true }).click();
  const lab = await dataFrom(await createdResponse);
  assert.equal(lab.trackId, trackId);
  assert.ok(lab.id);
  await page.getByLabel('اسم اللاب', { exact: true }).waitFor();

  const testedResponse = responseFor(`labs/${lab.id}/test`);
  await page.getByRole('button', { name: 'اختبار الحل المرجعي', exact: true }).click();
  const reference = await dataFrom(await testedResponse);
  assert.equal(reference.valid, true);
  assert.ok(reference.baseline.score < 100, 'The initial shutdown state must not already pass');
  assert.equal(reference.evaluation.score, 100);
  await page.getByRole('heading', { name: 'الحل المرجعي صالح للنشر ✓', exact: true }).waitFor();

  await page.getByRole('button', { name: 'معاينة الطالب', exact: true }).click();
  const simulator = page.getByRole('region', { name: 'محاكي شبكات إترا', exact: true });
  const startedResponse = responseFor(`labs/${lab.id}/preview`);
  await simulator.getByRole('button', { name: 'ابدأ المختبر ←', exact: true }).click();
  const started = await dataFrom(await startedResponse);
  assert.equal(started.state.devices.sw1.ports['GigabitEthernet0/2'].adminUp, false);
  assert.equal(started.status, 'active');
  const attemptId = started.id;
  const terminal = simulator.getByLabel('Terminal SW1', { exact: true });
  const input = terminal.locator('textarea.xterm-helper-textarea');
  await input.waitFor({ state: 'attached', timeout: 20_000 });
  await simulator.locator('.etra-lab-terminal-loading').waitFor({ state: 'hidden' });

  const outputs = [];
  async function command(line) {
    await terminal.scrollIntoViewIfNeeded();
    await input.focus();
    const received = responseFor(`previews/${attemptId}/commands`);
    await page.keyboard.type(line, { delay: 2 });
    await page.keyboard.press('Enter');
    const response = await received;
    assert.equal(response.request().postDataJSON().command, line);
    assert.equal(response.request().postDataJSON().deviceId, 'sw1');
    const result = await dataFrom(response);
    assert.equal(result.result.ok, true, `${line}: ${result.result.output}`);
    assert.equal(result.attempt.id, attemptId);
    outputs.push({ command: line, output: result.result.output, revision: result.attempt.revision });
    // Wait for React and the actual terminal promise to finish before typing the
    // next command. The device tabs are disabled while the command is pending.
    await page.waitForFunction(() => {
      const buttons = document.querySelectorAll('.network-studio-preview .etra-lab-device-tabs button');
      return buttons.length > 0 && Array.from(buttons).every(button => !button.disabled);
    });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    return result;
  }

  const initial = await command('show interfaces status');
  assert.match(initial.result.output, /GigabitEthernet0\/2\s+disabled/);
  await command('enable');
  await command('configure terminal');
  await command('interface gi0/2');
  const restored = await command('no shutdown');
  assert.equal(restored.attempt.state.devices.sw1.ports['GigabitEthernet0/2'].adminUp, true);
  await command('end');
  await command('write memory');
  const final = await command('show interfaces status');
  assert.match(final.result.output, /GigabitEthernet0\/2\s+connected/);
  const port = simulator.locator('.etra-lab-ports > div').filter({ hasText: 'Gi0/2' });
  assert.equal(await port.locator('i.up').count(), 1, 'The UI must display the restored network port');

  await simulator.getByRole('button', { name: 'تقييم وتسليم الحل ✓', exact: true }).click();
  const submittedResponse = responseFor(`previews/${attemptId}/submit`);
  await simulator.getByRole('alertdialog', { name: 'تأكيد التسليم', exact: true }).getByRole('button', { name: 'تأكيد', exact: true }).click();
  const submitted = await dataFrom(await submittedResponse);
  assert.equal(submitted.status, 'submitted');
  assert.equal(submitted.evaluation.passed, true);
  assert.equal(submitted.evaluation.score, 100);
  assert.ok(submitted.evaluation.checks.every(check => check.passed));
  await simulator.getByRole('heading', { name: 'أنجزت المختبر بنجاح', exact: true }).waitFor();
  assert.equal(await simulator.locator('.etra-lab-score').innerText(), '100%');
  assert.equal(await simulator.getByRole('button', { name: 'تقييم وتسليم الحل ✓', exact: true }).isDisabled(), true);
  return { trackId, labId: lab.id, attemptId, baselineScore: reference.baseline.score, score: submitted.evaluation.score, revision: submitted.revision, commands: outputs };
}
