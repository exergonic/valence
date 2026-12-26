# AGENTS.md — the constitution

The stable rules for this project: what the app must do, where things live, what
may not break. Everything that explains *why* a rule exists, or records what was
measured, lives in `NOTES.md` — that file is a working log, free to add to and
correct. **If a change alters a rule here, ask first.**

**Numbers have one home.** This file states claims, not measured figures. A
figure a claim depends on is pinned in a test — against the oracle where
there is one, at a geometry the test names — and the claim points to it; a
measurement kept for the record goes in `NOTES.md`, dated. A setting (a time
budget, a gate, a cut-off, a radius) *is* a rule, and stays here (decided with
the user 2026-10-24, after figures copied here went stale or lost their
geometry).

**Descriptions have one home too.** What a module does, and how, is said in
its header comment; this file says where it is, and the rules it must keep.

## Code Style

This code is written for **chemists who code**, not software engineers.

- **Names use chemistry vocabulary.** If a concept has a chemistry name,
  that is the name (`buffered_14_7_vdw`, `partial_charges_from_bci`).
  Generic things get plain names (`i`, `dot`, `sum`). A forced chemistry
  name on a generic thing is worse than a plain one.
- **Comments explain why, not what.** Decision points where the *chemistry*
  drives a branch get comments; restatements of TypeScript are noise.
- **Simple beats clever.** If a block needs paragraphs of justification,
  simplify it. The longer-but-obvious version wins.
- **No architecture astronautics.** An abstraction needs two concrete users
  before it exists. Plain functions; no registries, no plugin systems.
- **Never hand-build molecular structures.** Generate from SMILES via a
  toolkit, take them from the validation suite, or ask. Hand-typed
  coordinates carry silent errors.
- **Filenames and folders relate to chemistry.** Folders under `chem/` name the
  **method** — the chemist's unit of thought (`vsepr/`, `charge-model/`,
  `extended-huckel/`) — and the files inside name the **action** that method
  performs (`hybridize.ts`, `orient-pi.ts`, `slater-overlap.ts`). A body of
  chemistry too small for a folder stays a file at the `chem/` root
  (`radii.ts`, `kekulize-smiles.ts`). Everywhere else (`geometry/`, `render/`,
  `ui/`) folders and files get clear noun names after the chemistry they handle
  or display.

## Stack
- **Bun** 1.4 — package manager and script runner (`bun.lock`); Node.js is
  installed but the project is bun-managed
- **Vite** + **TypeScript**; **Three.js** (vanilla, no React) for the scene
- **Vitest** — the test runner (`bun run test`, not `bun test`)
- **JSME** — the molecule sketcher, in its own panel

## Pipeline
1. JSME → SMILES + MOL block; parse atoms and bonds (`src/mol-parser/`).
2. Kekulize the SMILES — every aromatic system, by OpenChemLib. A pasted
   molfile's aromatic bonds (order 4) are first given Kekulé orders in the
   drawing itself.
3. PubChem PUG REST for an MMFF94 3D structure, accepted only if the guard
   passes (`validate-structure.ts`): the heavy-atom bond graph, each heavy
   atom's hydrogen count (drawn plus what the filler would add) and the net
   formal charge match the sketch, and the ion is one MMFF94's type space can
   represent (a carbanion is not; its conformer is an artifact). **A sketch
   containing a metal skips steps 3–4**: PubChem has no 3D for most metal
   compounds, and CIR builds them by rule, roughly (NOTES.md: H₃Si–Ni). **So
   does a sketch with a drawn radical**: JSME writes it "[C•]", which neither
   service reads, and PubChem has 3D for few radicals (2026-10-26). **So does
   an allene drawn with a wedge**: PubChem returns one structure for both
   enantiomers (2026-12-16).
