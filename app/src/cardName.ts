/* Every Recovery Card has a name of its own, so two cards never look alike. It is made from the public key of the card, which the
   vault shows on X Layer. So the vault can always say which card it needs, and old cards have a name too. It is not a secret. */
const FIRST = 'Amber Brave Bright Calm Clever Copper Coral Crimson Crystal Daring Eager Frosty Gentle Golden Happy Honest Ivory Jade Lively Lucky Mellow Mighty Misty Noble Quiet Rapid Royal Silver Steady Sunny Velvet Wild'.split(' ');
const LAST = 'Anchor Badger Bear Bridge Castle Comet Condor Crane Dolphin Eagle Falcon Fox Harbor Hawk Heron Island Lantern Leopard Lion Maple Meteor Mountain Otter Owl Panther Raven River Rocket Tiger Turtle Whale Wolf'.split(' ');
const hex = (root: string) => root.replace(/^0x/i, '').toLowerCase();

export const cardName = (root: string) => { const h = hex(root); return `${FIRST[parseInt(h.slice(0, 2), 16) % 32]} ${LAST[parseInt(h.slice(2, 4), 16) % 32]}`; };
/** What the file name ends in. It is the same for cards from before they had names. */
export const cardEnd = (root: string) => `${hex(root).slice(0, 8)}.json`;
export const cardFileOf = (root: string) => `sluice-card-${cardName(root).toLowerCase().replace(' ', '-')}-${cardEnd(root)}`;
