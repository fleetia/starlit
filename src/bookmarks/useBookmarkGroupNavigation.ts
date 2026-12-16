import { useRef, useState, type RefObject } from 'react';

import { getGroupKey } from './bookmarkRoute';
import { resolveFolderPath } from './presentation';
import type { Bookmark } from './types';

type UseBookmarkGroupNavigationReturn = {
  activeGroupIndex: number;
  enterFolder: (groupKey: string, folder: Bookmark) => void;
  folderPaths: Record<string, Bookmark[]>;
  groupRailRef: RefObject<HTMLDivElement | null>;
  navigateToLevel: (groupKey: string, level: number) => void;
  pages: Record<string, number>;
  scrollToGroup: (index: number) => void;
  setPage: (groupKey: string, page: number) => void;
};

export function useBookmarkGroupNavigation(
  groups: readonly Bookmark[],
): UseBookmarkGroupNavigationReturn {
  const [pages, setPages] = useState<Record<string, number>>({});
  const [savedPaths, setFolderPaths] = useState<Record<string, Bookmark[]>>({});
  const [activeGroupIndex, setActiveGroupIndex] = useState(0);
  const groupRailRef = useRef<HTMLDivElement>(null);

  const groupCount = groups.length;
  const folderPaths: Record<string, Bookmark[]> = {};
  for (const group of groups) {
    const key = getGroupKey(group);
    const saved = savedPaths[key];
    if (!saved) continue;
    const path = resolveFolderPath(group, saved);
    folderPaths[key] = path;
    if (path.length < saved.length) {
      // Forget the invalid tail, even if the folder later moves back.
      setFolderPaths((previous) => ({ ...previous, [key]: path }));
      setPage(key, 0);
    }
  }

  function setPage(groupKey: string, page: number): void {
    setPages((previous) => ({ ...previous, [groupKey]: page }));
  }

  function enterFolder(groupKey: string, folder: Bookmark): void {
    setFolderPaths((previous) => ({
      ...previous,
      [groupKey]: [...(previous[groupKey] ?? []), folder],
    }));
    setPage(groupKey, 0);
  }

  function navigateToLevel(groupKey: string, level: number): void {
    setFolderPaths((previous) => ({
      ...previous,
      [groupKey]: (previous[groupKey] ?? []).slice(0, level + 1),
    }));
    setPage(groupKey, 0);
  }

  function scrollToGroup(index: number): void {
    if (groupCount === 0) {
      return;
    }

    const nextIndex = (index + groupCount) % groupCount;
    setActiveGroupIndex(nextIndex);
    const group = groupRailRef.current?.children[nextIndex];
    if (group instanceof HTMLElement) {
      group.scrollIntoView({ behavior: 'smooth', inline: 'center' });
    }
  }

  return {
    activeGroupIndex,
    enterFolder,
    folderPaths,
    groupRailRef,
    navigateToLevel,
    pages,
    scrollToGroup,
    setPage,
  };
}
