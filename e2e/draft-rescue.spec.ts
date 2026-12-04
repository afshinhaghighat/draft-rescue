import { expect, test, type Locator, type Page } from '@playwright/test';

const card = (page: Page, id: string) => page.getByTestId(`card-${id}`);

async function waitSaved(c: Locator, revision = 1) {
  await expect(c.getByTestId('save-state')).toHaveAttribute('data-revision', String(revision));
  await expect(c.getByTestId('save-state')).toContainText('Saved');
}

test.describe('refresh-proof', () => {
  test('restores an unfinished form after a reload', async ({ page }) => {
    await page.goto('./');
    const c = card(page, 'recovery');
    await c.locator('input[name=subject]').fill('Printer on fire');
    await c.locator('textarea[name=message]').fill('Please send help');
    await waitSaved(c);

    // Simulated refresh inside the demo window...
    await page.getByTestId('frame-recovery').getByTestId('reload').click();
    await expect(c.getByTestId('recover-banner')).toBeVisible();
    await expect(c.locator('input[name=subject]')).toHaveValue('');

    // ...and a real page reload.
    await page.reload();
    await expect(card(page, 'recovery').getByTestId('recover-banner')).toBeVisible();
    await card(page, 'recovery').getByTestId('restore').click();
    await expect(card(page, 'recovery').locator('input[name=subject]')).toHaveValue('Printer on fire');
    await expect(card(page, 'recovery').locator('textarea[name=message]')).toHaveValue('Please send help');
  });

  test('discarding starts fresh and removes the draft', async ({ page }) => {
    await page.goto('./');
    const c = card(page, 'recovery');
    await c.locator('input[name=subject]').fill('Throwaway');
    await waitSaved(c);
    await page.reload();
    await card(page, 'recovery').getByTestId('discard').click();
    await expect(card(page, 'recovery').getByTestId('recover-banner')).toHaveCount(0);
    await page.reload();
    await expect(card(page, 'recovery').getByTestId('save-state')).toContainText('No draft yet');
  });
});

test.describe('multi-tab', () => {
  test('conflicting tabs get explicit choices and nothing is overwritten silently', async ({ page }) => {
    await page.goto('./');
    const a = card(page, 'tab-a');
    const b = card(page, 'tab-b');

    await a.locator('input[name=role]').fill('Written in tab A');
    await waitSaved(a);
    await expect(b.getByTestId('remote-banner')).toBeVisible();

    // Tab B types anyway: it must ask instead of overwriting tab A's draft.
    await b.locator('input[name=role]').fill('Written in tab B');
    const conflict = b.getByTestId('conflict-banner');
    await expect(conflict).toBeVisible();
    await expect(conflict.getByTestId('mine-version')).toContainText('Written in tab B');
    await expect(conflict.getByTestId('theirs-version')).toContainText('Written in tab A');
    await expect(b.getByTestId('submit')).toBeDisabled();

    await conflict.getByTestId('keep-mine').click();
    await waitSaved(b, 2);

    const remote = a.getByTestId('remote-banner');
    await expect(remote).toBeVisible();
    await remote.getByTestId('use-theirs').click();
    await expect(a.locator('input[name=role]')).toHaveValue('Written in tab B');
  });

  test('works across real browser tabs', async ({ context }) => {
    const one = await context.newPage();
    const two = await context.newPage();
    await one.goto('./#tabs');
    await two.goto('./#tabs');
    await card(one, 'tab-a').locator('input[name=role]').fill('From the first tab');
    await waitSaved(card(one, 'tab-a'));
    const remote = card(two, 'tab-a').getByTestId('remote-banner');
    await expect(remote).toBeVisible();
    await remote.getByTestId('use-theirs').click();
    await expect(card(two, 'tab-a').locator('input[name=role]')).toHaveValue('From the first tab');
  });
});

test('submitting one form clears its draft while the other form stays intact', async ({ page }) => {
  await page.goto('./');
  const ticket = card(page, 'submit-ticket');
  const shipping = card(page, 'submit-shipping');
  await ticket.locator('input[name=subject]').fill('Submit me');
  await shipping.locator('input[name=fullName]').fill('Ada Lovelace');
  await waitSaved(ticket);
  await waitSaved(shipping);
  const inspector = page.getByTestId('inspector-dr-demo-submit');
  await expect(inspector.getByTestId('record')).toHaveCount(2);

  await ticket.getByTestId('submit').click();
  await expect(ticket.getByTestId('submitted')).toContainText('revision 1 was cleared');
  await expect(inspector.getByTestId('record')).toHaveCount(1);
  await expect(inspector.getByTestId('record')).toHaveAttribute('data-form', 'shipping-address');

  await page.reload();
  await expect(card(page, 'submit-shipping').getByTestId('recover-banner')).toBeVisible();
  await expect(card(page, 'submit-ticket').getByTestId('recover-banner')).toHaveCount(0);
  await card(page, 'submit-shipping').getByTestId('restore').click();
  await expect(card(page, 'submit-shipping').locator('input[name=fullName]')).toHaveValue('Ada Lovelace');
});

test('migrates an old draft and reports one it cannot read', async ({ page }) => {
  await page.goto('./');
  const c = () => card(page, 'schema');
  await c().locator('input[name=subject]').fill('Loving it');
  await c().locator('textarea[name=body]').fill('Written on release 1');
  await waitSaved(c());

  await page.getByTestId('release-v2').click();
  await expect(c().getByTestId('recover-banner')).toBeVisible();
  await c().getByTestId('restore').click();
  await expect(c().locator('textarea[name=message]')).toHaveValue('Written on release 1');
  await expect(c().locator('select[name=mood]')).toHaveValue('🙂 Happy');

  await page.getByTestId('release-v3').click();
  await expect(c().getByTestId('notice')).toHaveAttribute('data-kind', 'schema-mismatch');
  await expect(c().getByTestId('notice')).toContainText('Written on release 1');
});

test('handles blocked storage and failed writes with notices', async ({ page }) => {
  await page.goto('./');
  const c = () => card(page, 'failures');

  await page.getByTestId('toggle-blocked').click();
  await expect(c().getByTestId('notice')).toHaveAttribute('data-kind', 'storage-unavailable');
  await expect(c().getByTestId('save-state')).toContainText('Memory only');
  await page.getByTestId('toggle-blocked').click();
  await expect(c().getByTestId('notice')).toHaveCount(0);

  await page.getByTestId('toggle-disk').click();
  await c().locator('input[name=fullName]').fill('Grace Hopper');
  await expect(c().getByTestId('notice')).toHaveAttribute('data-kind', 'write-failed');
  await expect(c().getByTestId('save-state')).toContainText('Unsaved');

  await page.getByTestId('toggle-disk').click();
  await c().locator('input[name=city]').fill('Arlington');
  await waitSaved(c());
  await expect(c().getByTestId('notice')).toHaveCount(0);
});

test('drafts are scoped per profile', async ({ page }) => {
  await page.goto('./');
  const c = () => card(page, 'profiles');
  await c().locator('input[name=role]').fill('Alice only');
  await waitSaved(c());
  await page.getByTestId('profile-bob').click();
  await expect(c().getByTestId('save-state')).toContainText('No draft yet');
  await page.getByTestId('profile-alice').click();
  await expect(c().getByTestId('recover-banner')).toBeVisible();
  await expect(page.getByTestId('inspector-dr-demo-profiles').getByTestId('record')).toHaveAttribute('data-profile', 'alice');
});
