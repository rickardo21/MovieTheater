import { useEffect, type ReactNode } from "react";
import { createPortal } from "react-dom";

interface ModalProps {
  open: boolean;
  title: string;
  subtitle?: string;
  closeLabel?: string;
  onClose: () => void;
  children: ReactNode;
}

// Schermata modale semplice a tutto schermo, fuori dall'albero di Framework7:
// il contenuto viene creato quando si apre e distrutto quando si chiude (HIG › Modality).
export default function Modal({ open, title, subtitle, closeLabel = "Chiudi", onClose, children }: ModalProps) {
  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  if (!open) return null;

  return createPortal(
    <div className="modal-screen" role="dialog" aria-modal="true" aria-label={title}>
      <header className="modal-bar">
        <div className="modal-titles">
          <h2>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        <button type="button" className="modal-close" onClick={onClose}>
          {closeLabel}
        </button>
      </header>
      <div className="modal-body">{children}</div>
    </div>,
    document.body
  );
}
