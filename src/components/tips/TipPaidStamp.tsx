/** Same artwork and dimensions as the weekly attendance payment seal. */
export function TipPaidStamp() {
  return (
    <span className="flex shrink-0 items-center justify-center" data-tip-distribution-paid="true">
      {/* eslint-disable-next-line @next/next/no-img-element -- same local seal as WeekCard */}
      <img src="/sello/pagado.png" alt="PAGADO" className="pointer-events-none h-auto w-[32px] md:w-[40px]" />
    </span>
  );
}
