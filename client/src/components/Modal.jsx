// Generic dialog: dimmed background + centred card, closes on Escape or outside click.
// Styles: .modal-back / .modal-card in styles/components.css
import { createPortal } from 'react-dom';
import { CloseIcon } from './Icons';

// A centred card over a dimmed background. Drawn on <body> so it is never clipped by the chat window.
export default function Modal({ title, onClose, children, className = '', dismissable = true }) {
  return createPortal(
    <div className="modal-back" onClick={dismissable ? onClose : undefined}>
      <div className={`modal-card ${className}`} onClick={(e) => e.stopPropagation()} role="dialog" aria-label={title}>
        <button className="icon-btn modal-x" onClick={onClose} aria-label="Close"><CloseIcon /></button>
        {title && <h2 className="modal-title">{title}</h2>}
        {children}
      </div>
    </div>,
    document.body
  );
}
