import { useEffect, useRef } from 'react';

type CloseFn = () => void;

const modalCloseStack: Array<{ id: string; close: CloseFn }> = [];
let suppressPopCount = 0;

export function consumeModalBackPop(): boolean {
  if (suppressPopCount > 0) {
    suppressPopCount -= 1;
    return true;
  }
  const top = modalCloseStack.pop();
  if (top) {
    top.close();
    return true;
  }
  return false;
}

/**
 * Registers a modal/sheet with browser history so Android/browser Back closes
 * the modal instead of navigating away or exiting the PWA.
 */
export function useModalBackHandler(isOpen: boolean, onClose: CloseFn): void {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return;

    const id = `modal-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const entry = {
      id,
      close: () => {
        closeRef.current();
      },
    };
    modalCloseStack.push(entry);
    window.history.pushState({ ...(window.history.state ?? {}), __cvModal: id }, '');

    return () => {
      const idx = modalCloseStack.findIndex((item) => item.id === id);
      if (idx !== -1) {
        // Modal was closed programmatically (X, Cancel, Save) rather than Back button
        modalCloseStack.splice(idx, 1);
        if (window.history.state?.__cvModal === id) {
          suppressPopCount += 1;
          window.history.back();
        }
      }
    };
  }, [isOpen]);
}
