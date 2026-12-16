import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useBookmarks } from './useBookmarks';
import type { Bookmark } from './types';

type BookmarkUpdate = Bookmark[] | ((previous: Bookmark[]) => Bookmark[]);

const storageState = vi.hoisted(() => ({
  bookmarks: [] as Bookmark[],
  setBookmarks: vi.fn<(next: BookmarkUpdate) => Promise<void>>(),
}));

const faviconMocks = vi.hoisted(() => ({
  cacheFavicons:
    vi.fn<
      (
        items: { favicon?: string; id: string }[],
      ) => Promise<Record<string, string>>
    >(),
  getFavicon:
    vi.fn<
      (
        favicons: Record<string, string>,
        itemId: string,
        fallback?: string,
      ) => string
    >(),
  loadFavicons: vi.fn<() => Promise<Record<string, string>>>(),
  removeFavicon: vi.fn<(itemId: string) => Promise<Record<string, string>>>(),
  saveFavicon:
    vi.fn<
      (itemId: string, favicon: string) => Promise<Record<string, string>>
    >(),
}));

const chromeBookmarkMocks = vi.hoisted(() => ({
  convertTree: vi.fn<() => Bookmark[]>(),
  flattenItems: vi.fn<() => []>(),
  getTree: vi.fn<() => Promise<chrome.bookmarks.BookmarkTreeNode[]>>(),
}));

vi.mock('../hooks/useStorageState', () => ({
  useStorageState: () => ({
    isLoaded: true,
    setValue: storageState.setBookmarks,
    value: storageState.bookmarks,
  }),
}));

vi.mock('../platform/bookmarks/favicon', () => faviconMocks);

vi.mock('../platform/bookmarks/chromeBookmarks', () => ({
  convertTree: chromeBookmarkMocks.convertTree,
  default: { getTree: chromeBookmarkMocks.getTree },
  flattenItems: chromeBookmarkMocks.flattenItems,
}));

const INITIAL_BOOKMARKS: Bookmark[] = [
  {
    children: [
      {
        id: 'folder-2',
        list: [
          {
            id: 'bookmark-3',
            title: 'Nested docs',
            url: 'https://nested.example.com',
          },
        ],
        title: 'Nested',
      },
    ],
    id: 'folder-1',
    list: [
      {
        id: 'bookmark-1',
        title: 'GitHub',
        url: 'https://github.com',
      },
      {
        id: 'bookmark-2',
        title: 'Docs',
        url: 'https://docs.example.com',
      },
    ],
    title: 'Work',
  },
];

async function flushBookmarkEffects(): Promise<void> {
  await act(async (): Promise<void> => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

beforeEach((): void => {
  storageState.bookmarks = structuredClone(INITIAL_BOOKMARKS);
  storageState.setBookmarks.mockImplementation(async (next): Promise<void> => {
    storageState.bookmarks =
      typeof next === 'function' ? next(storageState.bookmarks) : next;
  });
  faviconMocks.cacheFavicons.mockResolvedValue({});
  faviconMocks.getFavicon.mockImplementation(
    (favicons, itemId, fallback): string => favicons[itemId] ?? fallback ?? '',
  );
  faviconMocks.loadFavicons.mockResolvedValue({});
  faviconMocks.removeFavicon.mockResolvedValue({});
  faviconMocks.saveFavicon.mockResolvedValue({});
  chromeBookmarkMocks.convertTree.mockReturnValue(
    structuredClone(INITIAL_BOOKMARKS),
  );
  chromeBookmarkMocks.flattenItems.mockReturnValue([]);
  chromeBookmarkMocks.getTree.mockResolvedValue([]);
});

afterEach((): void => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

type BookmarkEvent = {
  addListener: (listener: () => void) => void;
  removeListener: (listener: () => void) => void;
  emit: () => void;
  listeners: Set<() => void>;
};

function bookmarkEvent(): BookmarkEvent {
  const listeners = new Set<() => void>();
  return {
    addListener: (listener: () => void): void => {
      listeners.add(listener);
    },
    removeListener: (listener: () => void): void => {
      listeners.delete(listener);
    },
    emit: (): void => listeners.forEach((listener) => listener()),
    listeners,
  };
}

async function tick(): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(150);
  });
}

