// Welcome screen shown before the login page.
// The pictures already contain the "GET STARTED" button, so an invisible
// button is placed exactly over it. Wide screens get the landscape picture,
// tall screens (phones) get the portrait one. The picture always fills the
// screen; on screens with a different shape the edges are trimmed a little.

interface WelcomePageProps {
  onGetStarted: () => void;
}

// Position of the drawn button inside each picture, in % of the picture.
const PICTURES = {
  wide: { src: "/welcome-wide.jpg", ratio: 1672 / 941, button: { left: 40, top: 68.5, width: 20, height: 9.5 } },
  tall: { src: "/welcome-tall.jpg", ratio: 941 / 1671, button: { left: 27.5, top: 46.8, width: 45.5, height: 6.8 } },
};

const css = `
.sp-welcome { position: fixed; inset: 0; overflow: hidden; background: #1e3a8a; }
.sp-welcome__frame { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); }
.sp-welcome__frame img { display: block; width: 100%; height: 100%; user-select: none; -webkit-user-drag: none; }
.sp-welcome__frame--wide {
  width: max(100vw, calc(100dvh * ${PICTURES.wide.ratio}));
  height: max(100dvh, calc(100vw / ${PICTURES.wide.ratio}));
}
.sp-welcome__frame--tall {
  display: none;
  width: max(100vw, calc(100dvh * ${PICTURES.tall.ratio}));
  height: max(100dvh, calc(100vw / ${PICTURES.tall.ratio}));
}
@media (max-aspect-ratio: 1/1) {
  .sp-welcome__frame--wide { display: none; }
  .sp-welcome__frame--tall { display: block; }
}
.sp-welcome__start {
  position: absolute; border: 0; background: transparent; cursor: pointer; border-radius: 999px;
}
.sp-welcome__start:hover { background: rgba(255, 255, 255, 0.12); }
.sp-welcome__start:focus-visible { outline: 3px solid #fbbf24; outline-offset: 3px; }
`;

function Frame({ kind, onGetStarted }: { kind: "wide" | "tall"; onGetStarted: () => void }) {
  const p = PICTURES[kind];
  return (
    <div className={`sp-welcome__frame sp-welcome__frame--${kind}`}>
      <img src={p.src} alt="Welcome to the Department of Computer Studies Sportfest. One department. One team. One win." />
      <button
        type="button"
        className="sp-welcome__start"
        aria-label="Get started"
        onClick={onGetStarted}
        style={{
          left: `${p.button.left}%`,
          top: `${p.button.top}%`,
          width: `${p.button.width}%`,
          height: `${p.button.height}%`,
        }}
      />
    </div>
  );
}

export function WelcomePage({ onGetStarted }: WelcomePageProps) {
  return (
    <div className="sp-welcome">
      <style>{css}</style>
      <Frame kind="wide" onGetStarted={onGetStarted} />
      <Frame kind="tall" onGetStarted={onGetStarted} />
    </div>
  );
}
