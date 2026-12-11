import { describe, expect, it } from 'vitest';

import type { PaletteResult } from './types';
import { rankPaletteResults } from './ranking';

const results: PaletteResult[] = [
  {
    bookmarkId: 'global-title',
    category: 'bookmark',
    isCurrentScene: false,
    path: ['Other bookmarks'],
    title: 'GitHub Issues',
    url: 'https://github.com/fleetia/starlit/issues',
  },
  {
    bookmarkId: 'scene-domain',
    category: 'bookmark',
    isCurrentScene: true,
    path: ['Work'],
    title: 'Repository',
    url: 'https://github.com/fleetia/starlit',
  },
  {
    bookmarkId: 'scene-path',
    category: 'bookmark',
    isCurrentScene: true,
    path: ['Work', 'Planning'],
    title: 'Milestones',
    url: 'https://example.com/projects/github-roadmap',
  },
];

describe('rankPaletteResults', () => {
  it('prioritizes current Scene results before a stronger global match', () => {
    expect(
      rankPaletteResults(results, 'github').map((result) => result.title),
    ).toEqual(['Repository', 'Milestones', 'GitHub Issues']);
  });

  it('uses title prefix, domain prefix, then path substring', () => {
    const globalResults: PaletteResult[] = results.map(
      (result): PaletteResult => {
        if (result.category === 'settings') return result;
        return { ...result, isCurrentScene: false };
      },
    );

    expect(
      rankPaletteResults(globalResults, 'github').map((result) => result.title),
    ).toEqual(['GitHub Issues', 'Repository', 'Milestones']);
  });

  it('returns no unrelated results and applies a deterministic limit', () => {
    expect(rankPaletteResults(results, 'not-present')).toEqual([]);
    expect(rankPaletteResults(results, '', 2)).toHaveLength(2);
  });
});

describe('rankPaletteResults URL search', () => {
  const urlResults: PaletteResult[] = [
    {
      bookmarkId: 'docs',
      category: 'bookmark',
      isCurrentScene: false,
      path: ['Nested'],
      title: 'QA exact bookmark',
      url: 'https://docs.example.com/team/start?lang=ko',
    },
    {
      bookmarkId: 'venue',
      category: 'bookmark',
      isCurrentScene: false,
      path: ['Events'],
      title: 'Workshop schedule',
      url: 'https://example.com/venue/%EC%84%9C%EC%9A%B8?day=2',
    },
    {
      bookmarkId: 'broken',
      category: 'bookmark',
      isCurrentScene: false,
      path: ['Broken'],
      title: 'Broken link',
      url: 'https://broken.example.com/%E0%A4%A',
    },
  ];

  function idsFor(query: string): string[] {
    return rankPaletteResults(urlResults, query).flatMap((result) =>
      result.category === 'bookmark' ? [result.bookmarkId] : [],
    );
  }

  it.each([
    'https://docs.example.com/team/start?lang=ko',
    'docs.example.com/team/start',
    'docs.example.com/team/start?lang=ko',
    'www.docs.example.com/team',
    'docs.example.com',
    '/team/start',
    'QA exact',
  ])('finds a bookmark by %s', (query) => {
    expect(idsFor(query)).toContain('docs');
  });

  it('finds a readable Korean path and its encoded form', () => {
    expect(idsFor('서울')).toEqual(['venue']);
    expect(idsFor('example.com/venue/서울')).toEqual(['venue']);
    expect(idsFor('%EC%84%9C%EC%9A%B8')).toEqual(['venue']);
  });

  it('keeps searching when a stored URL is malformed', () => {
    expect(idsFor('broken.example.com/%e0')).toEqual(['broken']);
    expect(idsFor('%E0%A4%A')).toEqual(['broken']);
  });

  it('does not match every bookmark through the URL scheme', () => {
    expect(idsFor('ht')).toEqual([]);
    expect(idsFor('https')).toEqual([]);
  });
});
