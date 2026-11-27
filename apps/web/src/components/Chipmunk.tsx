// The chipmunk: Chipmunk's mascot is the "forager" illustration in
// public/chipmunk-forager.svg (256×256, holding an acorn, facing right).
// It has a cream outline, so one drawing suits both themes. It is always
// shown as an <img>: the SVG uses ids for its shapes, and several inline
// copies on one page would clash. Its feet are at about (0.54, 0.88) of
// the box; the loader (.critter img in styles.css) stands it there.

export const CHIPMUNK_URL = `${import.meta.env.BASE_URL}chipmunk-forager.svg`;

export function ChipmunkIcon({ className }: { className?: string }) {
  return <img className={`chipmunk${className ? ` ${className}` : ""}`} src={CHIPMUNK_URL} alt="" aria-hidden="true" draggable={false} />;
}
