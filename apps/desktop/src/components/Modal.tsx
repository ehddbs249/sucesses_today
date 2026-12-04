import { useEffect, useRef, type ReactNode } from 'react';

/** 네이티브 <dialog> 기반 모달. Esc와 바깥 클릭으로 닫힌다. */
export function Modal({
  onClose,
  className = '',
  children,
}: {
  onClose: () => void;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      className={`modal ${className}`}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
    >
      {children}
    </dialog>
  );
}