4. NIH CACTUS (CIR), with the same guard.
5. The local pipeline: implicit H's → the graph-walk embedder (`place3d.ts`)
   → **GFN2-xTB, the one local geometry engine**: OCC's, vendored as wasm, in
   a Web Worker preloaded at startup.
   - **The start**: every main-group centre in the AXₘEₙ shape the VSEPR
     picture names (lone pairs are electron domains); a metal by its
     neighbour count, a four-coordinate d⁸ singlet square planar.
   - **Rings that share atoms, rings of more than seven, and a ring of
     seven, or of six with a double bond, that carries a group** (2026-12-26),
     start in the least strained shape of many: OpenChemLib makes them, MMFF94
     only ranks them, in workers of their own, **24** at a time until the lowest
     has been met **3** times and of all the shapes made at most **1 in 20** is
     one met only once within **8 kcal/mol** of it (Good and Turing's estimate
     of the chance of a new one), **240** at most; the same on any machine
     (`tests/ring-shapes.test.ts`). Each must be the rings drawn, their
     stereocentres too; where none is, the embedder's own placement stands in.
   - **The optimiser** is OCC's `GeometryOptimizer` (geomeTRIC's scheme) on
     the analytic gradient, to its own gate (ORCA's NormalOpt: each atom's
     gradient at most 3e-4 Eh/bohr); when it cannot finish,
     mmff94-ts's L-BFGS and bounded steepest descent take over through its
     `EnergyGradientFn` oracle. Never hand-roll a minimiser again (NOTES.md).
   - **Never silently a minimum**: a converged run gets a Hessian verdict —
     always up to 16 atoms, above that when the Hessian is estimated at **2 s**
     or less on this machine (2026-12-26) — and a saddle is pushed down its imaginary mode and
     re-optimised.
   - **A 30 s budget** for the whole run. A run that stops short shows the
     lowest structure it reached, labelled not fully converged — wherever it
     stopped — and offers to keep optimising; a run that
     produces nothing shows the embedder's start, labelled unoptimised.
   - **Every start is the molecule drawn** by the guard's own rule — tested
     for every sketch and example (`tests/embedder.test.ts`).
   - **A single atom** (nothing the filler adds hydrogens to) is a point: no
     lookup, no optimiser, no refinement — only the single point every
     structure gets.
   - **Spin**: the lowest multiplicity the electron count allows (singlet if
     even, doublet if odd), unless the structure has its own (an example) or
     one is chosen under "Refine with GFN2-xTB". The structure card states
     every structure's spin, and why when it is not a singlet.
   - **A result must still be the molecule drawn** — its drawn bonds, some
     possibly partial, and no new ones (`bond-integrity.ts`; see Decisions).
   - **Every structure on screen**, wherever it came from, gets one background
     GFN2 single point in its principal-axis frame — charges, Wiberg orders,
     spin, the full dipole, the MOs — which the views read.
   - **Hartree–Fock and ωB97X-D, on request** (2026-11-11, 2026-12-26), both
     at def2-SVP: run when that method is chosen — never unasked at startup,
     never a geometry engine — each in a worker of its own, so neither holds
     up GFN2 or the other. One single point at the structure on screen, kept
     for its life, gives the ESP surface, the CHELPG and CM5 charges, the
     dipole and the orbitals. Restricted for a singlet, unrestricted
     otherwise. Thermo's rule for its time: estimated on this machine, run
     unasked at **15 s** or less, otherwise the button; cancellable. A
     transition-metal complex under Hartree–Fock gets a plain note, not a
     refusal. ωB97X-D's energy includes its own dispersion term, which the
     engine lacks (`dispersion.ts`); never D3's or D4's in its place.
   - **MMFF94 is not a geometry engine** (NOTES.md: it inverts PCl₅'s axial
     and equatorial bonds); mmff94-ts stays as the optimiser's stepping.
     A *PubChem* structure is an MMFF94 conformer, so the
     parameter-gap and 3-ring pucker reports run on it — and only on it: CIR
     builds by rule, and an MMFF94 caveat there would blame the wrong thing.
6. Classify hybridization, lone pairs and π orbitals (`src/chem/`).
7. Render in Three.js (`src/render/`).

## Decisions
Made with the user; the reasons are in NOTES.md under the date.
- **One method for the views** (2026-12-26): GFN2-xTB, HF or ωB97X-D, chosen
  in the Charge Model, either orbital view or Thermo and the same in all, so the
  charges, the ESP, the dipole, the orbitals and Thermo's E are one
  calculation's. GFN2-xTB is the default, and stands in, with the reason, where
  the chosen method cannot be run; each run is kept, so two methods compare at
  a click.
- **Charges** (2026-12-26, replacing 2026-10-12's): two sets for every method,
  **CHELPG**, the default, and **CM5**. One CHELPG code, grid and fit for all
  three, so two methods' charges differ by their densities alone; CM5's free
  atoms are the same method's. Nothing stands in for a set that cannot be
  built: the labels go without, and the view says why.
- **The ESP and the dipole are the density's** (2026-10-09, 2026-10-12,
  2026-11-11): the ESP is the exact potential on the chosen method's 0.001 au
  density surface (GFN2's valence plus free-atom cores; Hartree–Fock's and
  ωB97X-D's all-electron density, less any ECP core) and the dipole is its
  full one, so only the labels change with the charge set. The Charge Model
  view's "Reading this view" fold says why the labels need not add up to it.
- **GFN2's orbitals first** (2026-10-13): the Localized and Delocalized views
  open on GFN2's MOs, each spin channel of an open shell on its own. Extended
  Hückel's are the fallback for localization and stay selectable in the
  Delocalized view, as the textbook model.
- **Every method's canonical orbitals in the Delocalized view** (2026-12-26):
  the shared method's, for any molecule and any spin, checked against Gaussian
  (`tests/canonical-orbitals.test.ts`). def2-SVP's many levels are folded, not
  dropped: the core, below **−55 eV**, and the empty ones past what the
  valence shells have room for. A level drawn is kept across methods by its
  distance from the HOMO. A degenerate set ωB97X-D's grid split, by **20 meV**
  at most and proven one by its characters, is shown as one; a level that is
  no whole representation gets no symmetry label.
- **σ, π and lone pairs** (2026-12-26): buttons above either orbital list
  narrow it to one kind, a drawn orbital staying listed. A localized orbital is
  the kind its name says. A canonical one is σ or π exactly in a flat or linear
  molecule; in any other it is listed as π from a **20 %** share of the π-type
  p orbitals, the share beside it, and as σ below **50 %**, for canonical
  orbitals can be part of each (`tests/sigma-pi.test.ts`).
- **The Localized view** (2026-10-19): defaults to "Lewis structure" — the
  drawing as NBO-style orbitals and their E(2); closed shell, main group,
  two-centre bonds, anything else refused with the reason, and Pipek–Mezey
  stands in, the switch showing which method is on screen. The list's cues
  belong to the **anchor**, the first orbital
  drawn; removing it hands the anchor on. A Donations entry draws its pair
  and the list marks that donation alone (2026-12-02), until a click in the
  list hands the cues back to the anchor. An atom's several lone pairs are
  named by kind (2026-12-02): LPσ, s-rich, and LPπ, pure p, a halogen's
  second LPπ′ — only when the split is clean (one σ at **25 %** s or more,
  the rest at **5 %** or less), plain LP otherwise; Pipek–Mezey's keep
  their own classes.
- **The chosen method's orbitals in the Localized view** (2026-12-25,
  2026-12-26): the orbitals drawn are the ones its numbers came
  from — the list, the Donations, the hover and the surfaces, under "Lewis
  structure" and Pipek–Mezey alike. Hartree–Fock's and ωB97X-D's
  are read in NBO's natural atomic orbitals, checked against NBO 3.1
  (`tests/natural-lewis-orbitals.test.ts`), for closed-shell main-group
  molecules; for anything else, or a run that fails, GFN2-xTB's stand in and
  the note says why. Until a run
  lands the list is empty, never the other method's. The reader's pick is
  kept by name across the switch.
