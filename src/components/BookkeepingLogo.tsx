import logo from "../assets/favicon.svg";

interface BookkeepingLogoProps {
  compact?: boolean;
  large?: boolean;
  /** Home header: the compact logo, very slightly bigger. */
  bigger?: boolean;
}

export function BookkeepingLogo({ compact = false, large = false, bigger = false }: BookkeepingLogoProps) {
  if (large) {
    return (
      <img
        src={logo}
        alt="Bookkeeping"
        className="w-full aspect-square max-w-[280px] object-contain drop-shadow-xl"
      />
    );
  }
  return (
    <img
      src={logo}
      alt="Bookkeeping"
      className={compact ? `${bigger ? "w-11 h-11" : "w-10 h-10"} relative left-3 object-contain flex-shrink-0` : "w-20 h-20 object-contain drop-shadow-md"}
    />
  );
}