describe('useBookmarks', () => {
  it('coalesces changes, refreshes on return and stops watching on unmount', async () => {
    vi.stubEnv('DEV', false);
    vi.useFakeTimers();
    const visibility = vi
      .spyOn(document, 'visibilityState', 'get')
      .mockReturnValue('visible');
    const onCreated = bookmarkEvent();
    const { emit, listeners } = onCreated;
    vi.stubGlobal('chrome', { bookmarks: { onCreated } });
    const { result, unmount, rerender } = renderHook(() =>
      useBookmarks('북마크'),
    );
    await flushBookmarkEffects();
    const added = { id: 'new', title: 'New link', url: 'https://example.org' };
    const updated = structuredClone(INITIAL_BOOKMARKS);
    updated[0]?.list?.push(added);
    chromeBookmarkMocks.convertTree.mockReturnValue(updated);
    emit();
    emit();
    await tick();
    expect(chromeBookmarkMocks.getTree).toHaveBeenCalledTimes(2);
    rerender();
    expect(result.current.bookmarks[0]?.list).toContainEqual(
      expect.objectContaining(added),
    );

    visibility.mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    visibility.mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    await tick();
    expect(chromeBookmarkMocks.getTree).toHaveBeenCalledTimes(2);

    visibility.mockReturnValue('hidden');
    emit();
    await tick();
    expect(chromeBookmarkMocks.getTree).toHaveBeenCalledTimes(2);
    visibility.mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    await tick();
    expect(chromeBookmarkMocks.getTree).toHaveBeenCalledTimes(3);

    emit();
    unmount();
    expect(listeners.size).toBe(0);
    document.dispatchEvent(new Event('visibilitychange'));
    await tick();
    expect(chromeBookmarkMocks.getTree).toHaveBeenCalledTimes(3);
  });

  it('defers only creates during import and catches up once when visible', async () => {
    vi.stubEnv('DEV', false);
    vi.useFakeTimers();
    const visibility = vi
      .spyOn(document, 'visibilityState', 'get')
      .mockReturnValue('visible');
    const bookmarks = {
      onCreated: bookmarkEvent(),
      onImportBegan: bookmarkEvent(),
      onImportEnded: bookmarkEvent(),
      onRemoved: bookmarkEvent(),
    };
    vi.stubGlobal('chrome', { bookmarks });
    const { unmount } = renderHook(() => useBookmarks('북마크'));
    await flushBookmarkEffects();
    bookmarks.onCreated.emit();
    bookmarks.onImportBegan.emit();
    for (let n = 0; n < 3; n += 1) {
      bookmarks.onCreated.emit();
      await tick();
    }
    expect(chromeBookmarkMocks.getTree).toHaveBeenCalledTimes(1);
    bookmarks.onRemoved.emit();
    await tick();
    expect(chromeBookmarkMocks.getTree).toHaveBeenCalledTimes(2);
    visibility.mockReturnValue('hidden');
    bookmarks.onCreated.emit();
    bookmarks.onImportEnded.emit();
    await tick();
    expect(chromeBookmarkMocks.getTree).toHaveBeenCalledTimes(2);
    visibility.mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    await tick();
    expect(chromeBookmarkMocks.getTree).toHaveBeenCalledTimes(3);
    unmount();
    for (const event of Object.values(bookmarks))
      expect(event.listeners.size).toBe(0);
  });

  it('ignores a stale tree that finishes after a newer refresh', async () => {
    const { result } = renderHook(() => useBookmarks('북마크'));
    await flushBookmarkEffects();
    let finish = (): void => undefined;
    chromeBookmarkMocks.getTree.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = () => resolve([]);
      }),
    );
    const earlier = result.current.refreshBookmarks();
    await act(async () => {
      await result.current.refreshBookmarks();
      finish();
      await earlier;
    });
    expect(storageState.setBookmarks).toHaveBeenCalledTimes(2);
  });

  it('does not subscribe to Chrome when using the development tree', async () => {
    vi.stubEnv('DEV', true);
    const addListener = vi.fn();
    vi.stubGlobal('chrome', { bookmarks: { onCreated: { addListener } } });
    renderHook(() => useBookmarks('북마크'));
    await flushBookmarkEffects();
    expect(addListener).not.toHaveBeenCalled();
  });

  it('reports loaded only after the Chrome bookmark source finishes', async () => {
    chromeBookmarkMocks.convertTree.mockReturnValueOnce([]);
    let resolveTree: (tree: chrome.bookmarks.BookmarkTreeNode[]) => void = () =>
      undefined;
    const treePromise = new Promise<chrome.bookmarks.BookmarkTreeNode[]>(
      (resolve) => {
        resolveTree = resolve;
      },
    );
    chromeBookmarkMocks.getTree.mockReturnValue(treePromise);
    const { result } = renderHook(() => useBookmarks('북마크'));

    await act(async (): Promise<void> => {
      await Promise.resolve();
    });
    expect(result.current.isLoaded).toBe(false);

    await act(async (): Promise<void> => {
      resolveTree([]);
      await treePromise;
    });
    expect(result.current.isLoaded).toBe(true);
    expect(storageState.bookmarks).toEqual([]);
    expect(faviconMocks.cacheFavicons).toHaveBeenCalledWith([]);
  });

  it('removes matching bookmarks from top-level and nested folders', async () => {
    const { result } = renderHook(() => useBookmarks('북마크'));
    await flushBookmarkEffects();

    expect(result.current.isLoaded).toBe(true);

    await act(async (): Promise<void> => {
      await result.current.handleDeleteBookmark('bookmark-1');
      await result.current.handleDeleteBookmark('bookmark-3');
    });

    expect(storageState.bookmarks[0]?.list?.map((item) => item.id)).toEqual([
      'bookmark-2',
    ]);
    expect(storageState.bookmarks[0]?.children).toEqual([]);
  });

  it('keeps a successful Chrome deletion when the local cache write fails', async () => {
    vi.stubEnv('DEV', false);
    const warning = vi
      .spyOn(console, 'warn')
      .mockImplementation(() => undefined);
    const { result } = renderHook(() => useBookmarks('북마크'));
    await flushBookmarkEffects();
    storageState.setBookmarks.mockRejectedValueOnce(
      new Error('cache unavailable'),
    );

    try {
      await act(async (): Promise<void> => {
        await result.current.handleDeleteBookmark('bookmark-1');
      });

      expect(chrome.bookmarks.remove).toHaveBeenCalledWith('bookmark-1');
      expect(warning).toHaveBeenCalledWith(
        'Bookmark cache update failed after Chrome deletion:',
        expect.any(Error),
      );
    } finally {
      warning.mockRestore();
    }
  });

  it('persists and resets a custom favicon before refreshing resolved data', async () => {
    faviconMocks.loadFavicons.mockClear();
    faviconMocks.loadFavicons.mockResolvedValue({});
    faviconMocks.saveFavicon.mockResolvedValue({
      'bookmark-1': 'data:image/png;base64,custom',
    });
    faviconMocks.removeFavicon.mockResolvedValue({});
    const { result } = renderHook(() => useBookmarks('북마크'));
    await flushBookmarkEffects();

    await act(async (): Promise<void> => {
      await result.current.handleUpdateFavicon(
        0,
        'bookmark-1',
        'data:image/png;base64,custom',
      );
    });

    expect(faviconMocks.saveFavicon).toHaveBeenCalledWith(
      'bookmark-1',
      'data:image/png;base64,custom',
    );
    expect(result.current.bookmarks[0]?.list?.[0]?.favicon).toBe(
      'data:image/png;base64,custom',
    );

    await act(async (): Promise<void> => {
      await result.current.handleResetFavicon('bookmark-1');
    });

    expect(faviconMocks.removeFavicon).toHaveBeenCalledWith('bookmark-1');
    expect(result.current.bookmarks[0]?.list?.[0]?.favicon).toBe('');
    expect(faviconMocks.loadFavicons).toHaveBeenCalledTimes(1);
  });

  it('does not let a late initial load overwrite a committed favicon map', async () => {
    const currentFavicon = 'data:image/png;base64,current';
    const staleFavicon = 'data:image/png;base64,stale';
    let resolveInitialLoad: (favicons: Record<string, string>) => void = () =>
      undefined;
    const initialLoad = new Promise<Record<string, string>>((resolve) => {
      resolveInitialLoad = resolve;
    });
    faviconMocks.loadFavicons
      .mockReturnValueOnce(initialLoad)
      .mockResolvedValue({ 'bookmark-1': currentFavicon });
    faviconMocks.cacheFavicons.mockResolvedValue({
      'bookmark-1': currentFavicon,
    });
    const { result } = renderHook(() => useBookmarks('북마크'));

    await waitFor(() =>
      expect(result.current.bookmarks[0]?.list?.[0]?.favicon).toBe(
        currentFavicon,
      ),
    );

    await act(async (): Promise<void> => {
      resolveInitialLoad({ 'bookmark-1': staleFavicon });
      await initialLoad;
    });

    expect(result.current.bookmarks[0]?.list?.[0]?.favicon).toBe(
      currentFavicon,
    );
  });
});
