import { useCallback, useRef, useState, type RefObject } from 'react';

export type CommandPaletteState = {
  isOpen: boolean;
  restoreFocusRef: RefObject<HTMLElement | null>;
  setOpen: (isOpen: boolean) => void;
};

export function useCommandPaletteState(): CommandPaletteState {
  const [isOpen, setIsOpen] = useState(false);
  const isOpenRef = useRef(false);
  const restoreFocusRef = useRef<HTMLElement | null>(null);

  const setOpen = useCallback((nextIsOpen: boolean): void => {
    if (nextIsOpen && !isOpenRef.current) {
      restoreFocusRef.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
    }
    isOpenRef.current = nextIsOpen;
    setIsOpen(nextIsOpen);
  }, []);

  return { isOpen, restoreFocusRef, setOpen };
}
