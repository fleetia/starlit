import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { Bookmark } from './types';
import { useBookmarkGroupNavigation } from './useBookmarkGroupNavigation';

const CHILD_FOLDER: Bookmark = {
  id: 'child',
  title: 'Child',
};

const GROUPS = [
  { title: 'first', children: [CHILD_FOLDER] },
  { title: 'second' },
];

describe('useBookmarkGroupNavigation', () => {
  it('keeps folder paths and pages by group while resetting navigation pages', () => {
    const { result } = renderHook(() => useBookmarkGroupNavigation(GROUPS));

    act(() => {
      result.current.setPage('first', 2);
      result.current.setPage('second', 1);
      result.current.enterFolder('first', CHILD_FOLDER);
    });

    expect(result.current.folderPaths).toEqual({ first: [CHILD_FOLDER] });
    expect(result.current.pages).toEqual({ first: 0, second: 1 });

    act(() => {
      result.current.navigateToLevel('first', -1);
    });

    expect(result.current.folderPaths).toEqual({ first: [] });
    expect(result.current.pages).toEqual({ first: 0, second: 1 });
  });

  it('preserves a renamed path and page, then drops a missing folder permanently', () => {
    const { result, rerender } = renderHook(
      (groups: Bookmark[]) => useBookmarkGroupNavigation(groups),
      { initialProps: GROUPS },
    );
    act(() => {
      result.current.enterFolder('first', CHILD_FOLDER);
      result.current.setPage('first', 1);
    });
    const renamed = { ...CHILD_FOLDER, title: 'Renamed' };
    rerender([{ title: 'first', children: [renamed] }]);
    expect(result.current.folderPaths.first).toEqual([renamed]);
    expect(result.current.pages.first).toBe(1);
    rerender([{ title: 'first' }]);
    expect(result.current.folderPaths.first).toEqual([]);
    expect(result.current.pages.first).toBe(0);
    rerender(GROUPS);
    expect(result.current.folderPaths.first).toEqual([]);
  });

  it('wraps paged group navigation and scrolls the selected group into view', () => {
    const { result } = renderHook(() => useBookmarkGroupNavigation(GROUPS));
    const rail = document.createElement('div');
    const firstGroup = document.createElement('section');
    const secondGroup = document.createElement('section');
    const scrollIntoView = vi.fn();
    secondGroup.scrollIntoView = scrollIntoView;
    rail.append(firstGroup, secondGroup);
    result.current.groupRailRef.current = rail;

    act(() => {
      result.current.scrollToGroup(-1);
    });

    expect(result.current.activeGroupIndex).toBe(1);
    expect(scrollIntoView).toHaveBeenCalledWith({
      behavior: 'smooth',
      inline: 'center',
    });
  });
});
