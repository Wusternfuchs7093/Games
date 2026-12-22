const svg = (body: string) =>
  `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const ICONS = {
  undo: svg('<path d="M8 5 4 9l4 4"/><path d="M4 9h9a6 6 0 0 1 0 12h-3"/>'),
  redo: svg('<path d="m16 5 4 4-4 4"/><path d="M20 9h-9a6 6 0 0 0 0 12h3"/>'),
  random: svg('<rect x="4" y="4" width="16" height="16" rx="5"/><path d="M8.8 8.8h.01M15.2 15.2h.01M15.2 8.8h.01M8.8 15.2h.01" stroke-width="3.2"/>'),
  night: svg('<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5Z"/>'),
  water: svg('<path d="M12 3.5s6.5 6.6 6.5 11A6.5 6.5 0 0 1 5.500 14.500c0-4.400 6.500-11 6.500-11Z"/>'),
  land: svg('<path d="M12 12.500c-3 0-5.500 2.600-5.500 5 0 1.700 1.300 2.500 2.700 2.500 1.200 0 1.800-.5 2.800-.5s1.600.5 2.800.5c1.400 0 2.700-.8 2.700-2.500 0-2.400-2.500-5-5.500-5Z"/><path d="M5 10.500h.01M9.500 5.500h.01M14.500 5.500h.01M19 10.500h.01" stroke-width="4"/>'),
  play: svg('<path d="M7 4.500v15l12-7.500z"/>'),
  close: svg('<path d="m6 6 12 12M18 6 6 18"/>'),
  trash: svg('<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  minus: svg('<path d="M5 12h14"/>'),
  body: svg('<path d="M3 13c2-6 9-7 13-3l5-3v9l-5-3c-4 4-11 5-13 0Z"/><path d="M7.500 11.500h.01" stroke-width="3"/>'),
  mouth: svg('<path d="M3 11c3-4 6-3 9-1.500C15 8 18 7 21 11c-2 5-5.500 7-9 7s-7-2-9-7Z"/><path d="M3 11h18"/>'),
  senses: svg('<path d="M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12Z"/><circle cx="12" cy="12" r="2.800"/>'),
  move: svg('<path d="M4 19C5 10 11 4 20 4c0 6-3 9-6 10 1 1 1 2 0 3-3 0-6 0-10 2Z"/><path d="M4 19 13 10"/>'),
  fight: svg('<path d="M4 20 8 5l4 10 3-8 5 13Z"/>'),
  special: svg('<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.500 2.500M15.500 15.500 18 18M18 6l-2.500 2.500M8.500 15.500 6 18"/><circle cx="12" cy="12" r="1.500"/>'),
  paint: svg('<path d="M12 3a9 9 0 1 0 0 18c1.700 0 2-1.200 1.500-2.300-.6-1.300.2-2.700 1.800-2.700H18a3 3 0 0 0 3-3c0-5.500-4-10-9-10Z"/><path d="M7.500 12h.01M10 7.700h.01M15 7.700h.01" stroke-width="3"/>'),
  dash: svg('<path d="M13 3 5 13.500h6L10 21l9-11h-6.500z"/>'),
  egg: svg('<path d="M12 3c3.500 0 6.500 5.500 6.500 10a6.500 6.500 0 0 1-13 0C5.500 8.500 8.500 3 12 3Z"/><path d="M9.500 13.500h.01M13.500 10h.01M14 16h.01" stroke-width="3"/>'),
  menu: svg('<path d="M8 5v14M16 5v14" stroke-width="3.200"/>'),
  heart: svg('<path d="M12 20S4 15 4 9.500A4.300 4.300 0 0 1 12 7a4.300 4.300 0 0 1 8 2.500C20 15 12 20 12 20Z" fill="currentColor"/>'),
  parade: svg('<circle cx="6" cy="8" r="2.500"/><circle cx="18" cy="8" r="2.500"/><circle cx="12" cy="15" r="2.500"/>'),
} as const;