- **The Donations table** (2026-12-02): its columns sort; a click on an atom
  in the picture, through any orbital drawn, narrows it to the donations
  that atom takes part in, and a shift-click to those involving both —
  narrowed, it lists down to **0.05 kcal/mol**, the rows under NBO's
  **0.5** faint, so conformers compare row for row; the atoms outlast a
  flipped chair or a turned bond. Copy gives the rows shown, tab-separated,
  with NBO's gap and coupling in hartrees and the donor's occupancy. "Either
  atom" is a separate question, not a mode of this table.
- **Metals in the VSEPR picture** (2026-10-20, 2026-10-21): a drawn bond to an
  alkali metal is ionic — no electron domain, the metal's electron to the
  atom it touches (NaOH's O is hydroxide), and the Lewis structure takes it
  so. A ligand's bond to a transition metal stays a donor domain. A
  transition metal, lanthanide or alkali metal shows only its valence s
  orbital; the main group's metals and noble gases get the full picture.
- **Stretched, broken and formed bonds** (2026-10-23, 2026-10-24): a drawn
  bond past 1.3× its covalent radii sum is graded by GFN2's Wiberg order — at
  0.1 or more a partial bond, shown dashed. Below, it came apart; and an
  undrawn pair within bonding distance formed a bond — a 1,3 pair only when
  GFN2 gives it a single-bond Wiberg order (0.75 or more: a three-membered
  ring closing, not a bridge drawn as such). Either way GFN2's free
  result is set aside, and what is shown is the **held structure**: the
  molecule drawn, relaxed again with its bonds held at the guard's limits —
  after the free run, never inside it. The free result (its new contacts
  dashed) is behind a header button, and back. With no held structure, the
  start stands in.
- **Wedges say what leaves the plane** (2026-10-24): the embedder does not
  guess a torsion to reach a chemically preferred conformer. A plain bond
  starts where the embedder's own rules put it — anti about a single bond,
  which beside a trigonal centre is in that centre's plane — and a drawn
  wedge or hash is how the user says a substituent sits above or below.
  Stating what is in the plane and what is not is a teaching point in its
  own right: the 2-bromoethyl cation closes to the bromonium only with its
  Br wedged; on a plain bond it stays open, a minimum 20 kcal/mol higher.
  **Rings are the exception** (2026-11-24): a ring's bonds cannot turn
  freely, and a flat or twisted ring is not the shape a chemist expects —
  a cyclohexane starts as a chair. The wedges still fix each centre's
  configuration; the ring's conformation is chosen for it — a six-membered
  ring on its own in the chair with the fewer heavy atoms axial, each group
  weighed by those near the ring, the atom on it and the ones bonded to that
  (2026-12-26: *tert*-butyl 4, OR 2, OH 1; the textbook rule that bulky groups
  go equatorial; `tests/ring-flip.test.ts`); joined and large rings in their
  least strained shape. **So are esters, acids and amides** with one group on
  their nitrogen (2026-12-26, for now): they start Z, however they were drawn
  (`tests/z-esters-amides.test.ts`). Every other acyclic bond keeps the rule
  above.
- **Keep optimising** (2026-10-24): a free run that stops short offers it in
  the header — another run from the best structure reached, with a fresh
  budget, as often as the user likes; no unlimited mode.
- **The app opens on Structure** (2026-11-04): the atoms and bonds alone,
  element labels; VSEPR and the bonding models are views a click away. Its
  panel holds what bears on the geometry itself — its tools (Turn a bond,
  Flip a ring, Measure: one at a time, off outside the view and back with it), the spin
  and Refine, Snap to point group — not Settings. Where a structure comes from
  is chosen before it is built: "Build locally with GFN2-xTB", which skips
  PubChem and CIR, sits under Build 3D (2026-11-09).
- **Turn a bond** (2026-11-11): the Structure view's dihedral drive. A
  clicked acyclic bond turns one side rigidly about its axis — the smaller
  side; a ring bond, a bond to a terminal atom, or one whose neighbours are
  in line is refused with the reason — by the slider, a click on the curve,
  or a drag of any atom beside it. Double bonds turn too: the right result,
  with what it means said. The turned structure is *the* structure on screen
  in every view, never re-framed; the header says "Turned by hand — not a
  minimum", and the card names each dihedral, from and to, and ΔE from the
  structure the turning began from (GFN2 single points). "Optimise from
  here" relaxes it; "Undo turns" puts the start back. The curve is a rigid
  scan, 5° steps, each a fresh single point, run unasked at 15 s or less and
  otherwise behind the button. A relaxed scan is for later, against xtb's
  `$scan`. Where GFN2 shares electrons between frontier orbitals that have
  met (a twisted π bond), the panel says the energy there runs high.
- **Flip a ring** (2026-11-24): the Structure view's chair flip, for the
  axial/equatorial relationships of cis and trans cyclohexanes. A click on a
  ring atom optimises the ring's two chairs with GFN2-xTB — the one on screen
  and the other, every group kept on its own face — and the panel lists both,
  each group axial or equatorial, with each chair's energy and the chair on
  screen's ΔE; the button, or a click on a chair, shows it, the camera kept.
  Both are minima, shown as any structure is; one that is not the molecule
  drawn, not a chair, or not the other chair is refused with the reason, and
  so are a fused, bridged, spiro or unsaturated ring. A ring carrying OH
  groups gets a note: GFN2-xTB puts a sugar's chairs far too close. The
  checkbox "Axial / equatorial" (2026-12-17), there whenever a six-membered
  ring is in a chair, marks every group on it, ax or eq, on the atom bonded
  to the ring.
- **Labels are the view's** (2026-12-17): each view sets its own — symbols,
  numbered in the orbital views, charges in the Charge Model. The Labels menu
  is under Settings, "As the view sets them" until the reader picks one,
  which then holds in every view.
- **Symmetry elements** (2026-12-02, 2026-12-08): the Structure view lists
  the point group's elements by kind, as a character table counts them, for
  any structure that has one, and says so when it has none. A hover brings a
  kind forward; a click keeps it drawn, as the localized orbitals are picked. What is picked there is
  drawn in every view and carried from structure to structure by name. An
  Sₙ is named on the proper axis it shares.
- **NMR environments** (2026-12-09): the Structure view lists the ¹H or
  ¹³C environments, a switch between the two, from the bond graph with its
  stereocentres (OpenChemLib's, the fast-exchange limit: DMF's N-methyls are
  one environment). A hover marks an environment's atoms with a halo in its
  colour; a click keeps them marked, as the localized orbitals are picked.
  Drawn in the Structure view only, since a playing vibration would carry
  the atoms out of their halos; a pick lasts while the molecule does.
- **Stereochemistry** (2026-12-09): the Structure view lists each
  stereocentre with its R or S and each stereogenic double bond with its E
  or Z, read from the structure on screen, so a bond turned by hand is
  renamed. Picked as the other lists are, marked by rings with the
  descriptor beside; Structure view only, and a pick lasts while the
  molecule does. Neither list is a Labels option: the atoms keep their
  labels.
- **The structure card; the views' fine print folded** (2026-11-09): what
  is known of the structure on screen, wherever it came from, is in the card
  its source chip opens under the header — source, charge, spin, how the run
  went, the point group, the method, PubChem's record. Something wrong with
  it (not converged, a saddle, held, unoptimised, a shape VSEPR does not
  predict, an approximate fetched geometry) is said in the header itself
  and explained first in the card, and marks the chip; nothing else is in
  sight until asked. A view's inspector shows its controls and what is
  particular to the screen now (a refusal, an open shell, a degenerate set);
  how to read the view and how it was computed are two folds at its foot,
  closed until opened, staying as the user left them.
- **The Thermo view** (2026-11-05): the vibrations and the molecule's
  ideal-gas thermochemistry at 298.15 K, 1 atm, on GFN2's harmonic
  frequencies; it opens on the slowest mode, playing. It needs a GFN2
  minimum: a structure that is not one is optimised first and replaced on
  screen, and a held structure or GFN2's set-aside result is refused with
  the reason, at any size (2026-11-09) — neither is the molecule drawn, and
  the fix is to draw the one meant. The Hessian runs
  on request at any size; its time is estimated from the engine's gradient
  time on this machine, an estimate over **15 s** waits for the user's
  go-ahead, and the run shows its time against the estimate and can be
  cancelled. A saddle is pushed down its imaginary mode and checked again.
  The thermochemistry is xtb's, to be checked against it (decided the same
  day): a soft mode's entropy and heat capacity by Grimme's quasi-RRHO with
  xtb's **50 cm⁻¹** cut-off, and an imaginary mode above **−20 cm⁻¹** — a
  methyl rotor not quite settled — counted as real. The readout opens on
  the vibrations, a table of each mode's share of the ZPE and of TS and its
  C_p in units of R, the softest and stiffest few shown, the rest folded;
  then it builds G from E in kcal/mol, every step in sight with what it is,
  the totals with their absolute energies in hartrees beside them
  (2026-12-02: conformers compare by those, not by G above E), each step's
  formula behind a click; then where the entropy and the heat capacity C_p
  live, by motion (2026-11-10). A short scroll, not a fold (2026-12-02: on
  a laptop the ledger runs below the window, and that is accepted).
  Whose electronic energy E is follows the shared method (2026-12-26):
  Hartree–Fock's or ωB97X-D's single point at the GFN2 minimum, under GFN2's
  own steps, so only the absolute energies change. It is for comparing
  isomers (`tests/thermo-energy.test.ts`). Geometries and vibrations stay
  GFN2's alone.
