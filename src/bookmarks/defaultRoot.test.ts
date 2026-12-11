import { describe, expect, it } from 'vitest';

import { convertTree } from '../platform/bookmarks/chromeBookmarks';
import { localizeDefaultRoots } from './defaultRoot';

describe('localizeDefaultRoots', () => {
  const tree = [
    {
      children: [
        {
          children: [{ id: 'link', title: 'Link', url: 'https://example.com' }],
          id: 'bar',
          title: 'ブックマーク バー',
        },
      ],
      id: 'root',
      title: '',
    },
  ];

  it.each([
    ['en', 'Bookmarks'],
    ['ja', 'ブックマーク'],
    ['ko', '북마크'],
  ])('shows the unnamed Chrome root in %s', (_locale, rootTitle) => {
    const [root] = localizeDefaultRoots(convertTree(tree), rootTitle);

    expect(root?.title).toBe(rootTitle);
    expect(root?.id).toBe('root');
    expect(root?.route).toEqual([]);
    expect(root?.children?.[0]?.title).toBe('ブックマーク バー');
    expect(root?.children?.[0]?.route).toEqual(['ブックマーク バー']);
  });

  it('relabels a cached root saved with the old Korean title', () => {
    const [root] = localizeDefaultRoots(
      [{ id: 'root', list: [], route: [], title: '북마크' }],
      'Bookmarks',
    );

    expect(root?.title).toBe('Bookmarks');
  });

  it('keeps named folders as Chrome named them', () => {
    const folder = { id: 'work', list: [], route: ['Work'], title: 'Work' };

    expect(localizeDefaultRoots([folder], 'Bookmarks')).toEqual([folder]);
  });
});
