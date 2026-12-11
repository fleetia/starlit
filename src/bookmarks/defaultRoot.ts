import type { Bookmark } from './types';

// Chrome returns its top-level root without a name. Its folder has an empty
// route, so only the label shown in Starlit changes with the app language.
function isDefaultRoot(folder: Bookmark): boolean {
  return folder.route !== undefined && folder.route.length === 0;
}

export function localizeDefaultRoots(
  folders: readonly Bookmark[],
  rootTitle: string,
): Bookmark[] {
  return folders.map((folder) =>
    isDefaultRoot(folder) && folder.title !== rootTitle
      ? { ...folder, title: rootTitle }
      : folder,
  );
}
