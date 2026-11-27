// The chipmunk: Chipmunk's mascot, drawn on a 32×32 box with its feet at
// (16, 30). Colours come from CSS variables so it suits both themes. The
// tail is its own group so it can wag in the air.

export const CHIPMUNK_SVG = `
<g class="tail">
  <path fill="var(--chip-body)" d="M12.5 24.5C6 25 2.2 19.6 3 13.6 3.8 7.4 9.6 4.6 12.2 8.6c1.7 2.6-.6 4.9-.2 8.3.3 2.6 1.9 4.4 3.4 5.9z"/>
  <path fill="none" stroke="var(--chip-dark)" stroke-width="1.1" stroke-linecap="round" d="M5.4 18.2C4.6 13.5 6.3 9.4 9.4 8.6"/>
</g>
<ellipse cx="16.5" cy="23.4" rx="7.4" ry="6.1" fill="var(--chip-body)"/>
<ellipse cx="18.6" cy="25.2" rx="4.2" ry="3.6" fill="var(--chip-light)"/>
<path fill="none" stroke="var(--chip-dark)" stroke-width="1.3" stroke-linecap="round" d="M10.6 20.4c2.2-2.4 5.6-3.2 8.6-2.2"/>
<path fill="none" stroke="var(--chip-light)" stroke-width="1" stroke-linecap="round" d="M11.4 22.2c2-1.9 4.8-2.6 7.4-1.8"/>
<path fill="none" stroke="var(--chip-dark)" stroke-width="1.3" stroke-linecap="round" d="M12.2 24c1.7-1.4 3.9-1.9 6-1.4"/>
<ellipse cx="20.3" cy="10.6" rx="1.7" ry="2.2" fill="var(--chip-dark)" transform="rotate(-18 20.3 10.6)"/>
<circle cx="22.4" cy="15.2" r="5.3" fill="var(--chip-body)"/>
<path fill="none" stroke="var(--chip-dark)" stroke-width="1" stroke-linecap="round" d="M19.4 12.6c1.4-.8 3-.9 4.6-.3"/>
<ellipse cx="24.1" cy="17.4" rx="2.9" ry="2.2" fill="var(--chip-light)"/>
<circle cx="23.6" cy="14.1" r="1.05" fill="var(--chip-dark)"/>
<circle cx="23.95" cy="13.75" r=".32" fill="#fff"/>
<circle cx="27.4" cy="16" r=".75" fill="var(--chip-dark)"/>
<g transform="translate(25.3 21.4) rotate(18)">
  <ellipse cx="0" cy="1.3" rx="1.5" ry="1.8" fill="#b8874f"/>
  <path d="M-1.9 .2c0-1.3 3.8-1.3 3.8 0z" fill="var(--chip-dark)"/>
</g>
<ellipse cx="13.6" cy="29.2" rx="2.2" ry="1" fill="var(--chip-dark)"/>
<ellipse cx="19.8" cy="29.2" rx="2.2" ry="1" fill="var(--chip-dark)"/>
`;

export function ChipmunkIcon({ className }: { className?: string }) {
  return <svg className={className} viewBox="0 0 32 32" aria-hidden="true" dangerouslySetInnerHTML={{ __html: CHIPMUNK_SVG }} />;
}
