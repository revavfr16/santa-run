import { useEffect, useRef, useState } from 'react';
import { DONATE_URL, INSTAGRAM_URL } from '../config';
import { ROUTES_FINAL, formatDuration, formatLongDay, formatTime } from '../lib/schedule';

function headline({ phase, run, next, now, santa, roadName, unreachable }) {
  switch (phase) {
    case 'live':
      if (!santa && unreachable) return ["We can't reach Santa's tracker right now", 'This page keeps trying on its own.'];
      if (!santa) return ['Santa is getting ready to roll', 'He appears on the map as soon as the engine pulls out.'];
      return [roadName ? `Santa is on ${roadName}` : 'Santa is out on the route', null];
    case 'paused':
      return ['Santa is taking a short break', "He'll be back on the route soon."];
    case 'hold':
      return ["Santa isn't on the road right now", 'Check back in a little while.'];
    case 'done':
      return [
        "That's all for tonight",
        next ? `Santa rides again ${formatLongDay(next.startAt)}.` : 'Thanks for coming out. See you next December.',
      ];
    case 'over':
      return ["Santa's back at the North Pole", 'Thanks for coming out. See you next December.'];
    default: {
      const untilStart = run.startAt - now;
      if (untilStart < 12 * 3600000) {
        return [
          `Santa leaves the firehouse at ${formatTime(run.startAt)}`,
          `That's in ${formatDuration(untilStart)}. This page follows him on its own.`,
        ];
      }
      return [
        `Santa rides ${formatLongDay(run.startAt)}`,
        `He leaves the firehouse at ${formatTime(run.startAt)}. Follow him here live.`,
      ];
    }
  }
}

const Boot = () => (
  <svg className="boot" viewBox="0 0 32 32" aria-hidden="true">
    <path d="M9 3h11v13.500l6.200 2.700a4 4 0 0 1 2.300 3.600V25H7.500L9 16z" />
    <rect className="boot-band" x="9" y="6.500" width="11" height="3.200" />
    <rect x="6.500" y="26" width="23" height="3.200" rx="1.200" />
  </svg>
);

/** The donation button: the firefighter's boot, passed around for change. */
const FillTheBoot = () => (
  <a className="btn btn-boot" href={DONATE_URL} target="_blank" rel="noopener noreferrer">
    <Boot />
    <span>
      <strong>Fill the boot</strong>
      <small>Donate to Reva VFR</small>
    </span>
  </a>
);

function where(night) {
  const road = night.road ? (night.road.near ? `${night.road.name} near ${night.road.near}` : night.road.name) : null;
  if (night.state === 'passed') return road ? `He came by on ${road}. Hope you got a wave!` : 'Hope you got a wave!';
  const place = road || 'The closest spot on the route';
  return night.distance ? `${place}, ${night.distance}` : place;
}

const sentence = (night) => night.when[0].toUpperCase() + night.when.slice(1);

const WHEN = {
  passed: () => 'Santa has passed',
  here: () => 'Almost here. Head outside!',
  close: sentence,
  planned: sentence,
};

