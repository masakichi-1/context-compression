import type { SVGProps } from 'react';

/** The small line icons of the game (24 px grid, 1.6 stroke): one family, drawn for it. */
const PATHS = {
  horseshoe: 'M6.2 20.5C4 17.6 3 14.5 3 11.5a9 9 0 0 1 18 0c0 3-1 6.1-3.2 9h-3.6c1.1-2 1.8-4 1.8-6a4.2 4.2 0 0 0-8.4 0c0 2 .7 4 1.8 6z M7.5 9.2h.01 M16.5 9.2h.01 M5.2 13.5h.01 M18.8 13.5h.01',
  flag: 'M5.5 21.5V3.5 M5.5 4h12.5l-2.8 4 2.8 4H5.5',
  trophy: 'M8 3.5h8v6a4 4 0 0 1-8 0v-6z M8 5.5H4.2a3 3 0 0 0 3.6 4.3 M16 5.5h3.8a3 3 0 0 1-3.6 4.3 M12 13.5v3.5 M8.5 21h7 M10 17h4',
  stopwatch: 'M12 21a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15z M12 13.5V9.5 M9.5 3h5 M18.6 6.2l1.4-1.4',
  globe: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M3 12h18 M12 3c3.3 3.1 3.3 14.9 0 18 M12 3c-3.3 3.1-3.3 14.9 0 18',
  wrench: 'M14.6 6.1a4.2 4.2 0 0 0-5.7 5.4L3.2 17.2l3.6 3.6 5.7-5.7a4.2 4.2 0 0 0 5.4-5.7l-2.7 2.7-2.5-.6-.6-2.5z',
  helmet: 'M3.5 15a8.5 8.5 0 0 1 17 0v2.5h-17z M3.5 17.5H21 M13.5 7.2l6 .5',
  calendar: 'M4.5 5.5h15v14.5h-15z M4.5 10h15 M8.5 3.5v4 M15.5 3.5v4',
  chevron: 'M9 5.5l6.5 6.5L9 18.5',
  camera: 'M3.5 8h3.2l1.8-2.6h7l1.8 2.6h3.2v11.5h-17z M12 17a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
  star: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z',
  vibrate: 'M8 4.5h8v15H8z M3.5 8v8 M20.5 8v8 M11 17h2',
} as const;
export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 20, ...rest }: { name: IconName; size?: number } & Omit<SVGProps<SVGSVGElement>, 'name'>) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" {...rest}>
      <path d={PATHS[name]} />
    </svg>
  );
}
