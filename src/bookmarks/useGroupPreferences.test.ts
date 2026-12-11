import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getBookmarkIdKey, getBookmarkRouteKey } from './bookmarkRoute';
import { useGroupPreferences } from './useGroupPreferences';
import type { Bookmark, GroupPreference } from './types';

type PreferenceUpdate =
  | GroupPreference[]
  | ((previous: GroupPreference[]) => GroupPreference[]);

const storageState = vi.hoisted(() => ({
  area: undefined as 'local' | 'sync' | undefined,
  preferences: [] as GroupPreference[],
  setPreferences: vi.fn<(next: PreferenceUpdate) => Promise<void>>(),
}));

vi.mock('../hooks/useStorageState', () => ({
  useStorageState: (
    _key: string,
    _fallback: GroupPreference[],
    _decode: (value: unknown, fallback: GroupPreference[]) => GroupPreference[],
    area?: 'local' | 'sync',
  ) => {
    storageState.area = area;
    return {
      isLoaded: true,
      setValue: storageState.setPreferences,
      value: storageState.preferences,
    };
  },
}));

function makeBookmarks(...titles: string[]): Bookmark[] {
  return titles.map((title) => ({
    list: [{ id: `${title}-item`, title: 'item', url: 'https://example.com' }],
    title,
  }));
}

beforeEach((): void => {
  storageState.area = undefined;
  storageState.preferences = [];
  storageState.setPreferences.mockImplementation(
    async (next): Promise<void> => {
      storageState.preferences =
        typeof next === 'function' ? next(storageState.preferences) : next;
    },
  );
});

