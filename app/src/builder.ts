import { Attribution } from 'ox/erc8021';

/* Sluice's X Layer Builder Code. It is added to the end of every transaction a wallet sends from this app, so X Layer can
   count what people do here. The contracts ignore it. It is an NFT on X Layer (0xd6c426f9c077358735622ae5a83468dc0510823b), so anyone can look up who owns it. */
export const BUILDER_CODE = '877mbm5u5st8lpla';
export const BUILDER_TAG = Attribution.toDataSuffix({ codes: [BUILDER_CODE] });
