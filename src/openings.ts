// Opening trainer data: 10 openings (5 per colour), 3 lines each.
// Moves are SAN from the starting position. `notes` maps a ply index
// (0-based half-move) to a one-line explanation shown when that move
// is the one to play or has just been played by the opponent.

export interface OpeningLine {
  name: string;
  moves: string[];
  notes: Record<number, string>;
}

export interface Opening {
  id: string;
  name: string;
  eco: string;
  color: "w" | "b";
  plan: string;
  /** Common deviations / traps and what to do about them. */
  sidelines: string[];
  lines: OpeningLine[];
}

const L = (name: string, moves: string, notes: Record<number, string> = {}): OpeningLine => ({
  name,
  moves: moves.split(" "),
  notes,
});

export const OPENINGS: Opening[] = [
  {
    id: "italian", name: "Italian Game", eco: "C50", color: "w",
    plan: "Develop quickly, castle, build a centre with c3 and d4, and aim pieces at f7.",
    sidelines: [
      "3...Nf6 is the Two Knights Defense — practice that line; don't grab on f7 without preparation.",
      "3...Be7 (Hungarian) is passive: play c3 and d4 and take the centre.",
      "If Black plays ...d6 and ...a6 early, Bb3 keeps the bishop safe from ...Na5 ideas.",
    ],
    lines: [
      L("Giuoco Piano (quiet main line)", "e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3 a6 Bb3 Ba7 O-O d6 Re1 O-O h3 h6 Nbd2 Re8",
        { 4: "Bc4 eyes f7, the weakest square near Black's king.", 6: "c3 prepares d4 to build a big centre.", 8: "d3 keeps it solid; the centre opens later on your terms.", 10: "Bb3 sidesteps ...Na5 and keeps the f7 pressure.", 12: "Castle early — king safety before opening the centre.", 16: "h3 stops ...Bg4 pins and prepares g4 ideas later." }),
      L("Evans Gambit", "e4 e5 Nf3 Nc6 Bc4 Bc5 b4 Bxb4 c3 Ba5 d4 exd4 O-O d6 cxd4 Bb6 Nc3 Nf6",
        { 6: "b4! Sacrifice a pawn to gain tempo and open lines.", 8: "c3 hits the bishop and prepares d4.", 10: "d4 strikes the centre while Black is undeveloped.", 12: "Castle and let the open lines do the work.", 16: "Nc3 develops with pressure; you have compensation for the pawn." }),
      L("Two Knights Defense", "e4 e5 Nf3 Nc6 Bc4 Nf6 d3 Bc5 c3 O-O O-O d6 Bb3 a6 Re1 Ba7",
        { 6: "d3 avoids the sharp Fried Liver lines and keeps an edge.", 8: "c3 again prepares d4.", 12: "Bb3 keeps the bishop on the a2-g8 diagonal." }),
    ],
  },
  {
    id: "ruy-lopez", name: "Ruy Lopez", eco: "C60", color: "w",
    plan: "Pressure e5 with Bb5, castle, then build with c3 and d4. A long squeeze, not a quick attack.",
    sidelines: [
      "3...f5 is the Schliemann: stay calm with Nc3 and d3; don't grab pawns greedily.",
      "3...d6 (Steinitz) is solid but passive — c3 and d4 gives you the centre.",
      "Watch for ...Nd4 tricks hitting your bishop and knight when you play d4.",
    ],
    lines: [
      L("Morphy Defense (main line)", "e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O h3 Nb8",
        { 4: "Bb5 pressures the knight defending e5.", 6: "Ba4 keeps the pressure after ...a6 asks the question.", 8: "Castle; e4 is safe because ...Nxe4 runs into Re1 tactics.", 10: "Re1 defends e4 and prepares c3-d4.", 14: "c3 prepares d4, the central break you want.", 16: "h3 prevents ...Bg4 pinning your knight." }),
      L("Berlin Defense", "e4 e5 Nf3 Nc6 Bb5 Nf6 O-O Nxe4 d4 Nd6 Bxc6 dxc6 dxe5 Nf5 Qxd8+ Kxd8 Nc3 Ke8",
        { 8: "d4! Open the centre while Black's king is in the middle.", 10: "Bxc6 damages Black's pawns before recapturing.", 12: "dxe5 wins back the pawn with the better structure.", 16: "Queens off: you have the better endgame, Black has the bishop pair." }),
      L("Exchange Variation", "e4 e5 Nf3 Nc6 Bb5 a6 Bxc6 dxc6 O-O f6 d4 exd4 Nxd4 c5 Ne2 Qxd1 Rxd1",
        { 6: "Bxc6 gives Black doubled pawns — your long-term target.", 10: "d4 opens the position for your healthier structure.", 14: "Ne2 reroutes; the endgame favours White's pawn majority." }),
    ],
  },
  {
    id: "london", name: "London System", eco: "D02", color: "w",
    plan: "Same setup almost every game: Bf4, e3, Nf3, c3, Bd3, castle. Solid, with kingside attacking chances.",
    sidelines: [
      "Early ...Qb6 hits b2 — defend with Qc1 or b3, don't panic.",
      "If Black plays ...c5 and ...Qb6 together, cxd4 ideas need care; keep the pyramid intact.",
      "...Nh5 attacks your bishop: Bg3 or Bg5 keeps it active; trading is fine if ...Nxg3 opens your h-file.",
    ],
    lines: [
      L("Main line vs ...d5", "d4 d5 Bf4 Nf6 e3 e6 Nf3 c5 c3 Nc6 Nbd2 Bd6 Bg3 O-O Bd3 b6",
        { 2: "Bf4 develops the bishop before e3 locks it in.", 4: "e3 builds the pyramid and frees the kingside bishop.", 8: "c3 supports d4 — the London pawn triangle.", 12: "Bg3 keeps the bishop; trading on d6 would help Black.", 14: "Bd3 aims at h7, the classic London target." }),
      L("Vs King's Indian setup", "d4 Nf6 Bf4 g6 e3 Bg7 Nf3 O-O Be2 d6 h3 c5 c3 Nc6 O-O b6",
        { 8: "Be2 (not Bd3) because ...e5 tactics hit a bishop on d3 here.", 10: "h3 stops ...Nh5 kicking your bishop with tempo.", 12: "c3 holds the centre against ...c5 pressure." }),
      L("Vs Dutch Defense", "d4 f5 Bf4 Nf6 e3 e6 Nf3 d5 Bd3 Bd6 Bxd6 cxd6 c4 O-O Nc3 Nc6",
        { 10: "Trade bishops: Black's Dutch bishop was their best piece.", 12: "c4 challenges d5 and opens lines for your pieces." }),
    ],
  },
  {
    id: "queens-gambit", name: "Queen's Gambit", eco: "D06", color: "w",
    plan: "Offer the c-pawn to deflect Black's d-pawn, then dominate the centre with e4.",
    sidelines: [
      "2...c6 is the Slav and 2...e6 the Queen's Gambit Declined — both are lines here.",
      "If Black grabs and tries to hold c4 with ...b5, attack with a4 — don't let them keep it for free.",
      "2...Nc6 (Chigorin) is unusual: cxd5 and e4 gives you a strong centre.",
    ],
    lines: [
      L("Declined (QGD main line)", "d4 d5 c4 e6 Nc3 Nf6 Bg5 Be7 e3 O-O Nf3 h6 Bh4 b6 cxd5 Nxd5 Bxe7 Qxe7",
        { 4: "c4 challenges d5 — the gambit offer.", 8: "Bg5 pins the knight and pressures the centre.", 10: "e3 frees your bishop and prepares to recapture on c4 if needed.", 16: "cxd5 opens lines; the minority attack with b4-b5 comes next." }),
      L("Accepted (QGA)", "d4 d5 c4 dxc4 Nf3 Nf6 e3 e6 Bxc4 c5 O-O a6 Qe2 b5 Bb3 Bb7",
        { 6: "Nf3 first — recover c4 later, develop now.", 10: "Bxc4 regains the pawn with a lead in development.", 14: "Qe2 prepares Rd1 and e4, the central break." }),
      L("Slav Defense", "d4 d5 c4 c6 Nf3 Nf6 Nc3 dxc4 a4 Bf5 e3 e6 Bxc4 Bb4 O-O O-O Qe2 Nbd7",
        { 10: "a4 stops ...b5 holding the pawn.", 14: "Bxc4 with development; e4 is coming." }),
    ],
  },
  {
    id: "vienna", name: "Vienna Game", eco: "C25", color: "w",
    plan: "Nc3 first, then f4 to rip open the centre — a King's Gambit with better development.",
    sidelines: [
      "2...Bc5: play Nf3 and d3, Italian-style, or the sharp f4 lines.",
      "2...Nf6 3.f4 d5 is the main test — that's the Vienna Gambit line here.",
      "Don't play Qh5+ tricks too early unless you've calculated them (Falkbeer line).",
    ],
    lines: [
      L("Vienna Gambit", "e4 e5 Nc3 Nf6 f4 d5 fxe5 Nxe4 Nf3 Nc6 Qe2 Nxc3 dxc3 Bg4 Bf4 Qd7",
        { 2: "Nc3 develops and keeps f4 available.", 4: "f4! Challenge e5 like a King's Gambit.", 6: "fxe5 opens the f-file for your rook.", 10: "Qe2 attacks the knight and pins it to the king.", 14: "Bf4 develops; castle long and attack." }),
      L("Falkbeer Variation", "e4 e5 Nc3 Nf6 Bc4 Nxe4 Qh5 Nd6 Bb3 Nc6 Nb5 g6 Qf3 f5 Qd5 Qe7",
        { 6: "Qh5 threatens Qxf7# — Black must react.", 10: "Nb5 attacks the knight on d6 and threatens Nxc7+.", 14: "Qd5 hits f5 and c6; White has strong compensation." }),
      L("Quiet Vienna", "e4 e5 Nc3 Nc6 Bc4 Bc5 d3 Nf6 f4 d6 Nf3 a6 Na4 Ba7",
        { 6: "d3 keeps it Italian-style and solid.", 8: "f4 still comes, opening the f-file.", 12: "Na4 chases the bishop from c5." }),
    ],
  },
  {
    id: "sicilian", name: "Sicilian Defense", eco: "B20", color: "b",
    plan: "Fight for the centre asymmetrically: trade your c-pawn for White's d-pawn and play for the win.",
    sidelines: [
      "2.c3 is the Alapin — practice that line; ...Nf6 hitting e4 is the cleanest answer.",
      "2.Nc3 (Closed Sicilian): ...Nc6, ...g6, ...Bg7 and strike with ...d5 or ...f5 later.",
      "Smith-Morra Gambit (2.d4 cxd4 3.c3): accept and return the pawn later, or decline with ...Nf6.",
    ],
    lines: [
      L("Najdorf Variation", "e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be3 e5 Nb3 Be6 f3 Be7 Qd2 O-O",
        { 1: "c5 fights for d4 without mirroring e5.", 9: "...a6 is the Najdorf: stops Nb5/Bb5 and prepares ...b5.", 11: "...e5 gains space and kicks the knight.", 13: "...Be6 develops and eyes the queenside." }),
      L("Dragon Variation", "e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6 Be3 Bg7 f3 O-O Qd2 Nc6 Bc4 Bd7",
        { 9: "...g6 fianchettoes the Dragon bishop on the long diagonal.", 11: "...Bg7 is your best piece — never trade it lightly.", 15: "...Nc6 adds pressure on d4 and e5." }),
      L("Vs Alapin (2.c3)", "e4 c5 c3 Nf6 e5 Nd5 d4 cxd4 Nf3 Nc6 cxd4 d6 Bc4 Nb6 Bb3 dxe5",
        { 3: "...Nf6 attacks e4 and forces White to advance.", 5: "...Nd5 centralises; White's e5 pawn is now a target.", 11: "...d6 undermines e5 — the point of the setup." }),
    ],
  },
  {
    id: "french", name: "French Defense", eco: "C00", color: "b",
    plan: "Solid pawn chain, then undermine White's centre with ...c5 and ...f6. Your light-squared bishop is the problem child — trade it or reroute it.",
    sidelines: [
      "3.Nc3 Bb4 is the Winawer; 3.Nd2 the Tarrasch; 3.e5 the Advance — all covered here.",
      "Exchange French (3.exd5): play ...Nf6 and ...Bd6 actively, don't just mirror.",
      "King's Indian Attack setups (d3, Nd2, g3): ...c5 and ...Nc6, castle, play ...d4 at the right moment.",
    ],
    lines: [
      L("Advance Variation", "e4 e6 d4 d5 e5 c5 c3 Nc6 Nf3 Qb6 a3 Nh6 b4 cxd4 cxd4 Nf5",
        { 1: "...e6 prepares ...d5, challenging e4.", 5: "...c5 attacks the base of White's chain (d4).", 9: "...Qb6 adds pressure on d4 and b2.", 11: "...Nh6 heads to f5, hitting d4 again." }),
      L("Tarrasch Variation", "e4 e6 d4 d5 Nd2 c5 exd5 Qxd5 Ngf3 cxd4 Bc4 Qd6 O-O Nf6 Nb3 Nc6",
        { 5: "...c5 strikes before White consolidates.", 7: "...Qxd5 is safe here — Nc3 isn't coming with tempo.", 11: "...Qd6 keeps the queen central and safe." }),
      L("Winawer Variation", "e4 e6 d4 d5 Nc3 Bb4 e5 c5 a3 Bxc3+ bxc3 Ne7 Nf3 Nbc6 Be2 Qc7",
        { 5: "...Bb4 pins the knight defending e4.", 9: "...Bxc3+ wrecks White's queenside pawns.", 11: "...Ne7 heads to f5/g6; attack the chain with ...c5 and ...f6." }),
    ],
  },
  {
    id: "caro-kann", name: "Caro-Kann Defense", eco: "B10", color: "b",
    plan: "Like the French but your bishop gets out before ...e6. Solid structure, few weaknesses, endgames favour you.",
    sidelines: [
      "Advance (3.e5): ...Bf5 first, then ...e6 — that's the whole point of the Caro-Kann.",
      "Fantasy Variation (3.f3): ...e6 and ...c5, don't grab on e4 carelessly.",
      "Two Knights (2.Nf3 d5 3.Nc3): ...Bg4 or ...dxe4 with ...Bf5 both work.",
    ],
    lines: [
      L("Classical Variation", "e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5 Ng3 Bg6 h4 h6 Nf3 Nd7 h5 Bh7 Bd3 Bxd3",
        { 1: "...c6 prepares ...d5 with bishop freedom.", 7: "...Bf5 develops the bishop outside the chain.", 11: "...h6 gives the bishop a retreat square on h7.", 17: "Trade bishops on d3 — White's attacking piece is gone." }),
      L("Advance Variation", "e4 c6 d4 d5 e5 Bf5 Nf3 e6 Be2 Nd7 O-O Ne7 Nbd2 h6 Nb3 b6",
        { 5: "...Bf5 before ...e6 — bishop out first.", 7: "...e6 now locks the chain with the bishop already active.", 11: "...Ne7 heads to f5 or g6 to pressure d4/e5." }),
      L("Panov-Botvinnik Attack", "e4 c6 d4 d5 exd5 cxd5 c4 Nf6 Nc3 e6 Nf3 Bb4 cxd5 Nxd5 Bd2 Nc6",
        { 9: "...e6 solidifies; White has an isolated d-pawn to attack.", 11: "...Bb4 pins and pressures the isolani.", 13: "...Nxd5 blockades the isolated pawn." }),
    ],
  },
  {
    id: "kings-indian", name: "King's Indian Defense", eco: "E60", color: "b",
    plan: "Let White build a big centre, castle, then strike with ...e5 and attack the king with ...f5 and pawn storms.",
    sidelines: [
      "London System vs you: ...c5 early to challenge d4 — that line is included.",
      "Fianchetto Variation (g3): ...c6 and ...d5 to fight for the centre differently.",
      "Four Pawns Attack (f4): ...c5! hitting the overextended centre.",
    ],
    lines: [
      L("Classical Variation", "d4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O Be2 e5 O-O Nc6 d5 Ne7 Ne1 Nd7",
        { 1: "...Nf6 develops and invites White to overextend.", 3: "...g6 prepares the fianchetto.", 7: "...d6 supports the coming ...e5 break.", 11: "...e5! The KID counterstrike in the centre.", 15: "...Ne7 reroutes to g6/f5 for the kingside attack." }),
      L("Sämisch Variation", "d4 Nf6 c4 g6 Nc3 Bg7 e4 d6 f3 O-O Be3 e5 d5 Nh5 Qd2 f5",
        { 11: "...e5 challenges the centre before White castles long.", 13: "...Nh5 prepares ...f5 and eyes f4.", 15: "...f5 opens lines against White's king." }),
      L("Vs London System", "d4 Nf6 Bf4 g6 e3 Bg7 Nf3 O-O Be2 d6 h3 c5 c3 Nc6 O-O b6",
        { 11: "...c5 challenges d4, the London's foundation.", 13: "...Nc6 adds pressure; ...cxd4 or ...Qb6 comes next." }),
    ],
  },
  {
    id: "scandinavian", name: "Scandinavian Defense", eco: "B01", color: "b",
    plan: "Challenge e4 on move one. Trade queenside space for a solid, easy-to-play position.",
    sidelines: [
      "2.e5? just gives you ...c5 and a great French-like structure.",
      "Portuguese Gambit (3...e6 lines): only grab pawns if you know the traps — line included.",
      "If White plays d4 and c4 quickly, your knight retreats ...Nb6/...Nf6 keep things solid.",
    ],
    lines: [
      L("Main line (3...Qa5)", "e4 d5 exd5 Qxd5 Nc3 Qa5 d4 Nf6 Nf3 c6 Bc4 Bf5 Bd2 e6 Qe2 Bb4",
        { 1: "...d5 challenges e4 immediately.", 5: "...Qa5 is the safe square, pinning ideas on c3.", 9: "...c6 gives the queen a retreat and supports ...e6.", 11: "...Bf5 develops actively before ...e6." }),
      L("Modern (2...Nf6)", "e4 d5 exd5 Nf6 d4 Nxd5 Nf3 g6 c4 Nb6 Nc3 Bg7 Be2 O-O O-O Nc6",
        { 3: "...Nf6 avoids queen chases; recapture with the knight.", 7: "...g6 fianchetto setup, solid and flexible.", 9: "...Nb6 retreats from c4 with queenside pressure." }),
      L("Portuguese Gambit", "e4 d5 exd5 Nf6 c4 e6 dxe6 Bxe6 Nf3 Nc6 Be2 Qe7 O-O O-O-O Nc3 Qb4",
        { 5: "...e6! Offer a pawn for rapid development.", 7: "...Bxe6 and you're ahead in development.", 13: "...O-O-O — rooks on open files, attack coming." }),
    ],
  },
];