- **Clean at first sight, rigorous all the way down** (2026-11-05, the
  user's philosophy for the app): what a view shows at first is the least a
  general-chemistry student needs; more is there the deeper one digs —
  behind a click, a fold, a hover — and every layer is exact, never a
  simplification that the next layer contradicts.
- **Threads** (2026-12-26): the engine uses every thread the machine has,
  unless the reader sets fewer under Settings, a slider of one to all of them,
  remembered. Never more than the browser reports. Where the page may not
  share memory (GitHub Pages) it runs on one, and the slider says so. The
  results are the same on any number.
- **A new version is announced, never imposed** (2026-12-26): a page left open
  across a deploy says so in a line in the scene's corner, once per version,
  with a Reload that keeps the sketch; it never reloads by itself. It asks the
  site when the reader comes back to the tab, at most once a minute, and every
  **30 min** in sight.
- **Projector mode** (2026-11-16): the A+ button under Settings (or P), a
  toggle, remembered — the one global setting outside the drawer, so a
  lesson needs no detour. It enlarges what a class reads (the inspector, the
  molecule header and its card, the view tabs, the tooltip) to **140%**; the
  sketcher and the scene keep their size.
- **A carbene is two dots** (2026-11-04): the radical tool's second click,
  "C••". The dots say nothing of the spin: a singlet until a triplet is
  chosen beside Refine.
- **The hover, per view** (2026-10-21): Structure none; VSEPR the lobe's hybrid; Charge Model
  the ESP under the pointer; Localized the orbital's NBO hybrid on the atom
  and its E(2) with the anchor; Delocalized the MO, the lobe's atom by s/p/d
  share, and its phase; Thermo (2026-11-09) the vibration playing — its
  share of the ZPE and of TS, its partition function q_vib, read as Ault reads it
  (N/n₀, so 1/q_vib of the molecules in the ground state), its C_p, a soft
  mode's quasi-RRHO split — and the hovered atom's share of its kinetic energy.
- **The first view is the sketch's** (2026-12-16, replacing 2026-10-19's
  rule where there is a sketch): the structure appears lying as it was drawn,
  rotated onto its sketch and never bent to it, a wedge's atom toward the
  reader; a fetched structure's atoms are matched to the sketch's first. A
  ring is not tilted to show its chair. What the sketch leaves open — one
  heavy atom, the turn about a straight skeleton — and a VSEPR shape about a
  centre other than carbon (PCl₅, SF₄: the flat star of bonds would hide it)
  keep the older rule: longest extent across, broad face toward the reader,
  heavier end up and right; a symmetric top turned and tilted 25° so no atom
  hides.
