/**
 * World layout of the lease bench, shared by build.ts (which draws every part at its rest pose)
 * and model.ts (which moves parts by world offsets from that rest pose). Plain numbers only:
 * no kit import, so the browser bundle can use it.
 *
 * World units are about 1 px of the real bench: x to the right (node 1 at -x, node 2 at +x),
 * y toward the viewer (lock server at the back, the log printer and its paper at the front), z up.
 */

/** The two nodes, in the order the spec's `Nodes = {n1, n2}` prints them. */
export const NODES = ["n1", "n2"] as const;
export type NodeId = (typeof NODES)[number];

/** Centre line (x) of each node's console and of its track. Identical consoles, translated. */
export const NODE_X: Readonly<Record<NodeId, number>> = { n1: -54, n2: 54 };

/** Height of the track bed's top; cartridges ride on it. */
export const BED_TOP = 14;

/** Cartridge length along the track (y) and its rest (cradle) centre. */
export const CART_LEN = 20;
export const CRADLE_Y = -40;

/**
 * Cartridge offsets along the track from the cradle, by `pc[n]`:
 * idle, leased: cradle · writing: the MIDDLE of the track · done: docked on the printer's inlet deck ·
 * rejected (fixed spec): stopped short of the shutter, then slid sideways into the node's reject pocket.
 */
export const MID_DY = 34;
export const STOP_DY = 58;
export const DOCK_DY = 82;
/** Sideways slide from the track into the reject pocket: inward, between the two tracks (+x for node 1, -x for node 2). */
export const POCKET_DX = 26;
export const POCKET_SIDE: Readonly<Record<NodeId, -1 | 1>> = { n1: 1, n2: -1 };

/** Lease timer: one tick of the clock moves the cursor this far along x; the rail is ruled 0 to CLOCK_MAX. */
export const CLOCK_STEP = 16;
export const CLOCK_MAX = 4;

/** Holder register on the lock server: the slider sits left (n1), centre (none) or right (n2). */
export const HOLDER_SHIFT = 14;

/** A ticket rises this far out of its node's clip once the node has been given a token. */
export const TICKET_RISE = 12;

/** The gate's shutter blade drops this far, from inside its head to the inlet. */
export const SHUTTER_DROP = 15.5;

/** One feed of the log printer's paper (one printed row): the strip rises out of the printer's top, so rows read top to bottom in the order storage applied them. */
export const NOTCH = 17;
/** Rows of the paper strip that can carry a printed token (storage holds at most one write per node). */
export const ROWS = 2;

/** Largest single digit a window can show. */
export const DIGIT_MAX = 9;
