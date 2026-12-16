import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useStorageState } from '../hooks/useStorageState';
import {
  loadFavicons,
  cacheFavicons,
  saveFavicon,
  removeFavicon,
  getFavicon,
} from '../platform/bookmarks/favicon';
import chromeBookmarks, {
  convertTree,
  flattenItems,
} from '../platform/bookmarks/chromeBookmarks';
import { localizeDefaultRoots } from './defaultRoot';
import { DEFAULT_BOOKMARKS } from './defaults';
import { decodeBookmarks } from './storageDecoders';
import type { Bookmark } from './types';

type UseBookmarksReturn = {
  bookmarks: Bookmark[];
  handleDeleteBookmark: (bookmarkId: string) => Promise<void>;
  handleUpdateFavicon: (
    folderId: number,
    itemId: string,
    favicon: string,
  ) => Promise<void>;
  handleResetFavicon: (itemId: string) => Promise<void>;
  isLoaded: boolean;
  refreshBookmarks: () => Promise<void>;
};

function resolveFolderFavicons(
  folder: Bookmark,
  favicons: Record<string, string>,
): Bookmark {
  return {
    ...folder,
    favicon: folder.id
      ? getFavicon(favicons, folder.id, folder.favicon)
      : folder.favicon,
    list: folder.list?.map((item) => ({
      ...item,
      favicon: getFavicon(favicons, item.id, item.favicon),
    })),
    children: folder.children?.map((child) =>
      resolveFolderFavicons(child, favicons),
    ),
  };
}

function watchChromeBookmarks(refresh: () => Promise<void>): () => void {
  if (
    import.meta.env.DEV ||
    typeof chrome === 'undefined' ||
    !chrome.bookmarks
  ) {
    return () => undefined;
  }

  const {
    onCreated,
    onRemoved,
    onChanged,
    onMoved,
    onChildrenReordered,
    onImportBegan,
    onImportEnded,
  } = chrome.bookmarks;
  const changes = [onRemoved, onChanged, onMoved, onChildrenReordered];
  let timer: number | undefined;
  let pendingCreate = false;
  let dirty = false;
  let importing = false;
  const schedule = (): void => {
    window.clearTimeout(timer);
    if (
      (dirty || (pendingCreate && !importing)) &&
      document.visibilityState === 'visible'
    ) {
      timer = window.setTimeout(() => {
        dirty = false;
        pendingCreate = false;
        void refresh();
      }, 100);
    }
  };
  const markDirty = (): void => {
    dirty = true;
    schedule();
  };
  const handleCreate = (): void => {
    if (importing) return;
    pendingCreate = true;
    schedule();
  };
  const beginImport = (): void => {
    importing = true;
    // Defer queued creates too. Other changes still schedule normally.
    if (!dirty) window.clearTimeout(timer);
  };
  const endImport = (): void => {
    importing = false;
    markDirty();
  };

  onCreated?.addListener(handleCreate);
  onImportBegan?.addListener(beginImport);
  onImportEnded?.addListener(endImport);
  for (const event of changes) event?.addListener(markDirty);
  document.addEventListener('visibilitychange', schedule);
  return () => {
    window.clearTimeout(timer);
    onCreated?.removeListener(handleCreate);
    onImportBegan?.removeListener(beginImport);
    onImportEnded?.removeListener(endImport);
    for (const event of changes) event?.removeListener(markDirty);
    document.removeEventListener('visibilitychange', schedule);
  };
}

export function useBookmarks(defaultRootTitle: string): UseBookmarksReturn {
  const {
    value: bookmarks,
    setValue: setBookmarks,
    isLoaded: isStorageLoaded,
  } = useStorageState<Bookmark[]>(
    'bookmarks',
    DEFAULT_BOOKMARKS,
    decodeBookmarks,
    'local',
  );
  const [favicons, setFavicons] = useState<Record<string, string>>({});
  const [isLoaded, setIsLoaded] = useState(false);
  const refreshVersionRef = useRef(0);
  const faviconCommitVersionRef = useRef(0);

  const commitFavicons = useCallback(
    (committedFavicons: Record<string, string>): void => {
      faviconCommitVersionRef.current += 1;
      setFavicons(committedFavicons);
    },
    [],
  );

  const refreshBookmarks = useCallback(async (): Promise<void> => {
    const version = ++refreshVersionRef.current;
    const tree = await chromeBookmarks.getTree();
    if (version !== refreshVersionRef.current) return;
    const converted = convertTree(tree);
    await setBookmarks(converted);
    if (version !== refreshVersionRef.current) return;
    const cached = await cacheFavicons(flattenItems(converted));
    if (version === refreshVersionRef.current) commitFavicons(cached);
  }, [commitFavicons, setBookmarks]);

  useEffect(() => {
    let isActive = true;
    const requestedVersion = faviconCommitVersionRef.current;

    void loadFavicons().then((loadedFavicons) => {
      if (isActive && faviconCommitVersionRef.current === requestedVersion) {
        setFavicons(loadedFavicons);
      }
    });

    return () => {
      isActive = false;
    };
  }, []);

  useEffect(() => {
    if (!isStorageLoaded) return undefined;

    let isActive = true;

    const syncFromChrome = async (): Promise<void> => {
      try {
        await refreshBookmarks();
      } catch (err) {
        console.warn('Bookmark sync failed:', err);
      } finally {
        if (isActive) {
          setIsLoaded(true);
        }
      }
    };

    const stopWatching = watchChromeBookmarks(syncFromChrome);
    void syncFromChrome();

    return () => {
      isActive = false;
      refreshVersionRef.current += 1;
      stopWatching();
    };
  }, [isStorageLoaded, refreshBookmarks]);

  const resolvedBookmarks = useMemo(
    () =>
      localizeDefaultRoots(bookmarks, defaultRootTitle).map((folder) =>
        resolveFolderFavicons(folder, favicons),
      ),
    [bookmarks, defaultRootTitle, favicons],
  );

  const handleDeleteBookmark = async (bookmarkId: string): Promise<void> => {
    const isChromeSource = !import.meta.env.DEV;
    if (isChromeSource) {
      await chrome.bookmarks.remove(bookmarkId);
    }
    const removeFromFolders = (folders: Bookmark[]): Bookmark[] =>
      folders
        .map((folder) => ({
          ...folder,
          list: folder.list?.filter((item) => item.id !== bookmarkId),
          children: folder.children
            ? removeFromFolders(folder.children)
            : undefined,
        }))
        .filter(
          (folder) =>
            (folder.list?.length ?? 0) > 0 ||
            (folder.children?.length ?? 0) > 0,
        );
    try {
      await setBookmarks((prev) => removeFromFolders(prev));
    } catch (err) {
      if (!isChromeSource) {
        throw err;
      }

      console.warn('Bookmark cache update failed after Chrome deletion:', err);
    }
  };

  const handleUpdateFavicon = async (
    _folderId: number,
    itemId: string,
    favicon: string,
  ): Promise<void> => {
    commitFavicons(await saveFavicon(itemId, favicon));
  };

  const handleResetFavicon = async (itemId: string): Promise<void> => {
    commitFavicons(await removeFavicon(itemId));
  };

  return {
    bookmarks: resolvedBookmarks,
    handleDeleteBookmark,
    handleUpdateFavicon,
    handleResetFavicon,
    isLoaded,
    refreshBookmarks,
  };
}