- **Export** (2026-10-13): one format, SDF, carrying what Valence computed —
  the structure's source, GFN2's energy, spin, dipole, frontier orbitals,
  frequencies and thermochemistry, every charge set (HF's and ωB97X-D's
  too, when they were run: the energy, dipole and frontier orbitals with them), the VSEPR assignment and the Wiberg orders,
  as data fields after `M  END` in RDKit's `atom.dprop.`/`atom.prop.`
  convention — for the download and the right-click copy alike; it waits for
  the single point. XYZ is the structure alone, its charge and
  multiplicity on the comment line (2026-11-09) — the download and the copy
  alike.
- **One molecule at a time** (2026-10-06): a second, unconnected molecule
  cannot be sketched; intermolecular phenomena are out of scope.

## Where things live
Each module's header comment says what it does and why; this list says where.
- `src/mol-parser/` — the MOL block parser, hand-rolled
- `src/chem/` — one folder per method, files named for its actions:
  - `vsepr/` — the Lewis-like picture: `hybridize.ts`,
    `ideal-vsepr-vectors.ts`, `orient-lone-pairs.ts`, `orient-pi.ts` (the
    conjugation gate), `assign-orbitals.ts` (what the renderer and the
    embedder read), `compare-shape.ts` (where a computed centre leaves its
    VSEPR shape)
  - `charge-model/` — the charges and what they feed: `bci-charges.ts`,
    `esp-fit.ts`, `cm5.ts`, `dipole.ts`, `esp.ts`, `core-density.ts` (and its
    generated table, `scripts/core-densities/`)
  - `extended-huckel/` — the EH solver: `parameters.ts`, `assign-basis.ts`,
    `align-principal-axes.ts`, `slater-overlap.ts`, `hamiltonian.ts`,
    `solve.ts`, `canonicalize-degenerate.ts`, `irrep-labels.ts`,
    `mo-surface.ts`
  - `gfn2-xtb/` — what one GFN2 calculation knows: `orbital-ladder.ts`,
    `normal-modes.ts`, `thermochemistry.ts`
  - `localized-orbitals/` — `localize-pm.ts`, `valence-virtuals.ts`,
    `mulliken-populations.ts`, `order-localized.ts`, `fock-couplings.ts`,
    `lewis-orbitals.ts`, `natural-atomic-orbitals.ts` (a def2-SVP
    density read as one 2s and three 2p to an atom, for the Lewis orbitals)
  - root — shared tables and graph fixes: `radii.ts`, `assign-mass.ts`,
    `kekulize-smiles.ts`, `kekulize-bonds.ts` (a molfile's aromatic bonds,
    order 4), `fill-hydrogens.ts`, `valence-electrons.ts`,
    `elements.ts`, `canonical-orbitals.ts` (Hartree–Fock's and ωB97X-D's as the
    Delocalized ladder), `real-harmonics.ts` (how a shell's functions turn), `sigma-pi.ts` (which
    canonical orbitals are π),
    `dispersion.ts` (ωB97X-D's own term), `d-electron-count.ts`, `read-openchemlib.ts` (the
    structure on screen as OpenChemLib reads it), `nmr-environments.ts` (the
    ¹H and ¹³C environments), `stereodescriptors.ts` (R/S, E/Z)
