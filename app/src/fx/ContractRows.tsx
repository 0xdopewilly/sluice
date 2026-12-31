import { scan } from '../site';
import { CopyButton } from './CopyButton';
import './ContractRows.css';

/* Contract addresses as rows. The row under the hand fills with ink and its
   arrow opens into a word. After the Kites clip "Download list row that
   expands on hover" by @arty_xx. */
export type ContractRow = { name: string; note: string; addr: string; scan?: boolean };
export function ContractRows({ rows }: { rows: ContractRow[] }) {
  return (
    <ul className="fx-rows">
      {rows.map((r) => (
        <li key={r.addr}>
          <div className="fx-rows-name"><strong>{r.name}</strong><span>{r.note}</span></div>
          <code>{r.addr}</code>
          <div className="fx-rows-do">
            <CopyButton text={r.addr} what={`the ${r.name} address`} />
            {r.scan !== false && <a href={scan(r.addr)} target="_blank" rel="noreferrer" aria-label={`Open the ${r.name} in the explorer`}><span aria-hidden="true">Explorer</span><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5.5 10.5l5-5M6.5 5.5h4v4" /></svg></a>}
          </div>
        </li>
      ))}
    </ul>
  );
}
