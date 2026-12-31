import { useState } from 'react';

/* Saves the Recovery Card as a 3D picture. The picture holds no secret, so it is
   not a backup and it never counts as saving the card. The 3D code is fetched on
   the first press. */
export function CardPicture({ className }: { className?: string }) {
  const [state, setState] = useState<'idle' | 'busy' | 'saved' | 'failed'>('idle');
  async function make() {
    setState('busy');
    try {
      const { cardPicture } = await import('../three/cardPicture');
      const url = URL.createObjectURL(await cardPicture()), a = document.createElement('a');
      a.href = url; a.download = 'sluice-card-3d.png'; document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setState('saved');
    } catch { setState('failed'); }
  }
  return (
    <>
      <button type="button" className={className} onClick={make} disabled={state === 'busy'}>{state === 'busy' ? 'Making the picture' : state === 'saved' ? 'Save another 3D picture' : 'Save a 3D picture'}</button>
      {state === 'failed' && <span role="alert">This browser could not draw the picture. Your card file is not affected.</span>}
    </>
  );
}
