import { strings } from '../strings';

export function RiskNotice() {
  return (
    <div className="notice risk-notice" role="note" aria-label={strings.risk.region}>
      <p>{strings.risk.body}</p>
      <p className="risk-line">{strings.risk.notEndorsed}</p>
    </div>
  );
}
