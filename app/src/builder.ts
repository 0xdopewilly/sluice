import { Attribution } from 'ox/erc8021';

/* Sluice's X Layer Builder Code. It is added to the end of every transaction a wallet sends from this app, so X Layer can
   count what people do here. The contracts ignore it. Empty means no code yet, and nothing is added. */
const CODE: string = import.meta.env.VITE_BUILDER_CODE || '';
export const BUILDER_TAG = CODE ? Attribution.toDataSuffix({ codes: [CODE] }) : undefined;
