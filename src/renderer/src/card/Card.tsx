import type { Bridge } from '../../../shared/ipc';
import { BridgeProvider, useApp } from '../bridge/useApp';
import { strings } from '../strings';

export function Card() {
  const { snapshot, api } = useApp();
  const c = snapshot?.countdown ?? null;
  if (!c) return <div className="accept-card accept-card-idle" />;
  const t = strings.card;
  const sec = Math.ceil(c.remainingMs / 1000);
  return (
    <div className="accept-card" role="region" aria-label={t.region}>
      <div className="accept-card-title">{t.title}</div>
      {c.cancelled ? (
        <p className="accept-card-msg" role="status">
          {t.cancelled}
        </p>
      ) : (
        <>
          <p className="accept-card-msg" role="status">
            {t.accepting}
          </p>
          <div className="accept-card-time" aria-live="off">
            {sec > 0 ? t.remaining(sec) : t.acceptingNow}
          </div>
          <button type="button" className="btn btn-danger" onClick={() => void api.cancelAccept()}>
            {t.cancel}
          </button>
        </>
      )}
    </div>
  );
}

export function CardApp({ bridge }: { bridge: Bridge }) {
  return (
    <BridgeProvider bridge={bridge}>
      <Card />
    </BridgeProvider>
  );
}
