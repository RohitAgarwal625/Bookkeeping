import { X, Users, QrCode } from "lucide-react";

interface PayMethodModalProps {
  onPayViaContacts: () => void;
  onPayViaQR: () => void;
  onClose: () => void;
}

export function PayMethodModal({ onPayViaContacts, onPayViaQR, onClose }: PayMethodModalProps) {
  return (
    <div
      className="fixed inset-0 z-[200] backdrop-blur-sm bg-black/40 flex items-center justify-center px-6"
    >
      <style>{`@keyframes modal-pop { 0% { transform: scale(0.82); opacity: 0; } 70% { transform: scale(1.04); } 100% { transform: scale(1); opacity: 1; } }`}</style>
      <div
        className="relative w-full max-w-[420px]"
        onClick={(e) => e.stopPropagation()}
        style={{ animation: "modal-pop 0.22s cubic-bezier(0.34,1.56,0.64,1) both" }}
      >
        <div
          className="bg-white dark:bg-card rounded-2xl w-full relative overflow-visible"
          style={{ boxShadow: "0 0 0 1.5px rgba(255,255,255,0.95), 0 0 28px 6px rgba(255,255,255,0.5), 0 8px 32px rgba(0,0,0,0.2)" }}
        >
          {/* X — top-right outer corner */}
          <button
            onClick={onClose}
            className="absolute z-20 w-8 h-8 rounded-full bg-white dark:bg-card shadow-lg border border-gray-100 dark:border-border flex items-center justify-center hover:bg-gray-50 dark:hover:bg-secondary transition-colors"
            style={{ top: "-12px", right: "-12px" }}
          >
            <X className="w-4 h-4 text-gray-500 dark:text-muted-foreground" />
          </button>

          {/* Title */}
          <div className="px-5 pt-4 text-center">
            <h3 className="font-semibold text-gray-900 dark:text-foreground">Pay</h3>
            <p className="text-xs leading-tight mt-0.5 text-[#B55A38]">
              Unlock <span className="font-bold">1</span> free fetch credit with every <span className="font-bold">5</span> payments.
            </p>
          </div>
          {/* Separator */}
          <div className="h-px bg-gray-100 dark:bg-border mx-5 mt-3 mb-2" />
          {/* Subtitle */}
          <p className="text-xs text-gray-500 dark:text-muted-foreground text-center pb-1">Choose payment method!</p>

          {/* Two columns */}
          <div className="px-6 pb-6 pt-3 flex items-start gap-0">
            {/* Pay via QR */}
            <div className="flex-1 flex flex-col items-center gap-2">
              <button onClick={onPayViaQR} className="flex flex-col items-center gap-2 group">
                <div className="w-16 h-16 rounded-full flex items-center justify-center shadow-lg group-hover:shadow-xl transition-shadow" style={{ background: "linear-gradient(to right, #592C16, #8A532B)", boxShadow: "0 4px 14px rgba(89, 44, 22, 0.35)" }}>
                  <QrCode className="w-7 h-7 text-white" />
                </div>
                <span className="text-xs text-gray-700 dark:text-gray-300 font-medium">Pay via QR</span>
              </button>
            </div>


            {/* Pay via Contacts */}
            <div className="flex-1 flex flex-col items-center gap-2">
              <button onClick={onPayViaContacts} className="flex flex-col items-center gap-2 group">
                <div className="w-16 h-16 rounded-full flex items-center justify-center shadow-lg group-hover:shadow-xl transition-shadow" style={{ background: "linear-gradient(to right, #592C16, #8A532B)", boxShadow: "0 4px 14px rgba(89, 44, 22, 0.35)" }}>
                  <Users className="w-7 h-7 text-white" />
                </div>
                <span className="text-xs text-gray-700 dark:text-gray-300 font-medium">Pay via Contacts</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
