import React, { useEffect, useRef, useState } from "react";
import { Home, Users, LayoutDashboard, Settings } from "lucide-react";

interface BottomNavProps {
  activeTab: "home" | "contacts" | "pay" | "merchantDashboard" | "settings";
  onNavigate?: (screen: string) => void;
  /** Ripple + wiggle the Contacts tab (e.g. right after a contact was saved from History). */
  pulseContacts?: boolean;
  /** Ripple + wiggle the Home tab (first-steps guide: wallet address just saved). */
  pulseHome?: boolean;
  /** Ripple + wiggle the Settings tab (first-steps guide: bell opened, no wallet address yet). */
  pulseSettings?: boolean;
  /** Ripple the centre Pay button (first-steps guide: first contact saved, no entry yet). */
  pulsePay?: boolean;
}

export function BottomNav({ activeTab, onNavigate, pulseContacts = false, pulseHome = false, pulseSettings = false, pulsePay = false }: BottomNavProps) {
  const [navSize, setNavSize] = useState({ w: 390, h: 64 });
  const [buttonCX, setButtonCX] = useState(195);
  const navRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const update = () => {
      requestAnimationFrame(() => {
        if (navRef.current && btnRef.current) {
          const navRect = navRef.current.getBoundingClientRect();
          const btnRect = btnRef.current.getBoundingClientRect();
          setNavSize({ w: navRect.width, h: navRect.height });
          setButtonCX(btnRect.left - navRect.left + btnRect.width / 2);
        }
      });
    };
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);

  const leftItems = [
    { id: "home" as const, label: "Home", icon: Home },
    { id: "contacts" as const, label: "Contacts", icon: Users },
  ];
  const rightItems = [
    { id: "merchantDashboard" as const, label: "Dashboard", icon: LayoutDashboard },
    { id: "settings" as const, label: "Settings", icon: Settings },
  ];

  const renderTab = (item: { id: string; label: string; icon: React.ElementType }) => {
    const Icon = item.icon;
    const isActive = activeTab === item.id;
    const pulse = (pulseContacts && item.id === "contacts") || (pulseHome && item.id === "home") || (pulseSettings && item.id === "settings");
    return (
      <button
        key={item.id}
        onClick={() => onNavigate?.(item.id)}
        className="flex flex-col items-center justify-center gap-1 flex-1 h-full relative"
      >
        <span className="relative flex items-center justify-center">
          {pulse && [0, 0.6].map((delay) => (
            <span
              key={delay}
              aria-hidden="true"
              className="absolute rounded-full pointer-events-none"
              style={{ width: "36px", height: "36px", background: "rgba(138,83,43,0.35)", animation: "nav-contact-ripple 1.2s ease-out infinite", animationDelay: `${delay}s`, opacity: 0 }}
            />
          ))}
          <Icon
            className={`w-5 h-5 ${pulse ? "text-[#592C16] dark:text-[#C08552]" : isActive ? "text-black dark:text-white" : "text-gray-400 dark:text-muted-foreground"}`}
            style={pulse ? { animation: "nav-contact-wiggle 0.6s ease-in-out infinite" } : undefined}
          />
        </span>
        <span className={`text-xs ${isActive ? "text-black dark:text-white font-medium" : "text-gray-400 dark:text-muted-foreground"}`}>
          {item.label}
        </span>
        {isActive && (
          <div className="absolute bottom-0 left-0 right-0 h-1 rounded-t-full" style={{ background: "linear-gradient(to right, #592C16, #8A532B)" }} />
        )}
      </button>
    );
  };

  // Full border drawn as one SVG path so corners and notch share identical colour/weight
  const notchR = 28;   // exact button radius (w-14/2 = 28px) — arc traces button edge
  const cornerR = 16;
  const { w: W, h: H } = navSize;
  const cx = buttonCX;  // measured from actual button position
  // Path: left side up → top-left corner → flat → QR notch up → flat → top-right corner → right side down
  const svgPath = [
    `M 0,${H}`,                                                        // bottom-left
    `L 0,${cornerR}`,                                                  // up left side
    `A ${cornerR},${cornerR} 0 0,1 ${cornerR},0`,                     // top-left corner arc
    `L ${cx - notchR},0`,                                              // flat to notch left
    `A ${notchR},${notchR} 0 0,1 ${cx + notchR},0`,                   // notch arc UP over QR button
    `L ${W - cornerR},0`,                                              // flat to top-right corner
    `A ${cornerR},${cornerR} 0 0,1 ${W},${cornerR}`,                  // top-right corner arc
    `L ${W},${H}`,                                                     // down right side
  ].join(" ");

  return (
    <nav className="fixed bottom-0 left-0 right-0 z-50">
      {(pulseContacts || pulseHome || pulseSettings || pulsePay) && (
        <style>{`@keyframes nav-contact-ripple { 0% { transform: scale(0.4); opacity: 0.9; } 100% { transform: scale(1.8); opacity: 0; } }
@keyframes nav-pay-ripple { 0% { transform: scale(0.9); opacity: 0.8; } 100% { transform: scale(1.7); opacity: 0; } }
@keyframes nav-contact-wiggle { 0%,100% { transform: rotate(0) scale(1); } 20% { transform: rotate(-14deg) scale(1.15); } 40% { transform: rotate(12deg) scale(1.15); } 60% { transform: rotate(-8deg) scale(1.1); } 80% { transform: rotate(5deg) scale(1.05); } }`}</style>
      )}
      <div
        ref={navRef}
        className="relative bg-white dark:bg-card shadow-[0_-4px_24px_rgba(0,0,0,0.12)] dark:shadow-[0_-4px_24px_rgba(0,0,0,0.5)]"
        style={{ borderTopLeftRadius: cornerR, borderTopRightRadius: cornerR }}
      >
        {/* Single SVG draws the entire border outline: corners + top + QR notch, all in one colour */}
        <svg
          className="absolute inset-0 pointer-events-none text-gray-400 dark:text-white/50"
          width="100%"
          height="100%"
          style={{ overflow: "visible" }}
          aria-hidden="true"
        >
          <path d={svgPath} fill="none" stroke="currentColor" strokeWidth="2" />
        </svg>

        <div className="flex justify-around items-center h-16 max-w-md mx-auto">
          {leftItems.map(renderTab)}

          {/* Centre Pay hump button */}
          <div className="flex-1 flex flex-col items-center justify-center gap-1 h-full relative" style={{ minWidth: 60 }}>
            <button
              ref={btnRef}
              onClick={() => onNavigate?.("pay")}
              className="absolute w-14 h-14 rounded-full flex items-center justify-center shadow-lg hover:shadow-xl transition-shadow"
              style={{ top: "-27px", background: "linear-gradient(to right, #592C16, #8A532B)", boxShadow: "0 6px 20px rgba(89, 44, 22, 0.45)" }}
            >
              {pulsePay && [0, 0.6].map((delay) => (
                <span
                  key={delay}
                  aria-hidden="true"
                  className="absolute inset-0 rounded-full pointer-events-none"
                  style={{ background: "rgba(138,83,43,0.35)", animation: "nav-pay-ripple 1.2s ease-out infinite", animationDelay: `${delay}s`, opacity: 0 }}
                />
              ))}
              <svg viewBox="0 0 24 24" width="28" height="28" fill="none" xmlns="http://www.w3.org/2000/svg" className="relative">
                <text x="12" y="12" textAnchor="middle" dominantBaseline="central" fill="white" fontSize="20" fontWeight="bold" fontFamily="serif">π</text>
              </svg>
            </button>
            {/* Invisible spacer same size as other tabs' icons so "Pay" text aligns exactly */}
            <span className="w-5 h-5 invisible" aria-hidden="true" />
            <span className={`text-xs font-medium ${activeTab === "pay" ? "text-black dark:text-white" : "text-gray-400 dark:text-muted-foreground"}`}>
              Pay
            </span>
          </div>

          {rightItems.map(renderTab)}
        </div>
      </div>
    </nav>
  );
}