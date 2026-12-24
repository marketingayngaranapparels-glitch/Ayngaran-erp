export const BRAND_LOGO_URL = '/assets/aistudio/ayngaran_logo_1bf2023c.jpeg';

export function BrandLogo({
  light = false,
  compact = false,
}: {
  light?: boolean;
  compact?: boolean;
}) {
  return (
    <div className="flex items-center gap-3 select-none">
      <img
        src={BRAND_LOGO_URL}
        alt="Ayngaran Apparels logo"
        className={`${compact ? 'w-8 h-8' : 'w-10 h-10'} rounded-full object-cover bg-white shrink-0 ${
          light ? 'ring-1 ring-white/25' : 'ring-1 ring-slate-200'
        }`}
      />
      {!compact && (
        <div className="min-w-0 leading-tight">
          <div
            className={`font-display text-sm font-bold tracking-tight whitespace-nowrap ${
              light ? 'text-white' : 'text-[#0F223D]'
            }`}
          >
            AYNGARAN APPARELS
          </div>
          <div
            className={`text-[11px] font-medium whitespace-nowrap ${
              light ? 'text-slate-300' : 'text-slate-500'
            }`}
          >
            Garment Manufacturing ERP
          </div>
        </div>
      )}
    </div>
  );
}
