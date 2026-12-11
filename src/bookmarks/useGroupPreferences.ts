import { useMemo, useCallback } from 'react';

import { useStorageState } from '../hooks/useStorageState';
import {
  canUseLegacyBookmarkRouteKey,
  getGroupKey,
  getLegacyGroupKey,
  getRouteGroupKey,
} from './bookmarkRoute';
import { decodeGroupPreferences } from './storageDecoders';
import type { Bookmark, GroupPreference } from './types';

type UseGroupPreferencesReturn = {
  groupPreferences: GroupPreference[];
  isLoaded: boolean;
  orderedBookmarks: Bookmark[];
  toggleVisibility: (key: string) => Promise<void>;
  updateGroupPreferences: (preferences: GroupPreference[]) => Promise<void>;
};

function collectCanonicalRouteKeys(
  bookmarks: Bookmark[],
  keys: Set<string> = new Set(),
): Set<string> {
  for (const bookmark of bookmarks) {
    keys.add(getRouteGroupKey(bookmark));

    if (bookmark.children) {
      collectCanonicalRouteKeys(bookmark.children, keys);
    }
  }

  return keys;
}

function getStoredVisibility(
  bookmark: Bookmark,
  visibilityMap: ReadonlyMap<string, boolean>,
  canonicalRouteKeys: ReadonlySet<string>,
): boolean | undefined {
  const route = bookmark.route ?? [bookmark.title];
  const legacyVisibility = canUseLegacyBookmarkRouteKey(
    route,
    canonicalRouteKeys,
  )
    ? visibilityMap.get(getLegacyGroupKey(bookmark))
    : undefined;

  return (
    visibilityMap.get(getGroupKey(bookmark)) ??
    visibilityMap.get(getRouteGroupKey(bookmark)) ??
    legacyVisibility
  );
}

/**
 * @param promotedFrom 기본 시작 위치에서 자식 폴더들을 그룹으로 펼쳐 보여 준 Chrome 루트.
 * 2.0.0에서는 이 루트가 그룹 하나로 보였으므로, 자식 그룹에 저장된 값이 없으면
 * 루트에 저장된 표시 여부를 이어받는다.
 */
export function useGroupPreferences(
  bookmarks: Bookmark[],
  knownBookmarks: Bookmark[] = bookmarks,
  promotedFrom: Bookmark | null = null,
): UseGroupPreferencesReturn {
  const {
    isLoaded,
    value: preferences,
    setValue: setPreferences,
  } = useStorageState<GroupPreference[]>(
    'groupPreferences',
    [],
    decodeGroupPreferences,
    'local',
  );

  const reconciled = useMemo(() => {
    const visibilityMap = new Map(preferences.map((p) => [p.key, p.visible]));
    const canonicalRouteKeys = collectCanonicalRouteKeys(knownBookmarks);
    const promotedKeys = new Set(
      (promotedFrom?.children ?? []).map((child) => getGroupKey(child)),
    );
    const inheritedVisibility = promotedFrom
      ? getStoredVisibility(promotedFrom, visibilityMap, canonicalRouteKeys)
      : undefined;

    return bookmarks.map((b) => {
      const key = getGroupKey(b);

      return {
        key,
        visible:
          getStoredVisibility(b, visibilityMap, canonicalRouteKeys) ??
          (promotedKeys.has(key) ? inheritedVisibility : undefined) ??
          true,
      };
    });
  }, [bookmarks, knownBookmarks, preferences, promotedFrom]);

  const orderedBookmarks = useMemo(() => {
    const byKey = new Map(bookmarks.map((b) => [getGroupKey(b), b]));
    return reconciled
      .filter((p) => p.visible)
      .map((p) => byKey.get(p.key))
      .filter((b): b is Bookmark => b != null);
  }, [bookmarks, reconciled]);

  const toggleVisibility = useCallback(
    async (key: string): Promise<void> => {
      const next = reconciled.map((p) =>
        p.key === key ? { ...p, visible: !p.visible } : p,
      );
      await setPreferences(next);
    },
    [reconciled, setPreferences],
  );

  const updateGroupPreferences = useCallback(
    async (nextPreferences: GroupPreference[]): Promise<void> => {
      await setPreferences(nextPreferences);
    },
    [setPreferences],
  );

  return {
    groupPreferences: reconciled,
    isLoaded,
    orderedBookmarks,
    toggleVisibility,
    updateGroupPreferences,
  };
}