describe('useGroupPreferences', () => {
  it('reconciles saved visibility and route-based keys with current groups', () => {
    storageState.preferences = [
      { key: 'A', visible: false },
      { key: 'stale', visible: true },
    ];
    const bookmarks: Bookmark[] = [
      ...makeBookmarks('A', 'B'),
      { list: [], route: ['root', 'nested'], title: 'Nested' },
    ];

    const { result } = renderHook(() => useGroupPreferences(bookmarks));

    expect(result.current.groupPreferences).toEqual([
      { key: 'A', visible: false },
      { key: 'B', visible: true },
      { key: 'root/nested', visible: true },
    ]);
    expect(
      result.current.orderedBookmarks.map((bookmark) => bookmark.title),
    ).toEqual(['B', 'Nested']);
    expect(result.current.isLoaded).toBe(true);
    expect(storageState.area).toBe('local');
  });

  it('persists a visibility toggle against the reconciled groups', async () => {
    const { result } = renderHook(() =>
      useGroupPreferences(makeBookmarks('A', 'B')),
    );

    await act(async (): Promise<void> => {
      await result.current.toggleVisibility('A');
    });

    expect(storageState.preferences).toEqual([
      { key: 'A', visible: false },
      { key: 'B', visible: true },
    ]);
  });

  it('keeps slash-bearing group titles distinct from nested routes', () => {
    const titleWithSlash: Bookmark = {
      list: [],
      route: ['root/child'],
      title: 'root/child',
    };
    const nestedRoute: Bookmark = {
      list: [],
      route: ['root', 'child'],
      title: 'child',
    };
    storageState.preferences = [
      { key: getBookmarkRouteKey(['root/child']), visible: false },
      { key: 'root/child', visible: true },
    ];

    const { result } = renderHook(() =>
      useGroupPreferences([titleWithSlash, nestedRoute]),
    );

    expect(result.current.groupPreferences).toEqual([
      {
        key: getBookmarkRouteKey(['root/child']),
        visible: false,
      },
      { key: 'root/child', visible: true },
    ]);
    expect(result.current.groupPreferences[0]?.key).not.toBe(
      result.current.groupPreferences[1]?.key,
    );
  });

  it('reads a legacy slash-bearing group key when no encoded key exists', () => {
    storageState.preferences = [{ key: 'root/child', visible: false }];

    const { result } = renderHook(() =>
      useGroupPreferences([
        {
          list: [],
          route: ['root/child'],
          title: 'root/child',
        },
      ]),
    );

    expect(result.current.groupPreferences).toEqual([
      {
        key: getBookmarkRouteKey(['root/child']),
        visible: false,
      },
    ]);
  });

  it('does not read a normal group key as a slash-route legacy key', () => {
    storageState.preferences = [{ key: 'root/child', visible: false }];

    const slashGroup: Bookmark = {
      list: [],
      route: ['root/child'],
      title: 'root/child',
    };
    const nestedGroup: Bookmark = {
      list: [],
      route: ['root', 'child'],
      title: 'child',
    };

    const { result } = renderHook(() =>
      useGroupPreferences([slashGroup], [slashGroup, nestedGroup]),
    );

    expect(result.current.groupPreferences).toEqual([
      {
        key: getBookmarkRouteKey(['root/child']),
        visible: true,
      },
    ]);
  });

  it('keeps duplicate title groups independently visible by bookmark id', () => {
    const duplicateGroups: Bookmark[] = [
      {
        id: 'first',
        list: [],
        route: ['Root', 'Same'],
        title: 'Same',
      },
      {
        id: 'second',
        list: [],
        route: ['Root', 'Same'],
        title: 'Same',
      },
    ];
    storageState.preferences = [
      { key: getBookmarkIdKey('first'), visible: false },
      { key: getBookmarkIdKey('second'), visible: true },
    ];

    const { result } = renderHook(() => useGroupPreferences(duplicateGroups));

    expect(result.current.groupPreferences).toEqual(storageState.preferences);
    expect(result.current.orderedBookmarks.map(({ id }) => id)).toEqual([
      'second',
    ]);
  });

  describe('groups promoted from the unnamed Chrome root', () => {
    const bar: Bookmark = {
      id: '1',
      list: [{ id: 'bar-link', title: 'Docs', url: 'https://docs.test' }],
      route: ['Bookmarks Bar'],
      title: 'Bookmarks Bar',
    };
    const other: Bookmark = {
      id: '2',
      list: [{ id: 'other-link', title: 'Mail', url: 'https://mail.test' }],
      route: ['Other bookmarks'],
      title: 'Other bookmarks',
    };
    const chromeRoot: Bookmark = {
      children: [bar, other],
      id: '0',
      list: [],
      route: [],
      title: 'Bookmarks',
    };

    it('keeps them hidden when the 2.0.0 root group was hidden', () => {
      storageState.preferences = [
        { key: getBookmarkIdKey('0'), visible: false },
      ];

      const { result } = renderHook(() =>
        useGroupPreferences([bar, other], [chromeRoot], chromeRoot),
      );

      expect(result.current.groupPreferences).toEqual([
        { key: getBookmarkIdKey('1'), visible: false },
        { key: getBookmarkIdKey('2'), visible: false },
      ]);
      expect(result.current.orderedBookmarks).toEqual([]);
    });

    it('lets a group setting of its own win over the root setting', () => {
      storageState.preferences = [
        { key: getBookmarkIdKey('0'), visible: false },
        { key: getBookmarkIdKey('2'), visible: true },
      ];

      const { result } = renderHook(() =>
        useGroupPreferences([bar, other], [chromeRoot], chromeRoot),
      );

      expect(result.current.orderedBookmarks.map(({ id }) => id)).toEqual([
        '2',
      ]);
    });

    it('shows them when the root has no setting', () => {
      const { result } = renderHook(() =>
        useGroupPreferences([bar, other], [chromeRoot], chromeRoot),
      );

      expect(result.current.orderedBookmarks.map(({ id }) => id)).toEqual([
        '1',
        '2',
      ]);
    });

    it('ignores the root setting when the groups were not promoted', () => {
      storageState.preferences = [
        { key: getBookmarkIdKey('0'), visible: false },
      ];

      const { result } = renderHook(() =>
        useGroupPreferences([bar, other], [chromeRoot]),
      );

      expect(result.current.orderedBookmarks.map(({ id }) => id)).toEqual([
        '1',
        '2',
      ]);
    });

    it('saves the inherited value explicitly when another group is toggled', async () => {
      storageState.preferences = [
        { key: getBookmarkIdKey('0'), visible: false },
      ];

      const { result } = renderHook(() =>
        useGroupPreferences([bar, other], [chromeRoot], chromeRoot),
      );
      await act(async () => {
        await result.current.toggleVisibility(getBookmarkIdKey('2'));
      });

      expect(storageState.preferences).toEqual([
        { key: getBookmarkIdKey('1'), visible: false },
        { key: getBookmarkIdKey('2'), visible: true },
      ]);
    });
  });
});
