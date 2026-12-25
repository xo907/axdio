/* Axdio — The planet: a pose, as a sheet of numbers. Every motion fills one in; body.js turns it into bones for whoever it is, so a
   pose fits all builds. All zeros but what stand() sets is somebody standing straight.
   Lengths are metres for someone of average build, angles radians. Positive: forward, to one's own left, up. */
/* The whole of them: moved by RX, RY, RZ, turned by TURN, squashed by SQ (stretched below 0). Hips: moved by PX, PY, PZ from where they stand,
   bent (PIT), turned (YAW), tipped (TIP). Spine and chest together: SX, SY, SZ; the chest alone: CX, CY, CZ; BR breath. Head: HX (down), HY, HZ,
   and ST: how much it stays level while the body moves (0 to 1). */
export const RX = 0, RY = 1, RZ = 2, TURN = 3, SQ = 4, PX = 5, PY = 6, PZ = 7, PIT = 8, YAW = 9, TIP = 10, SX = 11, SY = 12, SZ = 13, CX = 14, CY = 15, CZ = 16, BR = 17, HX = 18, HY = 19, HZ = 20, ST = 21;
/* An arm (AL + FWD ...): FWD swung forward (hanging arms; 3.14 is up), OUT raised to the side (0 hangs, 1.57 level, 3.14 up), TW the upper arm turned out,
   EL elbow bent, WF wrist bent towards the palm, WD towards the thumb, WR palm turned up, GR fingers closed (0 to 1; below 0 stretched), TH thumb in, UP and FO shoulder up and
   forward. IK: how much the palm goes to a point instead (IX, IY, IZ in the space SP), SW: elbow swung up from where it would hang. HW: how much the hand is turned
   so that its palm looks along PX.. (MX, MY, MZ) and its fingers along (NX, NY, NZ) of the same space. */
export const AL = 22, AR = 46, FWD = 0, OUT = 1, TW = 2, EL = 3, WF = 4, WD = 5, WR = 6, GR = 7, TH = 8, UP = 9, FO = 10, IK = 11, IX = 12, IY = 13, IZ = 14, SW = 15, SP = 16, HW = 17, MX = 18, MY = 19, MZ = 20, NX = 21, NY = 22, NZ = 23;
/* A leg (LL + LX ...): the foot moved by LX, LY (up), LZ from where it stands, LP on tiptoe (below 0: on the heel), LW turned, LT tipped, TO toes bent up,
   KN knee out. HS: how much the foot goes with the hips (0: it stays on the ground). FK 1: the leg is bent by angles instead: TF thigh forward, TA out, TT turned out,
   KB knee bent; LP and LW are the ankle's then. */
export const LL = 70, LR = 84, LX = 0, LY = 1, LZ = 2, LP = 3, LW = 4, LT = 5, TO = 6, KN = 7, HS = 8, FK = 9, TF = 10, TA = 11, TT = 12, KB = 13;
/* The whole of them tilted: RP forward, RT over to the left, about a point RH up between the feet (0) and the hips (1). For swimming, flying, lying, riding. */
export const RP = 98, RT = 99, RH = 100;
export const SIZE = 101;
// Spaces for a hand to go to: the person (floor under them), hips, chest, head (as in who.js: metres for an average head), own thigh, the other hand, the same without anybody's size (metres).
export const ROOT = 0, HIPS = 1, CHEST = 2, HEAD = 3, THIGH = 4, OTHER = 5, WORLD = 6;

export const sheet = () => new Float64Array(SIZE);
// Standing, arms hanging loosely.
export function stand(o) { o.fill(0); o[PY] = -.012; o[ST] = .5; for (const a of BOTH) { o[a + OUT] = .2; o[a + EL] = .28; o[a + GR] = .3; o[a + TH] = .2; o[a + FWD] = .04; } o[LL + LW] = .16; o[LR + LW] = -.16; return o; }
const BOTH = [AL, AR], LEGS = [LL, LR]; export { BOTH, LEGS };
export function arm(o, a, fwd, out, tw = 0, el = 0) { o[a + FWD] = fwd; o[a + OUT] = out; o[a + TW] = tw; o[a + EL] = el; }
export function arms(o, fwd, out, tw = 0, el = 0) { arm(o, AL, fwd, out, tw, el); arm(o, AR, fwd, out, tw, el); }
export function wrist(o, a, flex, side = 0, roll = 0) { o[a + WF] = flex; o[a + WD] = side; o[a + WR] = roll; }
export function grip(o, a, g, t = g) { o[a + GR] = g; o[a + TH] = t; }
// The palm at a point of a space; elbow: how far the elbow is lifted.
export function reach(o, a, sp, x, y, z, elbow = 0, k = 1) { o[a + IK] = k; o[a + SP] = sp; o[a + IX] = x; o[a + IY] = y; o[a + IZ] = z; o[a + SW] = elbow; }
// Where its palm looks and its fingers point.
export function palm(o, a, mx, my, mz, nx, ny, nz, k = 1) { o[a + HW] = k; o[a + MX] = mx; o[a + MY] = my; o[a + MZ] = mz; o[a + NX] = nx; o[a + NY] = ny; o[a + NZ] = nz; }
export function leg(o, l, fwd, out, knee, ankle = 0, turn = 0) { o[l + FK] = 1; o[l + TF] = fwd; o[l + TA] = out; o[l + KB] = knee; o[l + LP] = ankle; o[l + TT] = turn; o[l + LW] = 0; }
export function foot(o, l, x, y, z, pitch = 0, yaw = o[l + LW]) { o[l + FK] = 0; o[l + LX] = x; o[l + LY] = y; o[l + LZ] = z; o[l + LP] = pitch; o[l + LW] = yaw; }
// k of b's arm over a's.
export function mixArm(o, a, b, k) { if (k <= 0) return; if (k >= 1) { for (let i = a; i < a + 24; i++) o[i] = b[i]; return; } if (o[a + SP] !== b[a + SP] || o[a + HW] === 0 !== (b[a + HW] === 0)) { if (k < .5) return; for (let i = a; i < a + 24; i++) o[i] = b[i]; return; } for (let i = a; i < a + 24; i++) o[i] += (b[i] - o[i]) * k; }
// The same the other way round, as in a mirror: left-handed, or with the other foot in front.
export function mirror(o) { for (const i of FLIP) o[i] = -o[i]; for (let i = 0; i < 24; i++) { const a = o[AL + i]; o[AL + i] = o[AR + i]; o[AR + i] = a; } for (let i = 0; i < 14; i++) { const a = o[LL + i]; o[LL + i] = o[LR + i]; o[LR + i] = a; } for (const a of BOTH) { if (o[a + SP] !== THIGH) o[a + IX] = -o[a + IX]; o[a + MX] = -o[a + MX]; o[a + NX] = -o[a + NX]; } for (const l of LEGS) { o[l + LX] = -o[l + LX]; o[l + LW] = -o[l + LW]; o[l + LT] = -o[l + LT]; } }
const FLIP = [RX, TURN, PX, YAW, TIP, SY, SZ, CY, CZ, HY, HZ, RT];
// Bends the trunk to the left and forward as the whole person sees it, however far the hips are turned.
export function lean(o, left, fwd) { const c = Math.cos(o[YAW]), n = Math.sin(o[YAW]); o[SX] += fwd * c + left * n; o[SZ] += left * c - fwd * n; }