/** The card over the bottom of the map: where Santa is, and when he reaches you. */
export default function Card({
  cardRef,
  phase,
  run,
  next,
  now,
  santa,
  roadName,
  unreachable, // the tracker isn't answering
  staleFor,
  hasPin,
  nights, // from describeNights, each with a `road` once it has been looked up
  viewRunId,
  onViewNight,
  asking, // null | 'locating' | 'picking'
  note,
  onAsk,
  onMove,
  onRemove,
  onCancel,
}) {
  // How much of the card shows on a phone: just its top, the usual amount, or all of it.
  const [detent, setDetent] = useState('peek'); // 'min' | 'peek' | 'open'
  const open = detent === 'open';
  const raise = () => setDetent((at) => (at === 'min' ? 'peek' : 'open'));
  const lower = () => setDetent((at) => (at === 'open' ? 'peek' : 'min'));
  const [shared, setShared] = useState(false);
  const topRef = useRef(null);
  const detentNow = useRef(detent);
  detentNow.current = detent;
  const [title, detail] = headline({ phase, run, next, now, santa, roadName, unreachable });
  const passed = nights.some((night) => night.tonight && night.state === 'passed');
  const askForDonation = phase === 'done' || phase === 'over' || passed;
  // The flyer greets people before and after the run; it steps aside once they have a pin.
  const showArt = ['before', 'done', 'over'].includes(phase) && !asking && !hasPin;

  // Get out of the way of the map while someone is placing a pin.
  useEffect(() => {
    if (asking === 'picking') setDetent('peek');
  }, [asking]);

  const share = async () => {
    const url = window.location.origin + window.location.pathname;
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Reva Fire & Rescue Santa Run', text: 'Follow Santa on the fire engine', url });
      } catch {
        // Closed the share sheet; nothing to do.
      }
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      setShared(true);
      setTimeout(() => setShared(false), 2500);
    } catch {
      window.prompt('Copy this link', url);
    }
  };

  // Dragging the top of the card up or down opens or closes it. The card
  // follows the finger, and the browser is kept from treating the drag as
  // its own gesture (on a phone, a pull down would reload the page).
  useEffect(() => {
    const top = topRef.current;
    const card = cardRef.current;
    if (!top || !card) return undefined;
    let from = null;
    const settle = () => {
      card.style.transform = '';
      requestAnimationFrame(() => {
        card.style.transition = '';
      });
    };
    const start = (event) => {
      from = event.touches[0].clientY;
      card.style.transition = 'none';
    };
    const move = (event) => {
      if (from == null) return;
      event.preventDefault();
      const moved = event.touches[0].clientY - from;
      // Down, it comes with the finger. Up, or down when already minimised,
      // there is nothing more to reveal until release, so it only gives a little.
      const free = moved > 0 && detentNow.current !== 'min';
      card.style.transform = `translateY(${free ? moved : moved / 4}px)`;
    };
    const end = (event) => {
      if (from == null) return;
      const moved = event.changedTouches[0].clientY - from;
      from = null;
      const changes = moved < -24 ? detentNow.current !== 'open' : moved > 24 && detentNow.current !== 'min';
      // Snap straight to a new position; ease back to the old one.
      if (!changes) card.style.transition = '';
      if (moved < -24) setDetent((at) => (at === 'min' ? 'peek' : 'open'));
      if (moved > 24) setDetent((at) => (at === 'open' ? 'peek' : 'min'));
      settle();
    };
    const cancel = () => {
      from = null;
      card.style.transition = '';
      settle();
    };
    top.addEventListener('touchstart', start, { passive: true });
    top.addEventListener('touchmove', move, { passive: false });
    top.addEventListener('touchend', end);
    top.addEventListener('touchcancel', cancel);
    return () => {
      top.removeEventListener('touchstart', start);
      top.removeEventListener('touchmove', move);
      top.removeEventListener('touchend', end);
      top.removeEventListener('touchcancel', cancel);
    };
  }, [cardRef]);

  return (
    <main ref={cardRef} className={`card is-${detent}`}>
      <div className="card-top" ref={topRef}>
        <button
          type="button"
          className="card-handle"
          aria-expanded={open}
          aria-controls="card-more"
          onClick={open ? lower : raise}
        >
          <span className="visually-hidden">{open ? 'Show less' : detent === 'min' ? 'Show the card' : 'Show more'}</span>
        </button>

        {showArt && (
          <img
            className={`card-art${phase === 'before' ? '' : ' card-art-wide'}`}
            src="/flyer-header.jpg"
            width="1000"
            height="478"
            alt="Santa waving from the top of a Reva Volunteer Fire and Rescue engine"
          />
        )}

        <div className="status" aria-live="polite">
          <h1 className="status-title">{title}</h1>
          {detail && <p>{detail}</p>}
          {phase === 'live' && santa && staleFor > 90000 && (
            <p className="fine">Last seen {formatDuration(staleFor)} ago. Waiting for a signal.</p>
          )}
        </div>
      </div>

      {asking === 'picking' ? (
        <div className="ask">
          <p className="ask-prompt">Tap the map where you'll watch for Santa.</p>
          {note && <p className="fine">{note}</p>}
          <button type="button" className="btn" onClick={onCancel}>
            Cancel
          </button>
        </div>
      ) : hasPin ? (
        nights.length > 0 && (
          <ul className="nights">
            {nights.map((night) => (
              <li key={night.id}>
                <button
                  type="button"
                  className="night"
                  aria-pressed={night.id === viewRunId}
                  onClick={() => onViewNight(night.id)}
                >
                  <span className="night-day">{night.tonight ? 'Tonight' : night.day}</span>
                  <span className="night-when">{WHEN[night.state](night)}</span>
                  <span className="night-where">{where(night)}</span>
                </button>
              </li>
            ))}
          </ul>
        )
      ) : (
        phase !== 'over' && (
          <button type="button" className="btn btn-primary" disabled={asking === 'locating'} onClick={onAsk}>
            {asking === 'locating' ? 'Finding you…' : 'When will he reach me?'}
          </button>
        )
      )}

      {askForDonation && (
        <p className="boot-ask">Santa rides with your volunteers. Help keep the engines rolling.</p>
      )}
      <div className="row row-actions">
        <FillTheBoot />
        <button type="button" className="btn" onClick={share}>
          {shared ? 'Link copied' : 'Share this page'}
        </button>
      </div>

      <div className="card-more" id="card-more">
        {hasPin && !asking && (
          <div className="row">
            <button type="button" className="btn" onClick={onMove}>
              Move my pin
            </button>
            <button type="button" className="btn" onClick={onRemove}>
              Remove my pin
            </button>
          </div>
        )}
        <p className="fine">
          {['live', 'paused', 'before', 'hold'].includes(phase)
            ? 'Listen for sirens and music, then come out to the road. Times are estimates, and weather can slow Santa down.'
            : 'Your volunteers at Reva Fire & Rescue wish you a merry Christmas.'}
          {!ROUTES_FINAL && ' Routes and times may still change.'}
          {hasPin && ' Your pin stays on your phone.'}
        </p>
        <p className="fine">
          <a href={INSTAGRAM_URL} target="_blank" rel="noopener noreferrer">
            Reva Fire &amp; Rescue on Instagram
          </a>
        </p>
      </div>
    </main>
  );
}
