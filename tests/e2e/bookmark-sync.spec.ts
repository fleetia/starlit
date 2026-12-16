import { expect, test } from './extension.fixture';
import { createProfileSeed, LEGACY_GRID_SETTINGS } from './profile';

test('shows a Chrome addition on the same nested page after switching tabs', async ({
  extension,
}) => {
  await extension.seedProfile({
    ...createProfileSeed({ locale: 'en', gridSettings: LEGACY_GRID_SETTINGS }),
    bookmarkRoots: [
      [
        {
          title: 'Projects',
          children: [
            {
              title: 'Design systems',
              children: Array.from({ length: 16 }, (_, index) => ({
                title: 'Reference ' + (index + 1),
                url: 'https://example.test/ref-' + (index + 1),
              })),
            },
          ],
        },
      ],
    ],
  });
  const original = await extension.openNewTab();
  await original
    .getByRole('button', { name: 'Design systems', exact: true })
    .click();
  await original
    .getByRole('button', { name: 'Next page', exact: true })
    .click();
  const last = original.getByRole('button', {
    name: 'Reference 16',
    exact: true,
  });
  await expect(last).toBeVisible();
  const start = await original.evaluate(() => performance.timeOrigin);

  // Do not open a second Starlit page: its initial sync would mask a missed event.
  const other = await extension.context.newPage();
  await other.goto('about:blank');
  await other.bringToFront();
  await extension.serviceWorker.evaluate(async () => {
    const [folder] = await chrome.bookmarks.search({ title: 'Design systems' });
    if (!folder) throw new Error('Missing nested test folder');
    await chrome.bookmarks.create({
      parentId: folder.id,
      title: 'Added elsewhere',
      url: 'https://example.test/new',
    });
  });
  await original.bringToFront();
  await expect(
    original.getByRole('button', { name: 'Added elsewhere', exact: true }),
  ).toBeVisible();
  await expect(last).toBeVisible();
  expect(await original.evaluate(() => performance.timeOrigin)).toBe(start);
});