- `src/geometry/` — the 3D pipeline (it consumes the VSEPR directions, so it
  sits above `chem/`): `resolve3d.ts` + `validate-structure.ts`, `place3d.ts`
  (the embedder), `bridged-rings.ts` (a bridged ring system, placed from its
  bond graph), `embed.ts`, `local-geometry.ts`, `gfn2-refine.ts` +
  `.worker.ts` (the engine and the background single point),
  `def2-single-point.ts` + `.worker.ts` (Hartree–Fock and ωB97X-D, on demand),
  `esp-surface.ts` (the 0.001 au surface any method's density gives),
  `orbital-surface.ts` (an orbital's surface, from any of them),
  `load-occ.ts` (the one engine, loaded by each worker), `threads.ts` (how many
  threads it may use), `worker-client.ts` (the workers' plumbing),
  `ring-shapes.ts` + `.worker.ts` (joined and large rings, from OpenChemLib) and
  `ring-shape-search.ts` (which of them a build starts from),
  `mmff94-molecule.ts`, `parameter-warnings.ts`, `stereo-wedge.ts`,
  `drawn-positions.ts` (where each atom was drawn, for the first view),
  `bond-integrity.ts`, `ring-pucker.ts`, `symmetrize.ts`, `symmetry-elements.ts` (the
  operations gathered into the elements they are done about), `torsion.ts` (a
  bond turned by hand), `ring-flip.ts` (a chair flipped by hand, and the
  chair a build starts in)
- `src/render/` — the Three.js layer, files named for what they draw:
  `bonds.ts`, `lobes.ts`, `hybrid-orbitals.ts` (VSEPR), `mo-lobes.ts` (MOs),
  `pi-systems.ts`, `atom-styles.ts`, `labels.ts`, `label-colors.ts`,
  `chem-data.ts`, `vibration.ts`, `view-orientation.ts`, `axis-legend.ts`,
  `symmetry-elements.ts`, `nmr-environments.ts`, `stereodescriptors.ts`,
  `rebuild.ts`
- `src/ui/` — the sketcher (left), the scene, and the inspector (right, only
  the active view's controls); everything global in the settings drawer.
  `model-views.ts`, `controls.ts`, `jsme-panel.ts`, `sketcher-toolbar.ts`,
  `x-atom-labels.ts`, `periodic-table.ts`, `functional-groups.ts`,
  `mo-diagram.ts`, `donation-table.ts`, `thermo-panel.ts`, `thermo-readout.ts`, `def2-panel.ts`,
  `turn-panel.ts`, `flip-panel.ts`, `symmetry-panel.ts`, `nmr-panel.ts`, `stereo-panel.ts`, `long-runs.ts` (the 15 s gate they share), `tooltip.ts`, `context-menu.ts`, `examples.ts`, the export
  (`sdf-data.ts`, `mo-data.ts`), `theme.ts` (the three looks), `new-version.ts` (the site updated under an
  open page)
- `src/utils/` — generic math, no chemistry: `vec3.ts`, `matrix.ts`,
  `eigen.ts`, `superpose.ts`, `march-tetrahedra.ts`
- `vendor/mmff94-ts-0.1.0-alpha.2.tgz` — the MMFF94 engine; Vite embeds it in
  the worker chunk, so after updating it rebuild/restart the app
- `vendor/occ-wasm/` — the one quantum-chemistry engine (2026-12-26): OCC
  v0.10.1 (LGPL-3) with GFN2-xTB, Hartree–Fock and ωB97X-D, downloaded once, at startup;
  built twice from one source, without threads and with (`threads/`), always
  both together; its
  `README.md` is the build recipe, `occ-valence.patch` the complete source
  modification. Vite emits the wasm and data as hashed assets.

## JSME integration
- `jsme-editor` from npm: `index.html` loads `jsme.nocache.js` from
  `node_modules` and a Vite plugin copies JSME to `dist/jsme/`; the app uses
  the `window.JSME` global. It runs with `newlook,polarnitro` — every
  five-bonded N written N⁺–O⁻.
- **Our toolbar, JSME's engine** (`sketcher-toolbar.ts`): JSME's own menus are
  clipped out of view and never pressed while drawing — a simulated press
  left JSME deaf. The one exception: at startup its hidden **X** button is
  pressed once, out of sight, to borrow the "Nonstandard atom" text box.
- Charges JSME refuses go on its X atom (`x-atom-labels.ts`), and so does a
  radical, which JSME has no tool for: the radical tool writes the atom
  "C•", then "C••", then takes the dots off.
- **A drawn zwitterion stays as drawn** (2026-10-26): JSME pairs two
  neighbouring opposite charges into a bond on every edit (C⁻ beside N⁺
  becomes C=N, N five-bonded), and the toolbar undoes each pairing.
- **A JSME upgrade must re-check** what was mapped against jsme-editor
  2024.04.29: the action codes and keys, the X box, the drag-drop press,
  Clean, the charge fallback, the charge pairing, the radical tool, and
  `index.html`'s rewrite of JSME's negative `<rect>` widths. NOTES.md has the
  method; `bun run smoke` covers them.

## Conventions
- **One cheminformatics library: OpenChemLib** (2026-11-24, replacing "no
  cheminformatics libraries"; widened 2026-12-09). It may do what Valence
  would otherwise hand-roll with gaps: reading a structure (kekulization,
  aromaticity, stereo, hydrogens, functional groups), ring conformations,
  and what the bond graph alone says — which atoms are equivalent (the ¹H
  and ¹³C environments) and the stereodescriptors (R/S, E/Z). Never the
  chemistry the views teach from the electrons — the VSEPR picture, the
  orbitals, the charges — and never an acyclic torsion (Wedges say what
  leaves the plane). Nothing it produces is trusted: its structure passes
  the same guard, and the embedder's own start stands in when it fails; its
  version is pinned exactly, and what Valence takes from it is pinned in
  `tests/openchemlib.test.ts`. Any other toolkit, ask first.
- Hybridization is an electron-domain count from the bond graph (σ bonds + lone
  pairs, shifted by formal charge) — never a measured angle, which is the output.
  A radical's odd electron takes the p its hybrids leave free (CH₃•) and is no
  domain; where that p is in a π bond it takes a hybrid and is one (the vinyl
  radical: sp², bent). The geometry has one say, as for a conjugated lone pair:
  a radical centre straightened beside a π system has it in a p (2026-12-15).
- Orbital lobes are surfaces of revolution → `THREE.LatheGeometry`.
- Unit-test chemistry logic as pure functions, independent of Three.js.
- Static deploy only (Cloudflare / GitHub Pages / SDF.org) — no server-side
  code. A push to `main` deploys to Cloudflare and GitHub Pages (2026-12-25).
  Cloudflare serves from the root of its domain, GitHub Pages from
  `/valence/`, so no path in the app may assume either.
- **The page is cross-origin isolated** (2026-12-26), which threads need:
  `public/_headers` has Cloudflare send the two headers, `vite.config.ts` the
  dev and preview servers. Anything loaded from another site must therefore be
  fetched with CORS, as PubChem and CIR are, or carry the header that allows it.
- The render pipeline is state-driven: change a toggle → rebuild → one
  frame, drawn on demand (`src/render/rebuild.ts`); a single facade in
  `src/render/` with separate modules for atoms, bonds and orbitals (MolView's
  pattern).
- **Frames are drawn on demand**, never every refresh (NOTES.md,
  2026-10-25): a rebuild, the trackball, a resize and any input event on the
  page each ask for one, and only auto-rotate and a playing vibration keep the
  loop running. Anything else that changes the scene must call
  `ctx.requestRender()`, or the picture goes stale.
- Atom meshes of the lit styles (Soft, Glossy, Showcase) live on layer 1 with
  their own light rig — any new raycaster must `layers.enable(ATOM_LAYER)` or
  atoms stop being pickable.
- Atom spheres are 0.3 × the van der Waals radius (Avogadro's ball-and-stick);
  space-filling uses the full vdW radii; bond radius is a separate knob. The
  stick representation draws atoms and bonds at one radius (0.16 Å × the bond
  knob), each bond half in its atom's colour.
- Every colour in the stylesheet is a theme token in `main.css`.
- **A drawn wedge or hash is honored — the sketch is the specification, and the
  refinement may not overrule it.** Drawn rings keep their stereochemistry, and
  a centre that cannot be built as drawn is said to be so
  (`tests/drawn-stereocentres.test.ts`).
- Never ship a silently wrong structure: a fetch that fails validation falls
  through to the local pipeline, never to a wrong "PubChem 3D" render.
- **Implicit hydrogens go on nonmetals and semimetals only** (H, B, C, N, O,
  F, Si, P, S, Cl, Ge, As, Se, Br, Sb, Te, I), to their usual valence — the
  octet rule, a charged atom counted as the isoelectronic neutral one (N⁺ as
  C, O⁻ as F); a
  drawn radical centre takes one fewer per dot, its nonbonding electron in
  that bond's place (2026-10-26; two dots 2026-11-04), and only an atom with a
  hydrogen to give takes another dot.
  A metal or a noble gas carries only the hydrogens drawn: the user is
  responsible for charges, hydrogens and the rest of the 2D structure, and we
  give back what they give us. "More…" enters a metal or noble gas into JSME bracketed
  (`[Ni]`) so JSME's SMILES agrees.
- Export keeps one source of truth per field: the SDF carries formal charges
  on `M  CHG` lines and a drawn radical on `M  RAD` (a doublet; two dots
  1 or 3, the spin computed), and leaves
  the atom-block charge columns 0.

## Commits
Decided with the user 2026-10-26.
- **Commit each logical unit when it is done**, unasked. A unit says one
  thing, could be reverted on its own, and leaves `bun run test` and the
  typecheck passing; what counts as one is the agent's judgment, case by
  case. A fix and its test are one unit; its write-up in NOTES.md and
  AGENTS.md may be the `docs:` commit after it. Never commit a half-done
  change for the sake of committing.
- **Commit, never push**: a push, a pull request or a tag is the user's to
  ask for.
- The user's own uncommitted edits (ISSUES.md, often) go in only where they
  belong to the unit, and the message says so.
- Messages follow the history: `fix(scope):`, `feat(scope):`, `docs:`, and a
  body that says why.

## Environment
- **Bun** at `C:\Users\mccan\scoop\shims\bun.exe` (Scoop); `bunx` runs package
  binaries. **Node.js** at `C:\Users\mccan\scoop\apps\nodejs\current\node.exe`.
- **The oracles are on `lenovo`** (`ssh lenovo` on the LAN; off it, the
  Tailscale route in `AGENTS.local.md`, which is gitignored). A GFN2
  question — a geometry, a minimum, an energy, a frequency — is checked
  against the Fortran **xtb 6.7.1** there (`~/opt/xtb/bin/xtb --gfn 2 --chrg
  <q> --ohess vtight`) before the app's answer is blamed or trusted. An open
  shell adds `--uhf <unpaired> --tblite --spinpol`: OCC's GFN2 is
  spin-polarized, plain xtb's is not (NOTES.md, 2026-11-04). Beside
  it: RDKit (`~/ff-bench/.venv/bin/python`), the outside judge of stereochemistry
  and ring shapes, since OpenChemLib both builds and reads them; YAeHMOP `bind` (`~/yaehmop/tightbind/bind`, the extended-Hückel oracle),
  occpy 0.9.4 (`~/opt/occ-venv`), and a spare OCC tree (`~/Code/occ`).

## Commands
| Task | Command |
|------|---------|
| Dev server | `bun run dev` |
| Build | `bun run build` |
| Preview the build | `bun run preview` |
| Test | `bun run test` |
| Test watch | `bun run test:watch` |
| Lint | `bun run lint` |
| Typecheck | `bunx tsc --noEmit` |
| Smoke test (the app, end to end) | `bun run smoke [url]` — needs `bun run dev`, or a URL (the live site) |
| Retake the README's pictures | `bun run screens [name]` — needs `bun run dev`; look at each before committing it |

## Known limitations
Deliberate; the evidence is in NOTES.md or the test named.
- Lone-pair inequivalence at bent AX₂E₂ centres is a didactic choice.
- A fetched MMFF94 conformer of a hypervalent centre (PCl₅, SF₆) rests on
  generic parameters, and is warned about.
- A fetched MMFF94 conformer can pucker a trigonal 3-ring centre's substituent
  well out of the ring plane (`tests/ring-pucker.test.ts`): reported, never
  repaired.
- Where an optimisation skips the Hessian verdict as too long, the converged
  structure is a stationary point, not a verified minimum, and the structure
  card says so; the Thermo view gives the verdict at any size.
- Where several OH groups can hydrogen-bond among themselves, the start's OH
  directions decide which network GFN2-xTB settles in: tetracycline ends some
  6 kcal/mol above PubChem's conformer (NOTES.md, 2026-12-26).
- A molecule of some 80 atoms (baccatin III, taxol's core) can spend the 30 s
  budget before it converges, and is shown as not fully converged.
- The optimiser settles a free rotor (an OH, an NH₂) in the minimum nearest
  its start, which can lie a kcal/mol above another.
- The embedder knows little of metal bonding beyond d⁸ square planar: η⁵
  rings and ligand-field geometry are unknown to it, so such a complex can
  exhaust the budget and show its start. Seven electron domains (IF₇, XeF₆)
  start octahedral.
- GFN2-xTB makes SeF₄ and TeF₄ square pyramids where VSEPR and experiment say
  seesaw — its parameters; the oracle agrees (NOTES.md, 2026-10-20). The
  header says where any computed centre leaves its VSEPR shape (an angle more
  than 30° from the AXₘEₙ ideal; small-ring centres skipped), and the
  structure card explains it, naming neither side right.
- GFN2-xTB overstates a π bond twisted to 90°: its frontier orbitals meet
  there, and one determinant cannot hold the two radicals; its triplet lies
  lower, and experiment's barrier lower still; the oracle agrees
  (`tests/torsion.test.ts`; NOTES.md, 2026-11-11). The turn panel says so
  where it happens.
- GFN2-xTB bends NaOH where experiment and GFN1 have it linear: an ionic
  contact's bend is flat, and a semiempirical model tips it; the oracle
  agrees (`tests/gfn2.test.ts`).
- GFN2-xTB puts a sugar's two chairs far too close: at the app's own
  β-glucose minima it has the all-axial chair level with the all-equatorial
  one, or below it, where DFT at the same geometries keeps the textbook order
  by several kcal/mol (NOTES.md, 2026-11-24). For alkyl cyclohexanes its ΔE
  between chairs runs a little under experiment's A-values, in their order
  (`tests/ring-flip.test.ts`). The flip panel says so for a ring with OH
  groups.
- GFN2-xTB reverses Br₂'s quadrupole along the bond, so its ESP has no
  σ-holes — negative tips, a positive belt, where DFT has the reverse; the
  oracle agrees (`tests/gfn2.test.ts`; NOTES.md, 2026-11-10). On the methyl
  halides it keeps a weakened hole the colour scale masks and the hover reads.
  The Br₂ + alkene lesson can still be taught from its σ* LUMO, and the
  HF and ωB97X-D surfaces show the σ-holes (`tests/hartree-fock.test.ts`).
- Hartree–Fock over-polarises: its dipoles run above experiment by a similar
  margin from one molecule to the next, keeping their order (NOTES.md,
  2026-11-11). It is a rougher guide for transition-metal
  complexes, whose SCF also runs several times longer than the estimate's
  main-group scale.
- CM5 at Hartree–Fock and ωB97X-D differs from another program's by some
  hundredths of an e: each program makes its own free atoms
  (`tests/hartree-fock.test.ts`; NOTES.md, 2026-12-26). A molecule holding a
  lanthanide has none there: its free atom takes too long to converge.
- ωB97X-D's E(2) lies close to Hartree–Fock's; its better charges are the
  reason to choose it (NOTES.md, 2026-12-25).
- GFN2-xTB is semiempirical, and labelled as such everywhere it appears. It is
  the geometry default because it is structurally right where MMFF94 is not
  (hypervalent centres, untabled elements), not because it is uniformly more
  accurate: it opens water's angle past experiment's, and for organics MMFF94
  is often the better number. Its parameter table, not the app, decides which
  elements it accepts. Its charges, whichever set, are basis-dependent
  divisions of one density. The ESP is exact within the model — as good as
  GFN2's minimal-basis density. The full dipole overshoots water's
  experimental value while the point charges alone undershoot it. Its empty
  orbitals sit low, so its ladder is read for order and gaps; its vibrations
  are harmonic, a few per cent from experiment. (The figures: `tests/gfn2.test.ts`,
  "the claims AGENTS.md makes of GFN2-xTB" and the water vibrations; the
  formaldehyde orbitals in `vendor/occ-wasm/README.md`.)
