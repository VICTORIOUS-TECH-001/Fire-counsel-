import { useState, type FormEvent } from "react";
import { X } from "lucide-react";
import type { CardType, Flashcard } from "../types";

interface CardEditorModalProps {
  initialCard?: Flashcard | null;
  onSave: (data: {
    cardType: CardType;
    front: string;
    back: string;
    authority: string;
    hint: string;
    takeaway: string;
  }) => void;
  onClose: () => void;
}

const CARD_TYPES: CardType[] = ["Principle", "Case Law", "Statute", "Scenario", "Cloze"];

export function CardEditorModal({
  initialCard,
  onSave,
  onClose,
}: CardEditorModalProps) {
  const [cardType, setCardType] = useState<CardType>(
    initialCard?.cardType ?? "Principle"
  );
  const [front, setFront] = useState(initialCard?.front ?? "");
  const [back, setBack] = useState(initialCard?.back ?? "");
  const [authority, setAuthority] = useState(initialCard?.authority ?? "");
  const [hint, setHint] = useState(initialCard?.hint ?? "");
  const [takeaway, setTakeaway] = useState(initialCard?.takeaway ?? "");

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!front.trim() || !back.trim()) return;
    onSave({
      cardType,
      front: front.trim(),
      back: back.trim(),
      authority: authority.trim(),
      hint: hint.trim(),
      takeaway: takeaway.trim(),
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="card-modal-title"
    >
      <div className="w-full sm:max-w-xl bg-[#101012] border border-white/[0.12] rounded-t-3xl sm:rounded-2xl max-h-[92dvh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/[0.08]">
          <h2 id="card-modal-title" className="text-[17px] font-bold text-[#F5F5F5]">
            {initialCard ? "Edit Flashcard" : "Add Flashcard"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close editor"
            className="w-9 h-9 rounded-lg flex items-center justify-center text-[#A1A1AA] hover:text-[#F5F5F5] hover:bg-white/[0.06] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 overflow-y-auto flex flex-col gap-4">
          <div>
            <span className="block text-[12px] font-semibold text-[#A1A1AA] mb-1.5">
              Card Type
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 p-1 bg-[#080809] rounded-xl border border-white/[0.08]">
              {CARD_TYPES.map((type) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => setCardType(type)}
                  className={`h-9 text-[12px] font-semibold rounded-lg transition-colors cursor-pointer ${
                    cardType === type
                      ? "bg-[#1B1B1F] text-[#FF8A00] border border-[#FF8A00]/30"
                      : "text-[#A1A1AA] hover:text-[#F5F5F5] border border-transparent"
                  }`}
                >
                  {type}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label htmlFor="modal-front" className="block text-[12px] font-semibold text-[#A1A1AA] mb-1.5">
              Question / Front
            </label>
            <textarea
              id="modal-front"
              required
              rows={3}
              value={front}
              onChange={(e) => setFront(e.target.value)}
              placeholder="State the rule, case prompt, or legal issue…"
              className="w-full p-3.5 rounded-xl bg-[#0B0B0D] border border-white/[0.1] font-legal-serif text-[15px] text-[#F5F5F5] placeholder:text-[#777780] focus:border-[#FF8A00]"
            />
          </div>

          <div>
            <label htmlFor="modal-back" className="block text-[12px] font-semibold text-[#A1A1AA] mb-1.5">
              Answer / Ratio / Back
            </label>
            <textarea
              id="modal-back"
              required
              rows={4}
              value={back}
              onChange={(e) => setBack(e.target.value)}
              placeholder="Write the authoritative answer or IRAC analysis…"
              className="w-full p-3.5 rounded-xl bg-[#0B0B0D] border border-white/[0.1] font-legal-serif text-[15px] text-[#F5F5F5] placeholder:text-[#777780] focus:border-[#FF8A00]"
            />
          </div>

          <div>
            <label htmlFor="modal-authority" className="block text-[12px] font-semibold text-[#A1A1AA] mb-1.5">
              Authority / Citation (optional)
            </label>
            <input
              id="modal-authority"
              type="text"
              value={authority}
              onChange={(e) => setAuthority(e.target.value)}
              placeholder="e.g., s. 36(1) CFRN 1999; Savannah Bank v Ajilo"
              className="w-full h-11 px-3.5 rounded-xl bg-[#0B0B0D] border border-white/[0.1] text-[14px] text-[#F5F5F5] placeholder:text-[#777780] focus:border-[#FF8A00]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="modal-hint" className="block text-[12px] font-semibold text-[#A1A1AA] mb-1.5">
                Recall Hint (optional)
              </label>
              <input
                id="modal-hint"
                type="text"
                value={hint}
                onChange={(e) => setHint(e.target.value)}
                placeholder="Subtle cue without spoiling"
                className="w-full h-11 px-3.5 rounded-xl bg-[#0B0B0D] border border-white/[0.1] text-[14px] text-[#F5F5F5] placeholder:text-[#777780] focus:border-[#FF8A00]"
              />
            </div>

            <div>
              <label htmlFor="modal-takeaway" className="block text-[12px] font-semibold text-[#A1A1AA] mb-1.5">
                Key Takeaway (optional)
              </label>
              <input
                id="modal-takeaway"
                type="text"
                value={takeaway}
                onChange={(e) => setTakeaway(e.target.value)}
                placeholder="Crisp exam takeaway"
                className="w-full h-11 px-3.5 rounded-xl bg-[#0B0B0D] border border-white/[0.1] text-[14px] text-[#F5F5F5] placeholder:text-[#777780] focus:border-[#FF8A00]"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-white/[0.08]">
            <button
              type="button"
              onClick={onClose}
              className="fc-secondary-btn h-11 px-5 text-[14px] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="fc-primary-btn h-11 px-6 text-[14px] cursor-pointer"
            >
              {initialCard ? "Save Changes" : "Add Card"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
