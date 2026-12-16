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
              title: 'Archive',
              children: [
                { title: 'Archive link', url: 'https://example.test/archive' },
              ],
            },
            { title: 'Parent link', url: 'https://example.test/parent' },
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
  const folderId = await extension.serviceWorker.evaluate(async () => {
    const [folder] = await chrome.bookmarks.search({ title: 'Design systems' });
    if (!folder) throw new Error('Missing nested test folder');
    await chrome.bookmarks.create({
      parentId: folder.id,
      title: 'Added elsewhere',
      url: 'https://example.test/new',
    });
    return folder.id;
  });
  await original.bringToFront();
  await expect(
    original.getByRole('button', { name: 'Added elsewhere', exact: true }),
  ).toBeVisible();
  await expect(last).toBeVisible();
  const heading = original.locator(
    '[data-starlit-part="bookmark-group-title"]',
  );
  await extension.serviceWorker.evaluate(async (id) => {
    await chrome.bookmarks.update(id, { title: 'Renamed' });
  }, folderId);
  await expect(heading).toHaveText('Renamed');
  await expect(last).toBeVisible();
  await extension.serviceWorker.evaluate(async (id) => {
    const [archive] = await chrome.bookmarks.search({ title: 'Archive' });
    if (!archive) throw new Error('Missing target folder');
    await chrome.bookmarks.move(id, { parentId: archive.id });
  }, folderId);
  await expect(heading).toHaveText('Projects');
  await expect(
    original.getByRole('button', { name: 'Parent link', exact: true }),
  ).toBeVisible();
  await original.getByRole('button', { name: 'Archive', exact: true }).click();
  await original.getByRole('button', { name: 'Renamed', exact: true }).click();
  await expect(heading).toHaveText('Renamed');
  await extension.serviceWorker.evaluate(async (id) => {
    await chrome.bookmarks.removeTree(id);
  }, folderId);
  await expect(heading).toHaveText('Archive');
  await expect(
    original.getByRole('button', { name: 'Archive link', exact: true }),
  ).toBeVisible();
  expect(await original.evaluate(() => performance.timeOrigin)).toBe(start);
});
